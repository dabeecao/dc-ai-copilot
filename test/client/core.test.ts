import { afterEach, describe, expect, it, vi } from 'vitest';
import { DcAiClient, fetchWithRetry } from '../../src/client/core';
import type { DcAiRequest, DcAiToolCall, StreamCallbacks } from '../../src/types';

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

function makeRequest(overrides: Partial<DcAiRequest> = {}): DcAiRequest {
	return {
		model: 'deepseek-v4-flash',
		messages: [{ role: 'user', content: 'hi' }],
		stream: true,
		stream_options: { include_usage: true },
		...overrides,
	};
}

function makeCallbacks(overrides: Partial<StreamCallbacks> = {}): StreamCallbacks {
	return {
		onContent: (): void => {},
		onThinking: (): void => {},
		onToolCall: (): void => {},
		onError: (): void => {},
		onDone: (): void => {},
		...overrides,
	};
}

/**
 * Build a `Response` whose body streams the given SSE fragments and then closes
 * (EOF) — no automatic `[DONE]` marker is appended, mirroring some proxies that
 * end the stream without a trailing `data: [DONE]`.
 */
function sseResponse(fragments: string[], status = 200): Response {
	const body = new ReadableStream({
		start(controller) {
			for (const fragment of fragments) {
				controller.enqueue(new TextEncoder().encode(fragment));
			}
			controller.close();
		},
	});
	return new Response(body, { status, headers: { 'Content-Type': 'text/event-stream' } });
}

function sseChunk(partial: unknown): string {
	return `data: ${JSON.stringify(partial)}\n\n`;
}

function stubFetch(response: Response): ReturnType<typeof vi.spyOn> {
	return vi.spyOn(globalThis, 'fetch').mockResolvedValue(response);
}

