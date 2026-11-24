import { describe, expect, it } from 'vitest';
import { MODELS } from '../src/consts';
import {
	DEFAULT_CONTEXT_WINDOW,
	DEFAULT_MAX_OUTPUT_TOKENS,
	splitContextWindow,
} from '../src/tokenLimits';

describe('splitContextWindow', () => {
	it('keeps maxInputTokens + maxOutputTokens equal to the total window', () => {
		const limits = splitContextWindow({ contextWindow: 1050000, outputTokens: 128000 });

		expect(limits.maxInputTokens + limits.maxOutputTokens).toBe(1050000);
		expect(limits.maxOutputTokens).toBe(128000);
		expect(limits.maxInputTokens).toBe(922000);
	});

	it('treats the window as the total, not as a prompt budget', () => {
		// Regression: the gateway's context_length used to be copied straight into
		// maxInputTokens, so VS Code rendered 1050000 + 128000 = 1.1M for a 1M model.
		const limits = splitContextWindow({ contextWindow: 512000, outputTokens: 65536 });

		expect(limits.maxInputTokens).toBe(446464);
		expect(limits.maxInputTokens).toBeLessThan(512000);
	});

	it('prefers an explicit prompt budget when the catalog publishes one', () => {
		const limits = splitContextWindow({
			contextWindow: 1050000,
			inputTokens: 922000,
			outputTokens: 128000,
		});

		expect(limits).toEqual({ maxInputTokens: 922000, maxOutputTokens: 128000 });
	});

	it('clamps an output cap that would leave no room for the prompt', () => {
		// grok-4.7 declares output == context (500000 of 500000).
		const limits = splitContextWindow({ contextWindow: 500000, outputTokens: 500000 });

		expect(limits.maxOutputTokens).toBe(250000);
		expect(limits.maxInputTokens).toBe(250000);
		expect(limits.maxInputTokens + limits.maxOutputTokens).toBe(500000);
	});

	it('clamps an output cap that nearly consumes the window', () => {
		// mistral-small-latest declares output 256000 of a 262144 window.
		const limits = splitContextWindow({ contextWindow: 262144, outputTokens: 256000 });

		expect(limits.maxOutputTokens).toBe(131072);
		expect(limits.maxInputTokens).toBe(131072);
	});

	it('falls back to the shared default window when nothing is reported', () => {
		const limits = splitContextWindow({});

		expect(limits.maxInputTokens + limits.maxOutputTokens).toBe(DEFAULT_CONTEXT_WINDOW);
		expect(limits.maxOutputTokens).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
	});

	it('ignores non-positive and non-finite values', () => {
		const limits = splitContextWindow({
			contextWindow: 0,
			outputTokens: Number.POSITIVE_INFINITY,
		});

		expect(limits.maxInputTokens + limits.maxOutputTokens).toBe(DEFAULT_CONTEXT_WINDOW);
		expect(limits.maxOutputTokens).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
	});

	it('always leaves a usable prompt budget', () => {
		for (const contextWindow of [1024, 8192, 128000, 1048576]) {
			for (const outputTokens of [undefined, 1, 16384, 128000, 10_000_000]) {
				const limits = splitContextWindow({ contextWindow, outputTokens });

				expect(limits.maxInputTokens).toBeGreaterThan(0);
				expect(limits.maxOutputTokens).toBeGreaterThan(0);
				expect(limits.maxInputTokens + limits.maxOutputTokens).toBe(contextWindow);
			}
		}
	});
});

describe('static MODELS registry token budgets', () => {
	it('declares token pairs that fit a real context window', () => {
		// VS Code renders `maxInputTokens + maxOutputTokens` as the context size, so
		// every entry must stay consistent with that sum.
		for (const model of MODELS) {
			const total = model.maxInputTokens + model.maxOutputTokens;

			expect(model.maxInputTokens, `${model.id} prompt budget`).toBeGreaterThan(0);
			expect(model.maxOutputTokens, `${model.id} output budget`).toBeGreaterThan(0);
			expect(model.maxOutputTokens, `${model.id} output <= window`).toBeLessThanOrEqual(total);
		}
	});

	it('keeps known windows intact instead of inflating them', () => {
		const expectations: Record<string, number> = {
			'gpt-4o': 128000,
			'claude-opus-4-6': 1000000,
			'claude-sonnet-4-6': 1000000,
			'deepseek-v4-flash': 1000000,
			'deepseek-v4-pro': 1000000,
			'gemini-3.6-flash': 1048576,
			'gemini-2.5-flash': 1048576,
			'mistral-small-latest': 262144,
			'mistral-medium-3-5': 262144,
			'gpt-5.5': 1050000,
			'gpt-5.6': 1050000,
			'gpt-5.6-sol': 1050000,
			'gpt-5.6-terra': 1050000,
			'gpt-5.6-luna': 1050000,
			'qwq-32b': 32768,
		};

		for (const [id, window] of Object.entries(expectations)) {
			const model = MODELS.find((entry) => entry.id === id);
			expect(model, `${id} should exist`).toBeDefined();
			expect(model!.maxInputTokens + model!.maxOutputTokens, id).toBe(window);
		}
	});
});
