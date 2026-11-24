import { beforeEach, describe, expect, it } from 'vitest';
import { MODELS } from '../../src/consts';
import { toChatInfo } from '../../src/provider/models';
import type { ModelDefinition } from '../../src/types';
import { configValues } from '../mocks/vscode';

describe('toChatInfo provider model mapping', () => {
	const baseModel: ModelDefinition = {
		id: 'deepseek-chat',
		name: 'DeepSeek Chat',
		family: 'dc-ai',
		version: 'v1',
		detail: 'Standard text model',
		maxInputTokens: 128000,
		maxOutputTokens: 8192,
		capabilities: {
			toolCalling: 128,
			imageInput: false,
			thinking: false,
		},
		requiresThinkingParam: false,
	};

	const nativeVisionModel: ModelDefinition = {
		id: 'gpt-4o',
		name: 'GPT 4o',
		family: 'dc-ai',
		version: 'v1',
		detail: 'Native vision model',
		maxInputTokens: 128000,
		maxOutputTokens: 8192,
		capabilities: {
			toolCalling: 128,
			imageInput: true,
			thinking: false,
		},
		requiresThinkingParam: false,
	};

	beforeEach(() => {
		configValues.clear();
	});

	it('should return imageInput = false for non-vision model when Vision Proxy is not enabled', () => {
		const info = toChatInfo(baseModel, true);
		expect(info.capabilities?.imageInput).toBe(false);
	});

	it('should return imageInput = true for non-vision model when Vision Proxy is explicitly enabled for that model', () => {
		configValues.set('dc-ai-copilot.visionProxy.enabledModels', ['deepseek-chat']);
		const info = toChatInfo(baseModel, true);
		expect(info.capabilities?.imageInput).toBe(true);
	});

	it('should return imageInput = true for non-vision model when Vision Proxy is enabled for all models (*)', () => {
		configValues.set('dc-ai-copilot.visionProxy.enabledModels', ['*']);
		const info = toChatInfo(baseModel, true);
		expect(info.capabilities?.imageInput).toBe(true);
	});

	it('should return imageInput = true for native vision models regardless of Vision Proxy setting', () => {
		configValues.set('dc-ai-copilot.visionProxy.enabledModels', []);
		const info = toChatInfo(nativeVisionModel, true);
		expect(info.capabilities?.imageInput).toBe(true);
	});

	it('should expose model-specific GPT reasoning effort levels', () => {
		const gpt55 = MODELS.find((model) => model.id === 'gpt-5.5');
		const gpt56 = MODELS.find((model) => model.id === 'gpt-5.6');

		const gpt55Info = toChatInfo(gpt55!, true);
		const gpt56Info = toChatInfo(gpt56!, true);

		expect(gpt55Info.configurationSchema?.properties.reasoningEffort.enum).toEqual([
			'none',
			'low',
			'medium',
			'high',
			'xhigh',
		]);
		expect(gpt55Info.configurationSchema?.properties.reasoningEffort.default).toBe('medium');
		expect(gpt56Info.configurationSchema?.properties.reasoningEffort.enum).toEqual([
			'none',
			'low',
			'medium',
			'high',
			'xhigh',
			'max',
		]);
	});

	it('should expose DeepSeek and Gemini reasoning effort levels', () => {
		const dcAiModel = MODELS.find((model) => model.id === 'deepseek-v4-pro');
		const gemini36 = MODELS.find((model) => model.id === 'gemini-3.6-flash');
		const gemini25 = MODELS.find((model) => model.id === 'gemini-2.5-flash');

		expect(
			toChatInfo(dcAiModel!, true).configurationSchema?.properties.reasoningEffort,
		).toMatchObject({
			enum: ['none', 'low', 'high', 'max'],
			default: 'high',
		});
		expect(
			toChatInfo(gemini36!, true).configurationSchema?.properties.reasoningEffort,
		).toMatchObject({
			enum: ['minimal', 'low', 'medium', 'high'],
			default: 'medium',
		});
		expect(
			toChatInfo(gemini25!, true).configurationSchema?.properties.reasoningEffort,
		).toMatchObject({
			enum: ['none', 'low', 'medium', 'high'],
			default: 'medium',
		});
	});

	it('should expose Mistral reasoning effort levels', () => {
		const mistralSmall = MODELS.find((model) => model.id === 'mistral-small-latest');
		const mistralMedium = MODELS.find((model) => model.id === 'mistral-medium-3-5');

		expect(
			toChatInfo(mistralSmall!, true).configurationSchema?.properties.reasoningEffort,
		).toMatchObject({
			enum: ['none', 'high'],
			default: 'high',
		});
		expect(
			toChatInfo(mistralMedium!, true).configurationSchema?.properties.reasoningEffort,
		).toMatchObject({
			enum: ['none', 'high'],
			default: 'high',
		});
	});

	it('should expose Claude adaptive reasoning effort levels', () => {
		const opus = MODELS.find((model) => model.id === 'claude-opus-4-6');
		const sonnet = MODELS.find((model) => model.id === 'claude-sonnet-4-6');

		expect(toChatInfo(opus!, true).configurationSchema?.properties.reasoningEffort).toMatchObject({
			enum: ['none', 'low', 'medium', 'high', 'max'],
			default: 'high',
		});
		expect(toChatInfo(sonnet!, true).configurationSchema?.properties.reasoningEffort).toMatchObject(
			{
				enum: ['none', 'low', 'medium', 'high', 'max'],
				default: 'medium',
			},
		);
	});

	it('should expose a context size that equals maxInputTokens + maxOutputTokens', () => {
		const info = toChatInfo(baseModel, true);

		expect(info.maxInputTokens).toBe(baseModel.maxInputTokens);
		expect(info.maxOutputTokens).toBe(baseModel.maxOutputTokens);
		// VS Code clamps the rendered context size to maxContextWindowTokens.
		expect(info.maxContextWindowTokens).toBe(baseModel.maxInputTokens + baseModel.maxOutputTokens);
	});

	it('should never report a context size larger than the model window', () => {
		for (const model of MODELS) {
			const info = toChatInfo(model, true);
			const reported = info.maxInputTokens + info.maxOutputTokens;

			expect(info.maxContextWindowTokens, model.id).toBe(reported);
			expect(info.maxOutputTokens, model.id).toBeLessThanOrEqual(reported);
			expect(info.maxInputTokens, model.id).toBeGreaterThan(0);
		}
	});
});
