import vscode from 'vscode';
import { LANGUAGE_MODEL_CHAT_SYSTEM_ROLE } from '../consts';
import { safeStringify } from '../json';
import type { DcAiContentPart, DcAiMessage, DcAiTool, DcAiToolCall } from '../types';

/**
 * Convert VS Code chat messages to the DC AI (OpenAI-compatible) format.
 * Converts raw image parts into native multimodal image_url structures when vision proxy is disabled.
 */
export function convertMessages(
	messages: readonly vscode.LanguageModelChatRequestMessage[],
	isThinkingModel: boolean,
): DcAiMessage[] {
	const result: DcAiMessage[] = [];

	for (const message of messages) {
		const role = mapRole(message.role);

		let content = '';
		let thinkingContent = '';
		const imageParts: vscode.LanguageModelDataPart[] = [];
		const toolCalls: DcAiToolCall[] = [];
		const toolResults: Array<{ callId: string; content: string }> = [];

		for (const part of message.content) {
			if (part instanceof vscode.LanguageModelTextPart) {
				content += part.value;
			} else if (isLanguageModelThinkingPart(part)) {
				thinkingContent += normalizeThinkingPartText(part.value);
			} else if (
				part instanceof vscode.LanguageModelDataPart &&
				part.mimeType.startsWith('image/')
			) {
				imageParts.push(part);
			} else if (part instanceof vscode.LanguageModelToolCallPart) {
				toolCalls.push({
					id: part.callId,
					type: 'function',
					function: {
						name: part.name,
						arguments: safeStringify(part.input),
					},
				});
			} else if (part instanceof vscode.LanguageModelToolResultPart) {
				let toolContent = '';
				for (const item of part.content) {
					if (item instanceof vscode.LanguageModelTextPart) {
						toolContent += item.value;
					}
				}
				toolResults.push({
					callId: part.callId,
					content: toolContent || safeStringify(part.content),
				});
			}
		}

		// 1. Tool result messages MUST immediately follow the assistant message with tool_calls
		for (const tr of toolResults) {
			result.push({
				role: 'tool',
				content: tr.content,
				tool_call_id: tr.callId,
			});
		}

		// 2. User/Assistant content messages follow
		if (role === 'assistant') {
			if (content || toolCalls.length > 0) {
				const msg: DcAiMessage = {
					role: 'assistant' as const,
					content: content,
				};

				if (toolCalls.length > 0) {
					msg.tool_calls = toolCalls;
				}

				if (isThinkingModel && thinkingContent) {
					msg.reasoning_content = thinkingContent;
				}

				result.push(msg);
			}
		} else {
			if (imageParts.length > 0) {
				// System or user messages — keep text and image parts.
				const parts: DcAiContentPart[] = [];
				if (content) {
					parts.push({ type: 'text', text: content });
				}
				for (const img of imageParts) {
					const base64 = Buffer.from(img.data).toString('base64');
					parts.push({
						type: 'image_url',
						image_url: { url: `data:${img.mimeType};base64,${base64}` },
					});
				}
				result.push({
					role,
					content: parts,
				});
			} else if (content) {
				result.push({
					role,
					content: content,
				});
			}
		}
	}

	return result;
}

function isLanguageModelThinkingPart(part: unknown): part is vscode.LanguageModelThinkingPart {
	return (
		typeof vscode.LanguageModelThinkingPart === 'function' &&
		part instanceof vscode.LanguageModelThinkingPart
	);
}

function normalizeThinkingPartText(value: string | string[]): string {
	return Array.isArray(value) ? value.join('') : value;
}

function mapRole(role: vscode.LanguageModelChatMessageRole): 'system' | 'user' | 'assistant' {
	switch (role) {
		case vscode.LanguageModelChatMessageRole.User:
			return 'user';
		case vscode.LanguageModelChatMessageRole.Assistant:
			return 'assistant';
		default:
			// VS Code's System role (3) is not exposed in @types/vscode, so compare numerically.
			if ((role as number) === LANGUAGE_MODEL_CHAT_SYSTEM_ROLE) {
				return 'system';
			}
			return 'user';
	}
}

/**
 * Convert VS Code tool definitions to the DC AI (OpenAI-compatible) format.
 */
export function convertTools(
	tools: readonly vscode.LanguageModelChatTool[] | undefined,
): DcAiTool[] | undefined {
	if (!tools || tools.length === 0) {
		return undefined;
	}

	return tools.map((tool) => ({
		type: 'function' as const,
		function: {
			name: tool.name,
			description: tool.description,
			parameters: (tool.inputSchema as Record<string, unknown> | undefined) || {
				type: 'object',
				properties: {},
			},
		},
	}));
}

/**
 * Count total characters across all messages to calibrate chars-per-token ratio.
 */
export function countMessageChars(messages: DcAiMessage[]): number {
	let total = 0;
	for (const msg of messages) {
		if (typeof msg.content === 'string') {
			total += msg.content.length;
		} else if (Array.isArray(msg.content)) {
			for (const part of msg.content) {
				if (part.type === 'text') {
					total += part.text.length;
				} else if (part.type === 'image_url') {
					total += part.image_url.url.length;
				}
			}
		}
		total += msg.reasoning_content?.length ?? 0;
		if (msg.tool_calls) {
			for (const tc of msg.tool_calls) {
				total += tc.function?.name?.length ?? 0;
				total += tc.function?.arguments?.length ?? 0;
			}
		}
	}
	return total;
}

export function getDcAiMessageText(content: string | DcAiContentPart[] | undefined): string {
	if (!content) return '';
	if (typeof content === 'string') return content;
	if (Array.isArray(content)) {
		return content.map((part) => (part.type === 'text' ? part.text : '[image]')).join(' ');
	}
	return '';
}
