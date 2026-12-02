import type { CancellationToken } from 'vscode';
import { getAllowPrivateBaseUrl } from '../config';
import { safeFetch, validateBaseUrl } from '../endpoint';
import { safeStringify } from '../json';
import { logger } from '../logger';
import type {
	DcAiRequest,
	DcAiStreamChunk,
	DcAiStreamContentChunk,
	DcAiToolCall,
	DcAiUsage,
	StreamCallbacks,
} from '../types';
import { createHttpError, formatRequestError, normalizeRequestError } from './error';

/**
 * State machine that peels `...` / `</think>` (and `...` / `</thinking>`)
 * blocks out of a plain-text `delta.content` stream and routes them to the
 * thinking callback.
 *
 * Reasoning models (e.g. DeepSeek-R1/Qwen and some OpenAI-compatible proxies) stream
 * their chain-of-thought inline inside `delta.content` wrapped in these tags
 * instead of populating `reasoning_content`. Without this, the reasoning
 * monologue renders as plain text — leaking out of the collapsible thinking
 * block in Copilot Chat.
 *
 * The parser is stateful across chunks: a tag may straddle two SSE chunks, so
 * we deliberately hold back any trailing substring that looks like the prefix
 * of an open/close tag and wait for the next chunk.
 */
const OPEN_THINKING_TAG = /<think>|<thinking>/iu;
const CLOSE_THINKING_TAG = /<\/think\s*>|<\/thinking\s*>/iu;
const OPEN_THINKING_TAGS = ['<think>', '<thinking>'];
const CLOSE_THINKING_TAGS = ['</think>', '</thinking>'];

class ThinkingTagParser {
	/** Text not yet classified (its tail may be a partial tag). */
	private pending = '';
	/** Whether we are currently inside a thinking block. */
	private inside = false;

	constructor(
		private readonly onThinking: (text: string) => void,
		private readonly onContent: (text: string) => void,
	) {}

	/** Feed the next text chunk. */
	push(text: string): void {
		this.pending += text;
		this.scan();
	}

	/** Flush remaining text when the stream ends (e.g. context-limit mid-think). */
	finish(): void {
		this.emit(this.pending);
		this.pending = '';
	}

	private scan(): void {
		for (;;) {
			const tagRe = this.inside ? CLOSE_THINKING_TAG : OPEN_THINKING_TAG;
			const match = tagRe.exec(this.pending);
			if (!match) {
				const partialAt = findPartialTagStart(this.pending, this.inside);
				// Emit everything before a suspected truncated tag, keep the tail.
				if (partialAt > 0) {
					this.emit(this.pending.slice(0, partialAt));
					this.pending = this.pending.slice(partialAt);
					return;
				}
				// The whole remainder may be a partial tag — wait for the next chunk.
				if (partialAt === 0) {
					return;
				}
				this.emit(this.pending);
				this.pending = '';
				return;
			}

			this.emit(this.pending.slice(0, match.index));
			this.pending = this.pending.slice(match.index + match[0].length);
			this.inside = !this.inside;
		}
	}

	private emit(text: string): void {
		if (!text) {
			return;
		}
		if (this.inside) {
			this.onThinking(text);
		} else {
			this.onContent(text);
		}
	}
}

/**
 * If `pending` ends with a (possibly truncated) open/close tag, return the
 * index where that suspected tag begins; otherwise return -1.
 */
function findPartialTagStart(pending: string, inside: boolean): number {
	const tags = inside ? CLOSE_THINKING_TAGS : OPEN_THINKING_TAGS;

	for (let at = pending.length - 1; at >= 0; at--) {
		if (pending[at] !== '<') {
			continue;
		}
		const tail = pending.slice(at);
		for (const tag of tags) {
			if (tail.length < tag.length && tag.startsWith(tail)) {
				return at;
			}
		}
	}
	return -1;
}

/**
 * Lightweight SSE-streaming chat completions client.
 * No external dependencies — uses Node's built-in fetch.
 */
export class DcAiClient {
	constructor(
		private readonly baseUrl: string,
		private readonly apiKey: string,
	) {}

