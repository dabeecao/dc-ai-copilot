import { t } from '../i18n';
import type { DcAiStreamChunk } from '../types';

/** Split after decoding so UTF-8 characters and CRLF may span network reads. */
async function* readLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = '';
	try {
		while (true) {
			const { done, value } = await reader.read();
			buffer += decoder.decode(value, { stream: !done });
			// Keep a trailing CR until we know whether the next byte is LF.
			const carry = !done && buffer.endsWith('\r') ? '\r' : '';
			const lines = buffer.slice(0, buffer.length - carry.length).split(/\r\n|\r|\n/u);
			buffer = lines.pop()! + carry;
			yield* lines;
			if (done) {
				if (buffer) yield buffer;
				return;
			}
		}
	} finally {
		// Some gateways leave the TCP connection open after [DONE].
		void reader.cancel().catch(() => {});
		reader.releaseLock();
	}
}

function gatewayError(error: unknown): Error {
	const message = typeof error === 'object' && error && 'message' in error ? error.message : error;
	return new Error(
		t(
			'error.stream.gateway',
			typeof message === 'string' ? message.slice(0, 500) : t('error.stream.invalid'),
		),
	);
}

/** Accept SSE events and proxies sending one complete JSON object per data line. */
export async function* readChatChunks(
	body: ReadableStream<Uint8Array>,
): AsyncGenerator<DcAiStreamChunk> {
	let pending = '';
	let isError = false;
	for await (const line of readLines(body)) {
		if (!line) {
			if (pending) throw new Error(t('error.stream.invalid'));
			isError = false;
			continue;
		}
		if (line.startsWith('event:')) {
			isError = line.slice(6).trim() === 'error';
			continue;
		}
		if (!line.startsWith('data:')) continue;
		const data = line.slice(5).trim();
		if (!data) continue;
		if (!pending && data === '[DONE]') return;
		pending = pending ? pending + '\n' + data : data;
		let chunk: DcAiStreamChunk;
		try {
			chunk = JSON.parse(pending);
		} catch {
			// A multi-line data event is not complete until the blank separator.
			if (isError) throw gatewayError(pending);
			continue;
		}
		pending = '';
		const error = chunk?.error ?? chunk?.choices?.[0]?.error;
		if (isError || error) throw gatewayError(error ?? chunk);
		if (!chunk || typeof chunk !== 'object') throw new Error(t('error.stream.invalid'));
		yield chunk;
	}
	if (pending) throw new Error(t('error.stream.invalid'));
}
