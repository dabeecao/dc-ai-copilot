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
		const image = new vscode.LanguageModelDataPart(new Uint8Array([1, 2]), 'image/png');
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
		const image = new vscode.LanguageModelDataPart(new Uint8Array([1, 2]), 'image/png');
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

it('excludes proxy-backed DC AI models from the list of vision providers', async () => {
	const { listVSCodeVisionModelOptions } = await import('../../src/provider/vision/sources/vscode');
	configValues.set('dc-ai-copilot.visionProxy.enabledModels', ['proxy']);
	const models = [
		{ vendor: 'dc-ai', id: 'proxy' },
		{ vendor: 'dc-ai', id: 'native' },
		{ vendor: 'copilot', id: 'proxy' },
	].map((m) => ({ ...m, name: m.id, capabilities: { supportsImageToText: true } }));
	Object.assign(vscode, { lm: { selectChatModels: async () => models } });
	expect((await listVSCodeVisionModelOptions()).map((m) => m.key)).toEqual([
		'dc-ai/native',
		'copilot/proxy',
	]);
	configValues.clear();
});

it('replays image descriptions on the next turn without running the proxy again', async () => {
	const { createReplayMarkerPart } = await import('../../src/provider/replay');
	configValues.set('dc-ai-copilot.visionProxy.enabledModels', ['proxy']);
	const imageMessage = {
		role: vscode.LanguageModelChatMessageRole.User,
		name: undefined,
		content: [new vscode.LanguageModelDataPart(Uint8Array.of(1, 2), 'image/png')],
	};
	const token = { isCancellationRequested: false } as vscode.CancellationToken;
	let calls = 0;
	const describe = async () => ({
		id: 'native',
		source: 'vscode-lm' as const,
		describe: async () => {
			calls++;
			return 'blue';
		},
	});
	const first = await resolveImageMessages([imageMessage], token, describe, 'proxy', false);
	const marker = createReplayMarkerPart(first.replayMarkerMetadata);
	const second = await resolveImageMessages(
		[
			imageMessage,
			{
				role: vscode.LanguageModelChatMessageRole.Assistant,
				name: undefined,
				content: [marker],
			},
			{
				role: vscode.LanguageModelChatMessageRole.User,
				name: undefined,
				content: [new vscode.LanguageModelTextPart('again')],
			},
		],
		token,
		describe,
		'proxy',
		false,
	);
	expect(second.stats.replayedImageMessages).toBe(1);
	expect(convertMessages(second.messages, false)[0].content).toContain('blue');
	expect(calls).toBe(1);
	configValues.clear();
});