describe('DcAiClient.streamChatCompletion', () => {
	it('streams text content and reports usage', async () => {
		stubFetch(
			sseResponse([
				sseChunk({
					id: '1',
					object: 'chat.completion.chunk',
					created: 1,
					model: 'm',
					choices: [{ index: 0, delta: { content: 'Hel' }, finish_reason: null }],
				}),
				sseChunk({
					id: '1',
					object: 'chat.completion.chunk',
					created: 1,
					model: 'm',
					choices: [{ index: 0, delta: { content: 'lo' }, finish_reason: null }],
				}),
				sseChunk({
					id: '1',
					object: 'chat.completion.chunk',
					created: 1,
					model: 'm',
					choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
					usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
				}),
				'data: [DONE]\n\n',
			]),
		);

		let text = '';
		let usage: number | undefined;
		let done = false;
		const client = new DcAiClient('https://api.example.com/v1', 'sk-test');

		await client.streamChatCompletion(
			makeRequest(),
			makeCallbacks({
				onContent: (c): void => {
					text += c;
				},
				onUsage: (u): void => {
					usage = u.total_tokens;
				},
				onDone: (): void => {
					done = true;
				},
			}),
		);

		expect(text).toBe('Hello');
		expect(usage).toBe(7);
		expect(done).toBe(true);
	});

	it('flushes accumulated tool calls when finish_reason is tool_calls', async () => {
		stubFetch(
			sseResponse([
				sseChunk({
					id: '1',
					object: 'chat.completion.chunk',
					created: 1,
					model: 'm',
					choices: [
						{
							index: 0,
							delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'getWeather' } }] },
							finish_reason: null,
						},
					],
				}),
				sseChunk({
					id: '1',
					object: 'chat.completion.chunk',
					created: 1,
					model: 'm',
					choices: [
						{
							index: 0,
							delta: { tool_calls: [{ index: 0, function: { arguments: '{"city":"HN' } }] },
							finish_reason: null,
						},
					],
				}),
				sseChunk({
					id: '1',
					object: 'chat.completion.chunk',
					created: 1,
					model: 'm',
					choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
				}),
			]),
		);

		const toolCalls: DcAiToolCall[] = [];
		await new DcAiClient('https://api.example.com/v1', 'sk-test').streamChatCompletion(
			makeRequest(),
			makeCallbacks({
				onToolCall: (tc): void => {
					toolCalls.push(tc);
				},
			}),
		);

		expect(toolCalls).toHaveLength(1);
		expect(toolCalls[0].id).toBe('call_1');
		expect(toolCalls[0].function.name).toBe('getWeather');
		expect(toolCalls[0].function.arguments).toBe('{"city":"HN');
	});

	it('flushes pending tool calls when the stream ends with EOF (no [DONE] / no finish_reason)', async () => {
		// Simulates a proxy that closes the connection after the last delta
		// without a `data: [DONE]` marker or a `finish_reason`.
		stubFetch(
			sseResponse([
				sseChunk({
					id: '1',
					object: 'chat.completion.chunk',
					created: 1,
					model: 'm',
					choices: [
						{
							index: 0,
							delta: { tool_calls: [{ index: 0, id: 'call_2', function: { name: 'searchFiles' } }] },
							finish_reason: null,
						},
					],
				}),
				sseChunk({
					id: '1',
					object: 'chat.completion.chunk',
					created: 1,
					model: 'm',
					choices: [
						{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '{"q":"x"}' } }] }, finish_reason: null },
					],
				}),
				// No [DONE], no finish_reason — the underlying stream just closes.
			]),
		);

		const toolCalls: DcAiToolCall[] = [];
		let done = false;
		await new DcAiClient('https://api.example.com/v1', 'sk-test').streamChatCompletion(
			makeRequest(),
			makeCallbacks({
				onToolCall: (tc): void => {
					toolCalls.push(tc);
				},
				onDone: (): void => {
					done = true;
				},
			}),
		);

		expect(toolCalls).toHaveLength(1);
		expect(toolCalls[0].id).toBe('call_2');
		expect(toolCalls[0].function.arguments).toBe('{"q":"x"}');
		expect(done).toBe(true);
	});

	it('does not double-flush tool calls when finish_reason is followed by [DONE]', async () => {
		stubFetch(
			sseResponse([
				sseChunk({
					id: '1',
					object: 'chat.completion.chunk',
					created: 1,
					model: 'm',
					choices: [
						{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_3', function: { name: 'tool' } }] }, finish_reason: null },
					],
				}),
				sseChunk({
					id: '1',
					object: 'chat.completion.chunk',
					created: 1,
					model: 'm',
					choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
				}),
				'data: [DONE]\n\n',
			]),
		);

		const toolCalls: DcAiToolCall[] = [];
		await new DcAiClient('https://api.example.com/v1', 'sk-test').streamChatCompletion(
			makeRequest(),
			makeCallbacks({
				onToolCall: (tc): void => {
					toolCalls.push(tc);
				},
			}),
		);

		expect(toolCalls).toHaveLength(1);
	});

	it('streams thinking content to onThinking', async () => {
		stubFetch(
			sseResponse([
				sseChunk({
					id: '1',
					object: 'chat.completion.chunk',
					created: 1,
					model: 'm',
					choices: [{ index: 0, delta: { reasoning_content: 'thinking...' }, finish_reason: null }],
				}),
				'data: [DONE]\n\n',
			]),
		);

		let thinking = '';
		await new DcAiClient('https://api.example.com/v1', 'sk-test').streamChatCompletion(
			makeRequest(),
			makeCallbacks({
				onThinking: (t): void => {
					thinking += t;
				},
			}),
		);

		expect(thinking).toBe('thinking...');
	});
});

describe('fetchWithRetry', () => {
	it('honors Retry-After header before retrying a 429 response', async () => {
		vi.useFakeTimers();

		const fetchMock = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValueOnce(
				new Response('rate limited', { status: 429, headers: { 'Retry-After': '1' } }),
			)
			.mockResolvedValueOnce(new Response('ok', { status: 200 }));

		let pending = fetchWithRetry('https://api.example.com/v1/models', {
			method: 'GET',
		});
		// 429 with Retry-After: 1 → 1000ms delay.
		await vi.advanceTimersByTimeAsync(1000);

		const response = await pending;
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(response.ok).toBe(true);
	});

	it('returns a non-retryable error status immediately', async () => {
		const fetchMock = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValue(new Response('bad request', { status: 400 }));

		const response = await fetchWithRetry('https://api.example.com/v1/models', {
			method: 'GET',
		});

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(response.status).toBe(400);
	});
});

