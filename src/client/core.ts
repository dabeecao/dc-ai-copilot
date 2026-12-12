import type { CancellationToken } from 'vscode';
import { getAllowPrivateBaseUrl } from '../config';
import { safeFetch, validateBaseUrl } from '../endpoint';
import { t } from '../i18n';
import { safeStringify } from '../json';
import { logger } from '../logger';
import type { DcAiRequest, DcAiStreamContentChunk, DcAiUsage, StreamCallbacks } from '../types';
import { createHttpError, formatRequestError, normalizeRequestError } from './error';
import { readChatChunks } from './sse';
import { ThinkingTagParser } from './thinking';
import { ToolCalls } from './toolCalls';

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
		if (cancellationToken?.isCancellationRequested) return;
		const controller = new AbortController();
		const cancelListener = cancellationToken?.onCancellationRequested(() => {
			controller.abort();
		});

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

			const tools = new ToolCalls();
			let sawOutput = false;
			let finishReason: string | undefined;
			const thinkingParser = isDcAiModel(request.model)
				? new ThinkingTagParser(
						(text) => callbacks.onThinking(text),
						(text) => callbacks.onContent(text),
					)
				: undefined;

			for await (const chunk of readChatChunks(response.body)) {
				if (controller.signal.aborted) return;
				if (chunk.usage) latestUsage = chunk.usage;
				const choice = chunk.choices?.[0];
				if (!choice) continue;
				const delta = choice.delta;
				if (delta?.content?.length || delta?.reasoning_content || delta?.tool_calls?.length)
					sawOutput = true;
				if (delta?.reasoning_content) callbacks.onThinking(delta.reasoning_content);
				dispatchStreamContent(delta?.content, callbacks, thinkingParser);
				for (const call of delta?.tool_calls ?? []) tools.add(call);
				if (choice.finish_reason) {
					finishReason = choice.finish_reason;
					if (finishReason === 'length') throw new Error(t('error.stream.length'));
					if (finishReason !== 'stop' && finishReason !== 'tool_calls') {
						throw new Error(t('error.stream.gateway', finishReason));
					}
				}
			}
			if (controller.signal.aborted) return;
			if (!sawOutput) throw new Error(t('error.stream.invalid'));
			thinkingParser?.finish();
			const calls = tools.finish(Boolean(finishReason), request.tools);
			if (!calls.length && (finishReason === 'tool_calls' || request.tool_choice === 'required')) {
				throw new Error(t('error.stream.requiredTool'));
			}
			for (const { call, input } of calls) {
				if (controller.signal.aborted) return;
				callbacks.onToolCall(call, input);
			}
			if (controller.signal.aborted) return;
			if (latestUsage) callbacks.onUsage?.(latestUsage);
			callbacks.onDone();
		} catch (error) {
			if (controller.signal.aborted) {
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

function waitForRetry(delay: number, signal?: AbortSignal | null): Promise<void> {
	return new Promise((resolve, reject) => {
		signal?.throwIfAborted();
		const timer = setTimeout(() => {
			signal?.removeEventListener('abort', cancel);
			resolve();
		}, delay);
		function cancel() {
			clearTimeout(timer);
			reject(signal?.reason);
		}
		signal?.addEventListener('abort', cancel, { once: true });
	});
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
				void response.body?.cancel().catch(() => {});
				const delay = retryDelayMs(response, attempt, initialDelayMs);
				logger.warn(
					`HTTP ${response.status} from ${url}. Retrying in ${delay}ms (attempt ${attempt + 1}/${maxRetries})...`,
				);
				await waitForRetry(delay, options.signal);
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
				await waitForRetry(delay, options.signal);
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
