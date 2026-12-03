import { describe, expect, it, vi } from 'vitest';
import {
    computePriceCategory,
    fetchEndpointModels,
    formatModelDisplayName,
    isChatModel,
    isThinkingModel,
    isVisionModel,
} from '../../src/client/models';
import { DEFAULT_CONTEXT_WINDOW } from '../../src/tokenLimits';

describe('models module', () => {
	describe('isVisionModel', () => {
		it('should recognize vision capabilities based on explicit flags and modalities', () => {
			expect(isVisionModel({ id: 'gpt-4o', attachment: true })).toBe(true);
			expect(isVisionModel({ id: 'glm-5', attachment: false })).toBe(false);
			expect(isVisionModel({ id: 'deepseek-chat' })).toBe(false);
			expect(isVisionModel({ id: 'deepseek-v4-flash' })).toBe(false);
			expect(isVisionModel({ id: 'deepseek-v4.1-flash' })).toBe(false);
			expect(isVisionModel({ id: 'deepseek-v4-pro' })).toBe(false);
			expect(isVisionModel({ id: 'qwen-vl-max' })).toBe(true);
			expect(isVisionModel({ id: 'custom-model', modalities: { input: ['text', 'image'] } })).toBe(
				true,
			);
			expect(isVisionModel({ id: 'custom-model', modalities: { input: ['text'] } })).toBe(false);
			expect(
				isVisionModel({ id: 'deepseek-chat', name: 'Text Only Model', description: 'text-only' }),
			).toBe(false);
			expect(isVisionModel({ id: 'mistral/mistral-small-2603' })).toBe(true);
			expect(isVisionModel({ id: 'mistral-medium-3-5' })).toBe(true);
			expect(isVisionModel({ id: 'gemini-3.6-flash' })).toBe(true);
			expect(
				isVisionModel({
					id: 'claude-opus-4-6',
					capabilities: { image_input: { supported: true } },
				}),
			).toBe(true);
			expect(isVisionModel({ id: 'mistral-small-2603', modalities: { input: ['text'] } })).toBe(
				false,
			);
			expect(isVisionModel({ id: 'unknown-custom-model-xyz' })).toBe(true);
		});
	});

	describe('isThinkingModel', () => {
		it('should recognize reasoning/thinking models and exclude non-thinking models', () => {
			expect(isThinkingModel({ id: 'deepseek-r1' })).toBe(true);
			expect(isThinkingModel({ id: 'deepseek-v4-flash' })).toBe(true);
			expect(isThinkingModel({ id: 'deepseek-v4-pro' })).toBe(true);
			expect(isThinkingModel({ id: 'o3-mini' })).toBe(true);
			expect(isThinkingModel({ id: 'gpt-5.6' })).toBe(true);
			expect(isThinkingModel({ id: 'gemini-3.6-flash' })).toBe(true);
			expect(isThinkingModel({ id: 'gemini-2.5-flash-lite' })).toBe(true);
			expect(isThinkingModel({ id: 'mistral-small-2603' })).toBe(true);
			expect(isThinkingModel({ id: 'mistral-medium-3-5' })).toBe(true);
			expect(isThinkingModel({ id: 'mistral/mistral-small-2603' })).toBe(true);
			expect(isThinkingModel({ id: 'claude-opus-4-7' })).toBe(true);
			expect(isThinkingModel({ id: 'claude-sonnet-4-5-20250929' })).toBe(true);
			expect(isThinkingModel({ id: 'gpt-5-chat-latest' })).toBe(false);
			expect(isThinkingModel({ id: 'deepseek-chat' })).toBe(false);
			expect(isThinkingModel({ id: 'gpt-4o' })).toBe(false);
			expect(isThinkingModel({ id: 'grok-4.1-fast-non-reasoning' })).toBe(false);
			expect(isThinkingModel({ id: 'custom-model', reasoning: true })).toBe(true);
			expect(isThinkingModel({ id: 'custom-model', reasoning: false })).toBe(false);
			expect(isThinkingModel({ id: 'gemini-2.5-flash', capabilities: { reasoning: false } })).toBe(
				false,
			);
		});
	});
	describe('isChatModel', () => {
		it('should include standard chat models', () => {
			expect(isChatModel({ id: 'deepseek-chat', name: 'DeepSeek Chat' })).toBe(true);
			expect(isChatModel({ id: 'gpt-4o', name: 'GPT-4o' })).toBe(true);
			expect(isChatModel({ id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6' })).toBe(true);
			expect(isChatModel({ id: 'qwen-2.5-72b-instruct', name: 'Qwen 2.5 72B' })).toBe(true);
		});

		it('should exclude audio and TTS models', () => {
			expect(isChatModel({ id: 'whisper-large-v3' })).toBe(false);
			expect(isChatModel({ id: 'tts-1' })).toBe(false);
			expect(isChatModel({ id: 'speech-to-text-v1' })).toBe(false);
			expect(isChatModel({ id: 'music-gen-pro' })).toBe(false);
		});

		it('should exclude embedding, reranker, and moderation models', () => {
			expect(isChatModel({ id: 'text-embedding-3-small' })).toBe(false);
			expect(isChatModel({ id: 'bge-m3' })).toBe(false);
			expect(isChatModel({ id: 'bge-reranker-large' })).toBe(false);
			expect(isChatModel({ id: 'text-moderation-latest' })).toBe(false);
		});

		it('should exclude image generation models', () => {
			expect(isChatModel({ id: 'dall-e-3' })).toBe(false);
			expect(isChatModel({ id: 'flux-1-schnell' })).toBe(false);
			expect(isChatModel({ id: 'stable-diffusion-3' })).toBe(false);
			expect(isChatModel({ id: 'sdxl-turbo' })).toBe(false);
			expect(isChatModel({ id: 'midjourney-v6' })).toBe(false);
		});

		it('should include multimodal chat models even with image/audio in description', () => {
			expect(
				isChatModel({
					id: 'mimo-v2.5',
					description: 'MiMo omni model for text, image, video, audio, and agents',
				}),
			).toBe(true);
		});
	});

	describe('computePriceCategory', () => {
		it('should correctly classify price categories based on output cost', () => {
			expect(
				computePriceCategory({
					USD: { cacheHitInput: 0.05, cacheMissInput: 0.1, output: 0.2 },
					CNY: { cacheHitInput: 0.35, cacheMissInput: 0.7, output: 1.4 },
				}),
			).toBe('low');

			expect(
				computePriceCategory({
					USD: { cacheHitInput: 0.5, cacheMissInput: 1.0, output: 1.2 },
					CNY: { cacheHitInput: 3.5, cacheMissInput: 7.0, output: 8.4 },
				}),
			).toBe('medium');

			expect(
				computePriceCategory({
					USD: { cacheHitInput: 1.0, cacheMissInput: 2.0, output: 4.5 },
					CNY: { cacheHitInput: 7.0, cacheMissInput: 14.0, output: 31.5 },
				}),
			).toBe('high');

			expect(
				computePriceCategory({
					USD: { cacheHitInput: 3.0, cacheMissInput: 10.0, output: 15.0 },
					CNY: { cacheHitInput: 21.0, cacheMissInput: 70.0, output: 105.0 },
				}),
			).toBe('very_high');

			expect(computePriceCategory(undefined)).toBeUndefined();
		});
	});

	describe('fetchEndpointModels', () => {
		it('should fetch and parse chat models and recognize OpenAI reasoning models', async () => {
			const mockData = {
				data: [
					{ id: 'deepseek-v3', name: 'DeepSeek V3' },
					{ id: 'deepseek-r1', name: 'DeepSeek R1' },
					{ id: 'o3-mini', name: 'OpenAI o3-mini' },
					{ id: 'o1-preview', name: 'OpenAI o1-preview' },
					{ id: 'gemini-2.5-pro-thinking', name: 'Gemini 2.5 Pro Thinking' },
					{ id: 'qwq-32b', name: 'Qwen QwQ 32B' },
					{ id: 'grok-3-reasoning', name: 'Grok 3 Reasoning' },
				],
			};

			const mockFetch = vi.fn().mockResolvedValue({
				ok: true,
				json: async () => mockData,
			});

			vi.stubGlobal('fetch', mockFetch);

			const models = await fetchEndpointModels('https://api.example.com/v1', 'test-key');

			expect(models).toHaveLength(7);
			expect(models[0].id).toBe('deepseek-v3');
			expect(models[1].id).toBe('deepseek-r1');
			expect(models[1].capabilities.thinking).not.toBe(false);
			expect(models[2].id).toBe('o3-mini');
			expect(models[2].capabilities.thinking).not.toBe(false);
			if (models[2].capabilities.thinking) {
				expect(models[2].capabilities.thinking.supportedEfforts).toContain('medium');
			}
			expect(models[3].id).toBe('o1-preview');
			expect(models[3].capabilities.thinking).not.toBe(false);
			expect(models[4].id).toBe('gemini-2.5-pro-thinking');
			expect(models[4].capabilities.thinking).not.toBe(false);
			expect(models[5].id).toBe('qwq-32b');
			expect(models[5].capabilities.thinking).not.toBe(false);
			expect(models[6].id).toBe('grok-3-reasoning');
			expect(models[6].capabilities.thinking).not.toBe(false);

			vi.unstubAllGlobals();
		});

		it('maps GPT reasoning efforts per model instead of using one global list', async () => {
			const mockData = {
				data: [
					{ id: 'gpt-5', reasoning: true },
					{ id: 'gpt-5.5', reasoning: true },
					{ id: 'gpt-5.6', reasoning: true },
					{
						id: 'custom-reasoning',
						reasoning: true,
						reasoning_options: ['none', 'low', 'medium', 'high', 'xhigh'],
						default_reasoning_effort: 'medium',
					},
				],
			};

			const mockFetch = vi.fn().mockResolvedValue({
				ok: true,
				json: async () => mockData,
			});

			vi.stubGlobal('fetch', mockFetch);

			const models = await fetchEndpointModels('https://api.example.com/v1', 'test-key');
			const [gpt5, gpt55, gpt56, custom] = models;

			expect(gpt5.capabilities.thinking).toMatchObject({
				supportedEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
				defaultEffort: 'medium',
				canDisable: false,
			});
			expect(gpt55.capabilities.thinking).toMatchObject({
				supportedEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
				defaultEffort: 'medium',
				canDisable: false,
			});
			expect(gpt56.capabilities.thinking).toMatchObject({
				supportedEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
				defaultEffort: 'medium',
				canDisable: false,
			});
			expect(custom.capabilities.thinking).toMatchObject({
				supportedEfforts: ['low', 'medium', 'high', 'xhigh'],
				defaultEffort: 'medium',
				canDisable: true,
			});

			vi.unstubAllGlobals();
		});

		it('maps DeepSeek V4 and Gemini thinking levels per model', async () => {
			const mockData = {
				data: [
					{ id: 'deepseek-v4-flash' },
					{ id: 'deepseek-v4-pro' },
					{ id: 'gemini-3.6-flash' },
					{ id: 'gemini-3-pro-preview' },
					{ id: 'gemini-2.5-flash' },
					{ id: 'gemini-2.5-flash-lite' },
				],
			};

			const mockFetch = vi.fn().mockResolvedValue({
				ok: true,
				json: async () => mockData,
			});

			vi.stubGlobal('fetch', mockFetch);

			const models = await fetchEndpointModels('https://api.example.com/v1', 'test-key');
			const [dcAiFlash, dcAiPro, gemini36, gemini3Pro, gemini25Flash, gemini25Lite] =
				models;

			expect(dcAiFlash.capabilities.thinking).toMatchObject({
				supportedEfforts: ['low', 'high', 'max'],
				defaultEffort: 'high',
				canDisable: true,
			});
			expect(dcAiPro.capabilities.thinking).toMatchObject(dcAiFlash.capabilities.thinking);
			expect(gemini36.capabilities.thinking).toMatchObject({
				supportedEfforts: ['minimal', 'low', 'medium', 'high'],
				defaultEffort: 'medium',
				canDisable: false,
			});
			expect(gemini3Pro.capabilities.thinking).toMatchObject({
				supportedEfforts: ['low', 'high'],
				defaultEffort: 'high',
				canDisable: false,
			});
			expect(gemini25Flash.capabilities.thinking).toMatchObject({
				supportedEfforts: ['low', 'medium', 'high'],
				defaultEffort: 'medium',
				canDisable: false,
			});
			expect(gemini25Lite.capabilities.thinking).toMatchObject({
				supportedEfforts: ['low', 'medium', 'high'],
				defaultEffort: 'medium',
				canDisable: false,
			});

			vi.unstubAllGlobals();
		});

		it('maps current Mistral reasoning levels per model', async () => {
			const mockData = {
				data: [
					{ id: 'mistral-small-latest' },
					{ id: 'mistral-small-2603' },
					{ id: 'mistral-medium-3-5' },
					{ id: 'mistral-medium-latest' },
				],
			};

			const mockFetch = vi.fn().mockResolvedValue({
				ok: true,
				json: async () => mockData,
			});

			vi.stubGlobal('fetch', mockFetch);

			const models = await fetchEndpointModels('https://api.example.com/v1', 'test-key');
			const [smallLatest, small2603, medium35, mediumLatest] = models;

			expect(smallLatest.capabilities.thinking).toMatchObject({
				supportedEfforts: ['high'],
				defaultEffort: 'high',
				canDisable: true,
				reasoningRequestFormat: 'reasoning_effort',
			});
			expect(small2603.capabilities.thinking).toMatchObject(smallLatest.capabilities.thinking);
			expect(medium35.capabilities.thinking).toMatchObject({
				supportedEfforts: ['high'],
				defaultEffort: 'high',
				canDisable: true,
				reasoningRequestFormat: 'reasoning_effort',
			});
			expect(mediumLatest.capabilities.thinking).toMatchObject(medium35.capabilities.thinking);

			vi.unstubAllGlobals();
		});

		it('maps current and legacy Claude thinking levels per model', async () => {
			const mockData = {
				data: [
					{
						id: 'claude-opus-4-6',
						capabilities: {
							thinking: { supported: true, types: { adaptive: { supported: true } } },
							effort: {
								low: { supported: true },
								medium: { supported: true },
								high: { supported: true },
								max: { supported: true },
							},
						},
					},
					{ id: 'claude-sonnet-4-6' },
					{ id: 'claude-opus-4-7' },
					{ id: 'claude-sonnet-4-5-20250929' },
				],
			};

			const mockFetch = vi.fn().mockResolvedValue({
				ok: true,
				json: async () => mockData,
			});

			vi.stubGlobal('fetch', mockFetch);

			const models = await fetchEndpointModels('https://api.example.com/v1', 'test-key');
			const [opus46, sonnet46, opus47, sonnet45] = models;

			expect(opus46.capabilities.thinking).toMatchObject({
				supportedEfforts: ['low', 'medium', 'high', 'max'],
				defaultEffort: 'high',
				canDisable: false,
				reasoningRequestFormat: 'claude_adaptive',
			});
			expect(sonnet46.capabilities.thinking).toMatchObject({
				defaultEffort: 'medium',
				reasoningRequestFormat: 'claude_adaptive',
			});
			expect(opus47.capabilities.thinking).toMatchObject({
				supportedEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
				reasoningRequestFormat: 'claude_adaptive',
			});
			expect(sonnet45.capabilities.thinking).toMatchObject({
				supportedEfforts: ['low', 'medium', 'high', 'max'],
				reasoningRequestFormat: 'claude_manual',
			});

			vi.unstubAllGlobals();
		});

		it('should normalize raw per-single-token pricing to per-1M token pricing', async () => {
			const mockData = {
				data: [
					{
						id: 'gpt-4o',
						name: 'GPT 4o',
						input_cost: 0.0000025, // $2.50 per 1M tokens
						output_cost: 0.00001, // $10.00 per 1M tokens
					},
				],
			};

			const mockFetch = vi.fn().mockResolvedValue({
				ok: true,
				json: async () => mockData,
			});

			vi.stubGlobal('fetch', mockFetch);

			const models = await fetchEndpointModels('https://api.example.com/v1', 'test-key');

			expect(models).toHaveLength(1);
			expect(models[0].pricing?.USD.cacheMissInput).toBe(2.5);
			expect(models[0].pricing?.USD.output).toBe(10);
			expect(models[0].priceCategory).toBe('very_high');

			vi.unstubAllGlobals();
		});
	});

	describe('formatModelDisplayName', () => {
		it('should format raw model IDs into human readable titles', () => {
			expect(formatModelDisplayName(undefined, 'deepseek-v4-flash')).toBe('DeepSeek V4 Flash');
			expect(formatModelDisplayName(undefined, 'gpt-5.6-sol')).toBe('GPT 5.6 Sol');
			expect(formatModelDisplayName(undefined, 'gemini-2.5-flash')).toBe('Gemini 2.5 Flash');
			expect(formatModelDisplayName(undefined, 'claude-opus-4-6')).toBe('Claude Opus 4.6');
			expect(formatModelDisplayName(undefined, 'qwen-2.5-72b-instruct')).toBe(
				'Qwen 2.5 72B Instruct',
			);
			expect(formatModelDisplayName(undefined, 'dc-ai-standard')).toBe('DC AI Standard');
		});

		it('should preserve and format custom model names when provided', () => {
			expect(formatModelDisplayName('deepseek-v4-flash', 'deepseek-v4-flash')).toBe(
				'DeepSeek V4 Flash',
			);
			expect(formatModelDisplayName('gpt-5.6-sol', 'gpt-5.6-sol')).toBe('GPT 5.6 Sol');
		});
	});

	describe('context window mapping', () => {
		async function mapModels(data: unknown[]) {
			const mockFetch = vi.fn().mockResolvedValue({
				ok: true,
				json: async () => ({ data }),
			});
			vi.stubGlobal('fetch', mockFetch);

			const models = await fetchEndpointModels('https://api.example.com/v1', 'test-key');
			vi.unstubAllGlobals();
			return models;
		}

		it('does not inflate the context size reported to Copilot', async () => {
			// VS Code renders maxInputTokens + maxOutputTokens as the context size, so
			// the pair must add up to context_length instead of exceeding it.
			const [model] = await mapModels([{ id: 'gpt-6.2-astra', context_length: 1050000 }]);

			expect(model.maxInputTokens + model.maxOutputTokens).toBe(1050000);
			expect(model.maxInputTokens).toBeLessThan(1050000);
		});

		it('treats context_length as the total window and reserves max_tokens for output', async () => {
			const [model] = await mapModels([
				{ id: 'gpt-6.2-astra', context_length: 1050000, max_tokens: 128000 },
			]);

			expect(model.maxInputTokens).toBe(922000);
			expect(model.maxOutputTokens).toBe(128000);
			expect(model.maxInputTokens + model.maxOutputTokens).toBe(1050000);
		});

		it('clamps an output cap equal to the whole window', async () => {
			// Regression: grok-4.7 reports output == context, which used to render 1M.
			const [model] = await mapModels([{ id: 'grok-4.7', context_length: 500000, max_tokens: 500000 }]);

			expect(model.maxInputTokens + model.maxOutputTokens).toBe(500000);
			expect(model.maxOutputTokens).toBe(250000);
		});

		it('keeps an unusual window such as 512000 instead of rounding it up', async () => {
			const [model] = await mapModels([
				{ id: 'agnes-3.0-flash', context_length: 512000, max_tokens: 65536 },
			]);

			expect(model.maxInputTokens + model.maxOutputTokens).toBe(512000);
			expect(model.maxInputTokens).toBe(446464);
		});

		it('falls back to the shared default window when the endpoint reports none', async () => {
			const [model] = await mapModels([{ id: 'unknown-custom-model-xyz' }]);

			expect(model.maxInputTokens + model.maxOutputTokens).toBe(DEFAULT_CONTEXT_WINDOW);
		});

		it('reads DC AI gateway enriched metadata fields directly', async () => {
			const models = await mapModels([
				{
					id: 'custom-reasoner',
					context_length: 200000,
					max_output_tokens: 32000,
					supports_thinking: true,
					supports_tools: false,
					modalities: { input: ['text', 'image'], output: ['text'] },
					pricing: { prompt: '0.000002', completion: '0.000010', cache_read: '0.0000005' },
					supported_endpoints: ['/v1/chat/completions', '/v1/responses'],
				},
				{
					id: 'custom-render',
					modalities: { input: ['text'], output: ['image'] },
				},
			]);

			expect(models).toHaveLength(1);
			const [model] = models;
			expect(model.maxInputTokens).toBe(168000);
			expect(model.maxOutputTokens).toBe(32000);
			expect(model.capabilities.imageInput).toBe(true);
			expect(model.capabilities.toolCalling).toBe(false);
			expect(model.capabilities.thinking).not.toBe(false);
			expect(model.pricing?.USD).toEqual({
				cacheHitInput: 0.5,
				cacheMissInput: 2,
				output: 10,
			});
		});
	});
});
