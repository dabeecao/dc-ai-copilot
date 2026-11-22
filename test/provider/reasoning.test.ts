import { describe, expect, it } from 'vitest';
import {
    getDefaultReasoningRequestFormat,
    isClaudeAdaptiveModel,
    isClaudeAlwaysOnModel,
    isClaudeManualModel,
    isClaudeOpus45Model,
    isClaudeXhighModel,
    isMistralReasoningModel,
    normalizeModelId,
} from '../../src/provider/reasoning';

describe('normalizeModelId', () => {
	it('lowercases, trims, and strips provider prefixes', () => {
		expect(normalizeModelId('  mistral/mistral-small-latest ')).toBe('mistral-small-latest');
		expect(normalizeModelId('anthropic/claude-opus-4-6')).toBe('claude-opus-4-6');
		expect(normalizeModelId('DeepSeek-V4-Flash')).toBe('deepseek-v4-flash');
	});
});

describe('Claude family classification', () => {
	it('detects adaptive Claude models (4.6/4.7/4.8 and Claude 5)', () => {
		expect(isClaudeAdaptiveModel('claude-sonnet-4-6')).toBe(true);
		expect(isClaudeAdaptiveModel('claude-opus-4-7')).toBe(true);
		expect(isClaudeAdaptiveModel('claude-opus-4-8')).toBe(true);
		expect(isClaudeAdaptiveModel('claude-sonnet-5')).toBe(true);
		expect(isClaudeAdaptiveModel('claude-mythos-preview')).toBe(true);
		expect(isClaudeAdaptiveModel('claude-sonnet-4-5')).toBe(false);
	});

	it('detects manual (budget) Claude models (Claude 4.x)', () => {
		expect(isClaudeManualModel('claude-sonnet-4-5')).toBe(true);
		expect(isClaudeManualModel('claude-opus-4-5')).toBe(true);
		expect(isClaudeManualModel('claude-haiku-4')).toBe(true);
		expect(isClaudeManualModel('claude-sonnet-4-6')).toBe(false);
		expect(isClaudeManualModel('claude-opus-5')).toBe(false);
	});

	it('detects xhigh-capable Claude models', () => {
		expect(isClaudeXhighModel('claude-opus-4-7')).toBe(true);
		expect(isClaudeXhighModel('claude-opus-4-8')).toBe(true);
		expect(isClaudeXhighModel('claude-sonnet-5')).toBe(true);
		expect(isClaudeXhighModel('claude-mythos-preview')).toBe(true);
		expect(isClaudeXhighModel('claude-opus-4-6')).toBe(false);
	});

	it('detects always-on Claude models', () => {
		expect(isClaudeAlwaysOnModel('claude-opus-5')).toBe(true);
		expect(isClaudeAlwaysOnModel('claude-sonnet-5')).toBe(true);
		expect(isClaudeAlwaysOnModel('claude-opus-4-8')).toBe(false);
	});

	it('detects Claude Opus 4.5 (adaptive output_config)', () => {
		expect(isClaudeOpus45Model('claude-opus-4-5-20251101')).toBe(true);
		expect(isClaudeOpus45Model('claude-sonnet-4-5')).toBe(false);
	});
});

describe('Mistral reasoning classification', () => {
	it('detects Mistral reasoning models', () => {
		expect(isMistralReasoningModel('mistral-small-latest')).toBe(true);
		expect(isMistralReasoningModel('mistral-small-2603')).toBe(true);
		expect(isMistralReasoningModel('mistral-medium-3-5')).toBe(true);
		expect(isMistralReasoningModel('mistral-tiny')).toBe(false);
	});
});

describe('getDefaultReasoningRequestFormat', () => {
	it('maps Claude 4.6+ to adaptive', () => {
		expect(getDefaultReasoningRequestFormat('claude-sonnet-4-6')).toBe('claude_adaptive');
		expect(getDefaultReasoningRequestFormat('claude-opus-5')).toBe('claude_adaptive');
	});

	it('maps Claude 4.x to manual', () => {
		expect(getDefaultReasoningRequestFormat('claude-sonnet-4-5')).toBe('claude_manual');
	});

	it('maps Mistral reasoning models to reasoning_effort', () => {
		expect(getDefaultReasoningRequestFormat('mistral/mistral-small-latest')).toBe(
			'reasoning_effort',
		);
	});

	it('falls back to thinking for other models', () => {
		expect(getDefaultReasoningRequestFormat('deepseek-v4-flash')).toBe('thinking');
		expect(getDefaultReasoningRequestFormat('gpt-5')).toBe('thinking');
	});
});