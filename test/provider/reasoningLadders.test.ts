import { describe, expect, it } from 'vitest';
import {
	filterReasoningEfforts,
	getModelFamily,
	getVendorReasoningEfforts,
	vendorCanDisableThinking,
} from '../../src/provider/reasoningLadders';

describe('reasoning ladders (dsh-dc-ai-api parity)', () => {
	it('classifies model families from ids and providers', () => {
		expect(getModelFamily('deepseek-v4-pro')).toBe('deepseek');
		expect(getModelFamily('openai/gpt-6.2-astra')).toBe('openai');
		expect(getModelFamily('gemini-4-neon')).toBe('gemini');
		expect(getModelFamily('claude-opus-4-7')).toBe('claude');
		expect(getModelFamily('grok-4.6')).toBe('grok');
		expect(getModelFamily('glm-5.3')).toBe('glm');
		expect(getModelFamily('qwen3-235b')).toBe('qwen');
		expect(getModelFamily('some-custom-model')).toBe('other');
		expect(getModelFamily('custom-id', 'anthropic')).toBe('claude');
	});

	it('uses the DeepSeek documented ladder (no xhigh)', () => {
		expect(getVendorReasoningEfforts('deepseek-v4-flash')).toEqual(['low', 'high', 'max']);
		expect(vendorCanDisableThinking('deepseek-chat')).toBe(true);
	});

	it('uses the OpenAI 5-level ladder', () => {
		expect(getVendorReasoningEfforts('gpt-6.2-astra')).toEqual([
			'low',
			'medium',
			'high',
			'xhigh',
			'max',
		]);
		expect(vendorCanDisableThinking('gpt-6.2-astra')).toBe(false);
	});

	it('uses the per-model Gemini table', () => {
		expect(getVendorReasoningEfforts('gemini-4-neon')).toEqual([
			'low',
			'medium',
			'high',
			'xhigh',
		]);
		expect(getVendorReasoningEfforts('gemini-4-carbon')).toEqual(['low', 'medium', 'high']);
		expect(getVendorReasoningEfforts('gemini-3.6-flash')).toEqual([
			'minimal',
			'low',
			'medium',
			'high',
		]);
		expect(getVendorReasoningEfforts('gemini-3.1-flash-lite-image')).toEqual([
			'minimal',
			'high',
		]);
		// Unlisted Gemini ids fall back to the three levels every Gemini 4 takes.
		expect(getVendorReasoningEfforts('gemini-9-future')).toEqual(['low', 'medium', 'high']);
	});

	it('applies per-model vendor corrections', () => {
		// Claude 4.6 has max but not xhigh.
		expect(getVendorReasoningEfforts('claude-opus-4-6')).toEqual([
			'low',
			'medium',
			'high',
			'max',
		]);
		expect(getVendorReasoningEfforts('claude-opus-4-7')).toEqual([
			'low',
			'medium',
			'high',
			'xhigh',
			'max',
		]);
		// Grok 4.5 predates xhigh.
		expect(getVendorReasoningEfforts('grok-4.5')).toEqual(['low', 'medium', 'high']);
		expect(getVendorReasoningEfforts('grok-4.6')).toEqual([
			'low',
			'medium',
			'high',
			'xhigh',
		]);
	});

	it('filters and canonicalizes effort tokens', () => {
		expect(filterReasoningEfforts(['max', 'low', 'bogus', 'high', 'low'])).toEqual([
			'low',
			'high',
			'max',
		]);
		expect(filterReasoningEfforts([])).toEqual([]);
	});

	it('matches dsh-dc-ai-api disable rules and Gemini snapshot prefix fallback', () => {
		expect(vendorCanDisableThinking('qwen3-235b')).toBe(true);
		expect(vendorCanDisableThinking('custom-other')).toBe(true);
		expect(vendorCanDisableThinking('claude-opus-4-6')).toBe(false);
		expect(vendorCanDisableThinking('glm-5.3')).toBe(false);
		expect(getVendorReasoningEfforts('gemini-3.6-flash-preview-0425')).toEqual([
			'minimal',
			'low',
			'medium',
			'high',
		]);
	});
});
