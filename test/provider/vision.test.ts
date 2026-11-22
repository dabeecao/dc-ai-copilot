import { beforeEach, describe, expect, it } from 'vitest';
import vscode from 'vscode';
import { convertMessages } from '../../src/provider/convert';
import { resolveImageMessages } from '../../src/provider/vision';
import { configValues } from '../mocks/vscode';

describe('vision routing', () => {
	beforeEach(() => {
		configValues.clear();
	});

	it('preserves original image parts when Vision Proxy is disabled', async () => {
		const image = new vscode.LanguageModelDataPart('image/png', new Uint8Array([1, 2]));
		const message = {
			role: vscode.LanguageModelChatMessageRole.User,
			content: [new vscode.LanguageModelTextPart('Describe this'), image],
		} as unknown as vscode.LanguageModelChatRequestMessage;
		let describerCalled = false;

		const resolved = await resolveImageMessages(
			[message],
			{ isCancellationRequested: false } as vscode.CancellationToken,
			async () => {
				describerCalled = true;
				return undefined;
			},
			'deepseek-chat',
		);

		expect(resolved.messages).toBeInstanceOf(Array);
		expect(resolved.messages[0].content[1]).toBe(image);
		expect(resolved.stats.droppedImageParts).toBe(0);
		expect(resolved.initialResponseNotice).toBeUndefined();
		expect(describerCalled).toBe(false);

		const converted = convertMessages(resolved.messages, false);
		expect(converted[0].content).toEqual([
			{ type: 'text', text: 'Describe this' },
			{ type: 'image_url', image_url: { url: 'data:image/png;base64,AQI=' } },
		]);
	});

	it('reports unsupported models instead of sending them native images', async () => {
		const image = new vscode.LanguageModelDataPart('image/png', new Uint8Array([1, 2]));
		const message = {
			role: vscode.LanguageModelChatMessageRole.User,
			content: [new vscode.LanguageModelTextPart('Describe this'), image],
		} as unknown as vscode.LanguageModelChatRequestMessage;

		const resolved = await resolveImageMessages(
			[message],
			{ isCancellationRequested: false } as vscode.CancellationToken,
			async () => undefined,
			'deepseek-chat',
			false,
		);

		expect(
			resolved.messages[0].content.some(
				(part) =>
					part instanceof vscode.LanguageModelTextPart &&
					part.value.includes('[Image Description unavailable]'),
			),
		).toBe(true);
		expect(
			resolved.messages[0].content.some((part) => part instanceof vscode.LanguageModelDataPart),
		).toBe(false);
		expect(resolved.initialResponseNotice).toContain('does not support image input');
		expect(resolved.stats.droppedImageParts).toBe(1);
	});
});