describe('thinking tag parsing (inline ... in delta.content)', () => {
	async function collect(
		chunks: unknown[],
	): Promise<{ text: string; thinking: string }> {
		const deltas = chunks
			.map((c) => (typeof c === 'string' ? c : sseChunk(c)))
			.concat('data: [DONE]\n\n');

		stubFetch(sseResponse(deltas));

		let text = '';
		let thinking = '';
		const client = new DcAiClient('https://api.example.com/v1', 'sk-test');

		await client.streamChatCompletion(
			makeRequest(),
			makeCallbacks({
				onContent: (c): void => {
					text += c;
				},
				onThinking: (t): void => {
					thinking += t;
				},
			}),
		);

		return { text, thinking };
	}

	function chunk(id: string, content: string): Record<string, unknown> {
		return {
			id,
			object: 'chat.completion.chunk',
			created: 1,
			model: 'm',
			choices: [{ index: 0, delta: { content }, finish_reason: null }],
		};
	}

	it('peels ... reasoning into thinking and keeps the answer as text', async () => {
		const { text, thinking } = await collect([
			chunk('1', 'Before <think>step one</think>Answer text'),
		]);

		expect(thinking).toBe('step one');
		expect(text).toBe('Before Answer text');
	});

	it('supports ...</thinking> style and a tagged open without a close', async () => {
		const { text, thinking } = await collect([
			chunk('1', '<thinking>deep reasoning'),
			chunk('2', '</thinking>Final'),
		]);

		expect(thinking).toBe('deep reasoning');
		expect(text).toBe('Final');
	});

	it('handles tags that straddle two chunks', async () => {
		const { text, thinking } = await collect([
			chunk('1', 'A <thin'),
			chunk('2', 'king>units</think>B'),
		]);

		expect(thinking).toBe('units');
		expect(text).toBe('A B');
	});

	it('handles case-insensitive thinking tags', async () => {
		const { text, thinking } = await collect([
			chunk('1', 'A <THINK>step</THINK>B'),
		]);

		expect(thinking).toBe('step');
		expect(text).toBe('A B');
	});

	it('does not parse inline tags for non-DeepSeek models', async () => {
		stubFetch(sseResponse([
			sseChunk({
				id: '1',
				object: 'chat.completion.chunk',
				created: 1,
				model: 'm',
				choices: [{ index: 0, delta: { content: 'A <think>literal</think>B' }, finish_reason: null }],
			}),
			'data: [DONE]\n\n',
		]));

		let text = '';
		let thinking = '';
		await new DcAiClient('https://api.example.com/v1', 'sk-test').streamChatCompletion(
			makeRequest({ model: 'claude-sonnet-4-6' }),
			makeCallbacks({
				onContent: (content): void => { text += content; },
				onThinking: (reasoning): void => { thinking += reasoning; },
			}),
		);

		expect(text).toBe('A <think>literal</think>B');
		expect(thinking).toBe('');
	});

	it('flushes an unclosed thinking block when the stream ends', async () => {
		// Stream ends via `data: [DONE]` while a thinking block is still open.
		stubFetch(
			sseResponse([
				sseChunk(chunk('1', '<think>cut off mid-')),
				'data: [DONE]\n\n',
			]),
		);

		let text = '';
		let thinking = '';
		const client = new DcAiClient('https://api.example.com/v1', 'sk-test');
		await client.streamChatCompletion(
			makeRequest(),
			makeCallbacks({
				onContent: (c): void => {
					text += c;
				},
				onThinking: (t): void => {
					thinking += t;
				},
			}),
		);

		expect(thinking).toBe('cut off mid-');
		expect(text).toBe('');
	});
});