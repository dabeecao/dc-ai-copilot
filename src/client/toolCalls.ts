import { randomUUID } from 'node:crypto';
import { t } from '../i18n';
import type { DcAiStreamChunk, DcAiTool, DcAiToolCall } from '../types';

type ToolDelta = NonNullable<DcAiStreamChunk['choices'][number]['delta']['tool_calls']>[number];

function invalidCall(): Error {
	return new Error(t('error.stream.invalidTool'));
}

export class ToolCalls {
	private readonly pending = new Map<number, DcAiToolCall>();

	add(delta: ToolDelta): void {
		const index = delta.index ?? 0;
		const call = this.pending.get(index) ?? {
			id: '',
			type: 'function',
			function: { name: '', arguments: '' },
		};
		if (
			!Number.isSafeInteger(index) ||
			index < 0 ||
			(delta.id && call.id && delta.id !== call.id) ||
			(delta.type && delta.type !== 'function')
		)
			throw invalidCall();
		if (delta.id) {
			if (typeof delta.id !== 'string' || !delta.id.trim()) throw invalidCall();
			call.id = delta.id;
		}
		const { name = '', arguments: args = '' } = delta.function ?? {};
		if (typeof name !== 'string' || typeof args !== 'string') throw invalidCall();
		call.function.name += name;
		call.function.arguments += args;
		this.pending.set(index, call);
	}

	/** Check the entire batch before handing even one call to Copilot. */
	finish(allowEmptyArguments: boolean, tools?: readonly DcAiTool[]) {
		const ids = new Set<string>();
		return [...this.pending.entries()]
			.sort(([a], [b]) => a - b)
			.map(([, call]) => {
				call.id ||= 'call_' + randomUUID();
				if (!call.function.name.trim() || ids.has(call.id)) throw invalidCall();
				ids.add(call.id);
				const definition = tools?.find((t) => t.function.name === call.function.name);
				if (tools && !definition) throw invalidCall();
				// Only a completed stream can indicate a tool without arguments.
				if (!call.function.arguments && allowEmptyArguments) call.function.arguments = '{}';
				let input: unknown;
				try {
					input = JSON.parse(call.function.arguments);
				} catch {
					throw invalidCall();
				}
				if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalidCall();
				const required = definition?.function.parameters?.required;
				if (Array.isArray(required) && required.some((key) => !Object.hasOwn(input, key)))
					throw invalidCall();
				return { call, input };
			});
	}
}