	/**
	 * Stream a chat completion from the API.
	 * Parses SSE chunks and dispatches callbacks for content, thinking, and tool calls.
	 */
	async streamChatCompletion(
		request: DcAiRequest,
		callbacks: StreamCallbacks,
		cancellationToken?: CancellationToken,
	): Promise<void> {
		const controller = new AbortController();
		const cancelListener = cancellationToken?.onCancellationRequested(() => {
			controller.abort();
		});
		if (cancellationToken?.isCancellationRequested) {
			controller.abort();
		}

		let latestUsage: DcAiUsage | undefined;

		try {
			const validatedBaseUrl = validateBaseUrl(this.baseUrl, {
				allowPrivate: getAllowPrivateBaseUrl(),
			});
			// Request usage stats in streaming responses so we can calibrate token counting.
			const requestBody = {
				...request,
				stream_options: { include_usage: true },
			};

			const response = await fetchWithRetry(`${validatedBaseUrl}/chat/completions`, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${this.apiKey}`,
				},
				body: safeStringify(requestBody),
				signal: controller.signal,
			});

			if (!response.ok) {
				throw await createHttpError(response, { baseUrl: this.baseUrl, request });
			}

			if (!response.body) {
				throw new Error('No response body received');
			}

			const reader = response.body.getReader();
			const decoder = new TextDecoder();
			let buffer = '';
			// Accumulate tool call deltas by index, then emit on finish_reason=stop/tool_calls
			const pendingToolCalls = new Map<number, DcAiToolCall>();
			// Peel `...` blocks out of plain-text delta.content so reasoning does
			// not leak as ordinary text into the Copilot Chat response.
			const thinkingParser = isDcAiModel(request.model)
				? new ThinkingTagParser(
						(text) => callbacks.onThinking(text),
						(text) => callbacks.onContent(text),
					)
				: undefined;

			while (true) {
				if (cancellationToken?.isCancellationRequested) {
					controller.abort();
					return;
				}

				const { done, value } = await reader.read();
				if (done) {
					break;
				}

				buffer += decoder.decode(value, { stream: true });

				const lines = buffer.split('\n');
				buffer = lines.pop() || '';

				for (const line of lines) {
					const trimmed = line.trim();

					if (!trimmed || trimmed.startsWith(':')) {
						continue;
					}

					if (trimmed === 'data: [DONE]') {
						// Flush any remaining tool calls
						for (const tc of pendingToolCalls.values()) {
							callbacks.onToolCall(tc);
						}
						pendingToolCalls.clear();
						thinkingParser?.finish();
						reportFinalUsage(callbacks, latestUsage);
						callbacks.onDone();
						return;
					}

					if (!trimmed.startsWith('data: ')) {
						continue;
					}

					const jsonStr = trimmed.slice(6);
					try {
						const chunk: DcAiStreamChunk = JSON.parse(jsonStr);
						const choice = chunk.choices?.[0];

						// Some OpenAI-compatible providers emit usage on every streaming chunk.
						// Keep only the latest value and report it once when the stream completes.
						if (chunk.usage) {
							latestUsage = chunk.usage;
						}

						if (!choice) {
							continue;
						}

						// Thinking content → report with correct field name so VS Code renders collapsible blocks
						const reasoning = choice.delta.reasoning_content;
						if (reasoning) {
							callbacks.onThinking(reasoning);
						}

						// Regular content. Mistral may emit structured thinking/text chunks
						// inside delta.content instead of reasoning_content.
						dispatchStreamContent(choice.delta.content, callbacks, thinkingParser);

						// Tool calls — accumulate deltas by index
						if (choice.delta.tool_calls) {
							for (const tc of choice.delta.tool_calls) {
								const idx = tc.index ?? 0;
								let pending = pendingToolCalls.get(idx);
								if (!pending) {
									pending = {
										id: tc.id || `call_${Math.random().toString(36).slice(2, 10)}`,
										type: 'function',
										function: { name: '', arguments: '' },
									};
									pendingToolCalls.set(idx, pending);
								} else if (tc.id && !pending.id) {
									pending.id = tc.id;
								}

								if (tc.function?.name) {
									pending.function.name += tc.function.name;
								}
								if (tc.function?.arguments) {
									pending.function.arguments += tc.function.arguments;
								}
							}
						}

						// Flush pending tool calls on finish
						if (choice.finish_reason === 'tool_calls' || choice.finish_reason === 'stop') {
							for (const tc of pendingToolCalls.values()) {
								callbacks.onToolCall(tc);
							}
							pendingToolCalls.clear();
						}
					} catch (e) {
						logger.error('Failed to parse SSE chunk:', jsonStr.slice(0, 200), e);
					}
				}
			}

			// Stream ended (EOF) without a `data: [DONE]` marker or a `finish_reason`.
			// Some compatible proxies close the connection early — flush any tool calls
			// accumulated so far rather than silently dropping them.
			if (pendingToolCalls.size > 0) {
				logger.warn('Stream ended before finish_reason; flushing pending tool calls');
				for (const tc of pendingToolCalls.values()) {
					callbacks.onToolCall(tc);
				}
				pendingToolCalls.clear();
			}

			thinkingParser?.finish();
			reportFinalUsage(callbacks, latestUsage);
			callbacks.onDone();
		} catch (error) {
			if (isAbortError(error) && cancellationToken?.isCancellationRequested) {
				return;
			}
			const normalizedError = normalizeRequestError(error, { baseUrl: this.baseUrl, request });
			logger.error('DC AI request failed:', formatRequestError(normalizedError));
			callbacks.onError(normalizedError);
		} finally {
			cancelListener?.dispose();
		}
	}
}

function reportFinalUsage(callbacks: StreamCallbacks, usage: DcAiUsage | undefined): void {
	if (!usage || !callbacks.onUsage) {
		return;
	}
	callbacks.onUsage(usage);
}

function dispatchStreamContent(
	content: string | DcAiStreamContentChunk[] | null | undefined,
	callbacks: StreamCallbacks,
	thinkingParser?: ThinkingTagParser,
): void {
	if (typeof content === 'string') {
		if (!content) return;
		// Only inline-thinking responses need tag parsing. Other models
		// already expose native reasoning fields and must keep text untouched.
		if (thinkingParser) thinkingParser.push(content);
		else callbacks.onContent(content);
		return;
	}
	if (!Array.isArray(content)) {
		return;
	}

	for (const chunk of content) {
		const type = typeof chunk.type === 'string' ? chunk.type.toLowerCase() : '';
		const text = extractStreamChunkText(chunk);
		if (!text) {
			continue;
		}
		if (
			type === 'thinking' ||
			type === 'reasoning' ||
			type.startsWith('thinking_') ||
			type.startsWith('reasoning_') ||
			chunk.thinking !== undefined
		) {
			callbacks.onThinking(text);
		} else {
			callbacks.onContent(text);
		}
	}
}

function isDcAiModel(modelId: string): boolean {
	return /(?:^|[/:-])deepseek(?:[/:-]|$)/iu.test(modelId);
}

function extractStreamChunkText(value: unknown): string {
	if (typeof value === 'string') {
		return value;
	}
	if (Array.isArray(value)) {
		return value.map(extractStreamChunkText).join('');
	}
	if (!value || typeof value !== 'object') {
		return '';
	}

	const chunk = value as Record<string, unknown>;
	if (typeof chunk.text === 'string') {
		return chunk.text;
	}
	if (chunk.thinking !== undefined) {
		return extractStreamChunkText(chunk.thinking);
	}
	if (chunk.content !== undefined) {
		return extractStreamChunkText(chunk.content);
	}
	return '';
}

function isAbortError(error: unknown): boolean {
	return error instanceof Error && error.name === 'AbortError';
}

export async function fetchWithRetry(
	url: string,
	options: RequestInit,
	maxRetries = 2,
	initialDelayMs = 500,
	fetchOptions?: { allowPrivate?: boolean },
): Promise<Response> {
	const allowPrivate = fetchOptions?.allowPrivate ?? getAllowPrivateBaseUrl();
	const validatedUrl = validateBaseUrl(url, { allowPrivate });
	let lastError: unknown;
	for (let attempt = 0; attempt <= maxRetries; attempt++) {
		try {
			const response = await safeFetch(validatedUrl, options, { allowPrivate });
			if (
				response.ok ||
				(response.status !== 429 &&
					response.status !== 502 &&
					response.status !== 503 &&
					response.status !== 504)
			) {
				return response;
			}
			if (attempt < maxRetries) {
				const delay = retryDelayMs(response, attempt, initialDelayMs);
				logger.warn(
					`HTTP ${response.status} from ${url}. Retrying in ${delay}ms (attempt ${attempt + 1}/${maxRetries})...`,
				);
				await new Promise((resolve) => setTimeout(resolve, delay));
				continue;
			}
			return response;
		} catch (err) {
			lastError = err;
			if (options.signal?.aborted) {
				throw err;
			}
			if (attempt < maxRetries) {
				const delay = initialDelayMs * Math.pow(2, attempt);
				logger.warn(
					`Network error from ${url}. Retrying in ${delay}ms (attempt ${attempt + 1}/${maxRetries})...`,
					err,
				);
				await new Promise((resolve) => setTimeout(resolve, delay));
			}
		}
	}
	throw lastError;
}

/**
 * Compute the delay before retrying a rate-limited / throttled response.
 * When the server provides a `Retry-After` header, honor it; otherwise fall
 * back to exponential backoff so we don't hammer the API too early.
 */
function retryDelayMs(response: Response, attempt: number, initialDelayMs: number): number {
	const retryAfter = response.headers.get('retry-after');
	if (retryAfter) {
		const seconds = Number(retryAfter);
		if (Number.isFinite(seconds) && seconds >= 0) {
			// Cap at 30s so a misbehaving server can never stall the request forever.
			return Math.min(seconds * 1000, 30_000);
		}
	}
	return initialDelayMs * Math.pow(2, attempt);
}
