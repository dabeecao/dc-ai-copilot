import { afterEach, expect, it, vi } from 'vitest';
import { DcAiClient, fetchWithRetry } from '../../src/client/core';
import type { DcAiRequest, StreamCallbacks } from '../../src/types';

const url = 'https://example.test/v1';
const request: DcAiRequest = { model: 'deepseek-chat', messages: [], stream: true };

function chunk(delta: object, finish_reason: string | null = null) {
	return 'data:' + JSON.stringify({ choices: [{ delta, finish_reason }] }) + '\n\n';
}

function tool(index: number, args: string, name = 'lookup') {
	return { index, function: { name, arguments: args } };
}

async function run(
	body: string,
	override: Partial<DcAiRequest> = {},
	callbacks: Partial<StreamCallbacks> = {},
) {
	const stream = new ReadableStream({
		start(controller) {
			for (const byte of new TextEncoder().encode(body)) controller.enqueue(Uint8Array.of(byte));
			controller.close();
		},
	});
	vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(stream));
	const events = {
		onContent: vi.fn(),
		onThinking: vi.fn(),
		onToolCall: vi.fn(),
		onError: vi.fn(),
		onDone: vi.fn(),
		onUsage: vi.fn(),
	};
	await new DcAiClient(url, 'fake').streamChatCompletion(
		{ ...request, ...override },
		{ ...events, ...callbacks },
	);
	return events;
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

it('handles split UTF-8, CRLF, comments, multi-line JSON and EOF without a newline', async () => {
	const events = await run(
		': ping\r\ndata:{"choices":\r\ndata:[{"delta":{"content":"Chào"}}]}\r\n\r\n' +
			chunk({ content: ' bạn' }).trim(),
	);
	expect(events.onContent.mock.calls.flat().join('')).toBe('Chào bạn');
	expect(events.onDone).toHaveBeenCalledOnce();
	expect(events.onError).not.toHaveBeenCalled();
});

it('separates mixed-case thinking tags split across deltas', async () => {
	const events = await run(
		chunk({ content: '<THI' }) +
			chunk({ content: 'NK>hidden</tH' }) +
			chunk({ content: 'iNK>answer' }),
	);
	expect(events.onContent.mock.calls.flat().join('')).toBe('answer');
	expect(events.onThinking.mock.calls.flat().join('')).toBe('hidden');
});

it('validates a batch, preserves late IDs and orders interleaved calls by index', async () => {
	const events = await run(
		chunk({ tool_calls: [tool(1, '{"n":'), tool(0, '{}')] }) +
			chunk({ tool_calls: [{ ...tool(1, '2}', ''), id: 'second' }] }, 'tool_calls') +
			'data:[DONE]',
	);
	expect(events.onToolCall).toHaveBeenCalledTimes(2);
	expect(events.onToolCall.mock.calls[0][1]).toEqual({});
	expect(events.onToolCall.mock.calls[1][0].id).toBe('second');
	expect(events.onToolCall.mock.calls[1][1]).toEqual({ n: 2 });
	expect(events.onDone).toHaveBeenCalledOnce();
});

it.each([
	['truncated before EOF', chunk({ tool_calls: [tool(0, '{"q":')] })],
	['no arguments before EOF', chunk({ tool_calls: [tool(0, '')] })],
	['invalid batch', chunk({ tool_calls: [tool(0, '{}'), tool(1, '{')] }, 'tool_calls')],
	['array arguments', chunk({ tool_calls: [tool(0, '[]')] }, 'tool_calls')],
	['missing name', chunk({ tool_calls: [tool(0, '{}', '')] }, 'tool_calls')],
	['length limit', chunk({ tool_calls: [tool(0, '{}')] }, 'length')],
	[
		'error after tool delta',
		chunk({ tool_calls: [tool(0, '{}')] }) + 'data: {"error":{"message":"failed"}}\n\n',
	],
	['invalid JSON', 'data: {bad}\n\n'],
	['no data', 'data: [DONE]\n\n'],
	['error event', 'event: error\ndata: {"message":"failed"}\n\n'],
	['content filter', chunk({}, 'content_filter')],
])('fails without dispatching any calls for %s', async (_, body) => {
	const events = await run(body);
	expect(events.onToolCall).not.toHaveBeenCalled();
	expect(events.onError).toHaveBeenCalledOnce();
	expect(events.onDone).not.toHaveBeenCalled();
});

it('reports an error if the model ignores a required tool', async () => {
	const events = await run(chunk({ content: 'ignored' }, 'stop'), { tool_choice: 'required' });
	expect(events.onError).toHaveBeenCalledOnce();
	expect(events.onDone).not.toHaveBeenCalled();
});

it('preserves a gateway failure inside an HTTP 200 stream', async () => {
	const events = await run('data: {"error":{"message":"quota exceeded"}}\n\ndata: [DONE]\n\n');
	expect(events.onError.mock.calls[0][0].message).toContain('quota exceeded');
	expect(events.onDone).not.toHaveBeenCalled();
});

it('propagates provider callback failures instead of treating them as JSON parse errors', async () => {
	const events = await run(
		chunk({ content: 'hello' }),
		{},
		{
			onContent() {
				throw new Error('callback failed');
			},
		},
	);
	expect(events.onError.mock.calls[0][0].message).toContain('callback failed');
	expect(events.onDone).not.toHaveBeenCalled();
});

it('stops immediately when cancelled during Retry-After', async () => {
	vi.useFakeTimers();
	const fetch = vi
		.spyOn(globalThis, 'fetch')
		.mockResolvedValue(new Response('wait', { status: 429, headers: { 'retry-after': '30' } }));
	const controller = new AbortController();
	const pending = fetchWithRetry(url, { signal: controller.signal });
	await vi.advanceTimersByTimeAsync(1);
	controller.abort();
	await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
	expect(fetch).toHaveBeenCalledOnce();
	expect(vi.getTimerCount()).toBe(0);
});

it.each([tool(0, '{}', 'unavailable'), tool(0, '{}', 'lookup'), tool(0, '', 'lookup')])(
	'rejects calls outside the tool contract %#',
	async (call) => {
		const events = await run(chunk({ tool_calls: [call] }, 'tool_calls'), {
			tools: [
				{
					type: 'function',
					function: { name: 'lookup', parameters: { type: 'object', required: ['q'] } },
				},
			],
		});
		expect(events.onToolCall).not.toHaveBeenCalled();
		expect(events.onError).toHaveBeenCalledOnce();
	},
);

it('stops delivery when Copilot cancels a response in progress', async () => {
	let cancel = () => {};
	const dispose = vi.fn();
	const token = {
		isCancellationRequested: false,
		onCancellationRequested(listener: (event: unknown) => void) {
			cancel = () => listener(undefined);
			return { dispose };
		},
	};
	const callbacks = {
		onContent: vi.fn(() => cancel()),
		onThinking: vi.fn(),
		onToolCall: vi.fn(),
		onError: vi.fn(),
		onDone: vi.fn(),
	};
	vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
		new Response(
			chunk({ content: 'first' }) +
				chunk({ content: 'second' }) +
				chunk({ tool_calls: [tool(0, '{}')] }, 'tool_calls'),
		),
	);
	await new DcAiClient(url, 'fake').streamChatCompletion(request, callbacks, token);
	expect(callbacks.onContent).toHaveBeenCalledOnce();
	expect(callbacks.onToolCall).not.toHaveBeenCalled();
	expect(callbacks.onDone).not.toHaveBeenCalled();
	expect(callbacks.onError).not.toHaveBeenCalled();
	expect(dispose).toHaveBeenCalledOnce();
});
