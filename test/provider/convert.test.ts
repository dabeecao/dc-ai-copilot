import { describe, expect, it } from 'vitest';
import vscode from 'vscode';
import { convertMessages } from '../../src/provider/convert';
import { prepareRequestTools } from '../../src/provider/tools/request';

describe('convertMessages message ordering', () => {
	it('should place tool result messages before user message content in the converted sequence', () => {
		const assistantMsg = {
			role: vscode.LanguageModelChatMessageRole.Assistant,
			content: [
				new vscode.LanguageModelTextPart('Searching now...'),
				new vscode.LanguageModelToolCallPart('call_1', 'search', { query: 'test' }),
			],
		} as unknown as vscode.LanguageModelChatRequestMessage;

		const userWithToolResultMsg = {
			role: vscode.LanguageModelChatMessageRole.User,
			content: [
				new vscode.LanguageModelToolResultPart('call_1', [
					new vscode.LanguageModelTextPart('Search results here'),
				]),
				new vscode.LanguageModelTextPart('User prompt continuation'),
			],
		} as unknown as vscode.LanguageModelChatRequestMessage;

		const converted = convertMessages([assistantMsg, userWithToolResultMsg], false);

		expect(converted).toHaveLength(3);
		expect(converted[0].role).toBe('assistant');
		expect(converted[0].tool_calls).toHaveLength(1);

		// Tool result MUST immediately follow the assistant message
		expect(converted[1].role).toBe('tool');
		expect(converted[1].tool_call_id).toBe('call_1');
		expect(converted[1].content).toBe('Search results here');

		// User text follows the tool result
		expect(converted[2].role).toBe('user');
		expect(converted[2].content).toBe('User prompt continuation');
	});
});

describe('convertMessages system role mapping', () => {
	it('maps the VS Code System role (3) to the DeepSeek "system" role', () => {
		// `LanguageModelChatMessageRole.System` (3) is not exposed in @types/vscode,
		// so it is passed as a raw numeric value.
		const systemMsg = {
			role: 3 as unknown as vscode.LanguageModelChatMessageRole,
			content: [new vscode.LanguageModelTextPart('You are a helpful assistant.')],
		} as unknown as vscode.LanguageModelChatRequestMessage;

		const converted = convertMessages([systemMsg], false);

		expect(converted).toHaveLength(1);
		expect(converted[0].role).toBe('system');
		expect(converted[0].content).toBe('You are a helpful assistant.');
	});
});



describe('prepareRequestTools safety', () => {
	it('should slice tools to limit instead of throwing an error when count exceeds limit', () => {
		const mockTools: vscode.LanguageModelChatTool[] = Array.from({ length: 150 }, (_, i) => ({
			name: `tool_${i}`,
			description: `Tool ${i}`,
			inputSchema: {},
		}));

		const options = {
			tools: mockTools,
		} as unknown as vscode.ProvideLanguageModelChatResponseOptions;

		const result = prepareRequestTools(128, options);

		expect(result).toHaveLength(128);
		expect(result?.[0].function.name).toBe('tool_0');
		expect(result?.[127].function.name).toBe('tool_127');
	});
});
