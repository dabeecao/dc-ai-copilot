import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
	fetchModelsDevCatalog,
	initModelsDevStorage,
	lookupModelsDevSpec,
	resetModelsDevCatalogForTesting,
	type ModelsDevStorage,
} from '../../src/client/modelsDev';
import { isThinkingModel, isVisionModel } from '../../src/client/models';

describe('modelsDev module', () => {
	const mockCatalogResponse = {
		'tencent-tokenhub': {
			models: {
				hy3: {
					id: 'hy3',
					name: 'Hy3',
					modalities: { input: ['text'], output: ['text'] },
					reasoning: true,
					limit: { context: 256000, output: 64000 },
					cost: { input: 0, output: 0 },
				},
				'hy3-preview': {
					id: 'hy3-preview',
					name: 'Hy3 preview',
					modalities: { input: ['text'], output: ['text'] },
					reasoning: true,
				},
			},
		},
		'nano-gpt': {
			models: {
				'tencent/hy3': {
					id: 'tencent/hy3',
					name: 'Tencent Hy3',
					modalities: { input: ['text'], output: ['text'] },
					reasoning: true,
				},
			},
		},
		openai: {
			models: {
				'gpt-4o': {
					id: 'gpt-4o',
					name: 'GPT-4o',
					modalities: { input: ['text', 'image'], output: ['text'] },
					reasoning: false,
					limit: { context: 128000, output: 16384 },
					cost: { input: 2.5, output: 10, cache_read: 1.25 },
				},
			},
		},
		openrouter: {
			models: {
				'openai/gpt-4o': {
					id: 'openai/gpt-4o',
					name: 'OpenAI: GPT-4o',
					modalities: { input: ['text', 'image'], output: ['text'] },
					reasoning: false,
				},
			},
		},
	};

	beforeEach(() => {
		resetModelsDevCatalogForTesting();
		vi.restoreAllMocks();
	});

	it('should fetch, parse and resolve multi-provider models like hy3 and gpt-4o', async () => {
		const mockFetch = vi.fn().mockResolvedValue({
			ok: true,
			json: async () => mockCatalogResponse,
		});
		vi.stubGlobal('fetch', mockFetch);

		const catalog = await fetchModelsDevCatalog(true);
		expect(catalog.size).toBeGreaterThan(0);

		// Lookup hy3 by short ID and provider-qualified ID
		const hy3 = lookupModelsDevSpec('hy3');
		expect(hy3).toBeDefined();
		expect(hy3?.name).toBe('Hy3');
		expect(hy3?.modalities?.input).toEqual(['text']);
		expect(hy3?.reasoning).toBe(true);

		const tencentHy3 = lookupModelsDevSpec('tencent/hy3');
		expect(tencentHy3).toBeDefined();
		expect(tencentHy3?.reasoning).toBe(true);

		// Lookup gpt-4o
		const gpt4o = lookupModelsDevSpec('gpt-4o');
		expect(gpt4o).toBeDefined();
		expect(gpt4o?.modalities?.input).toContain('image');
		expect(gpt4o?.cost?.input).toBe(2.5);

		// Test isVisionModel for hy3 (should be FALSE) and gpt-4o (should be TRUE)
		expect(isVisionModel({ id: 'hy3' })).toBe(false);
		expect(isVisionModel({ id: 'tencent/hy3' })).toBe(false);
		expect(isVisionModel({ id: 'gpt-4o' })).toBe(true);

		// Test isThinkingModel for hy3 (should be TRUE)
		expect(isThinkingModel({ id: 'hy3' })).toBe(true);

		vi.unstubAllGlobals();
	});

	it('should support restoring catalog from persistent storage', () => {
		const store = new Map<string, unknown>();
		const storage: ModelsDevStorage = {
			get: <T>(key: string) => store.get(key) as T | undefined,
			update: (key: string, value: unknown) => {
				store.set(key, value);
				return Promise.resolve();
			},
		};

		// Pre-populate storage
		store.set('dc-ai-copilot.modelsDevCatalog', {
			'mock-model': {
				id: 'mock-model',
				name: 'Mock Model',
				modalities: { input: ['text'] },
				reasoning: false,
			},
		});
		store.set('dc-ai-copilot.modelsDevCatalogTimestamp', Date.now());

		initModelsDevStorage(storage);

		const spec = lookupModelsDevSpec('mock-model');
		expect(spec).toBeDefined();
		expect(spec?.name).toBe('Mock Model');
		expect(isVisionModel({ id: 'mock-model' })).toBe(false);
	});

	it('normalizes dotted model ids to match hyphenated models.dev entries and rejects empty catalogs', async () => {
		const emptyFetch = vi.fn().mockResolvedValue({
			ok: true,
			status: 200,
			headers: new Headers(),
			json: async () => ({ emptyProvider: { models: {} } }),
		});
		vi.stubGlobal('fetch', emptyFetch);
		const emptyCatalog = await fetchModelsDevCatalog(true);
		expect(emptyCatalog.size).toBe(0);

		const populatedFetch = vi.fn().mockResolvedValue({
			ok: true,
			status: 200,
			headers: new Headers({ etag: '"v1"' }),
			json: async () => ({
				deepseek: {
					models: {
						'deepseek-v4-1-flash': {
							id: 'deepseek-v4-1-flash',
							name: 'DeepSeek V4.1 Flash',
							modalities: { input: ['text'], output: ['text'] },
							reasoning: true,
						},
					},
				},
			}),
		});
		vi.stubGlobal('fetch', populatedFetch);
		const catalog = await fetchModelsDevCatalog(true);
		expect(catalog.size).toBeGreaterThan(0);

		const matched = lookupModelsDevSpec('deepseek-v4.1-flash');
		expect(matched?.id).toBe('deepseek-v4-1-flash');
		expect(isVisionModel({ id: 'deepseek-v4.1-flash' })).toBe(false);
		expect(
			isVisionModel({
				id: 'gpt-4o',
				description: 'A text-only finetune',
			}),
		).toBe(false);
	});
});
