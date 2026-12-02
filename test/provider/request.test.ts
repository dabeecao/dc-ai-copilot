import { describe, expect, it } from 'vitest';
import { buildReasoningRequestFields } from '../../src/provider/request';

const mistralThinking = {
	supportedEfforts: ['high'] as const,
	defaultEffort: 'high' as const,
	canDisable: true,
	reasoningRequestFormat: 'reasoning_effort' as const,
};

const legacyThinking = {
	supportedEfforts: ['low', 'medium', 'high'] as const,
	defaultEffort: 'medium' as const,
	canDisable: true,
};

const claudeAdaptiveThinking = {
	supportedEfforts: ['low', 'medium', 'high', 'max'] as const,
	defaultEffort: 'high' as const,
	canDisable: true,
	reasoningRequestFormat: 'claude_adaptive' as const,
};

const claudeManualThinking = {
	supportedEfforts: ['low', 'medium', 'high', 'max'] as const,
	defaultEffort: 'high' as const,
	canDisable: true,
	reasoningRequestFormat: 'claude_manual' as const,
};

describe('reasoning request format', () => {
	it('uses reasoning_effort only for Mistral', () => {
		expect(buildReasoningRequestFields(mistralThinking, 'none', 'mistral-small-latest')).toEqual({
			reasoning_effort: 'none',
		});
		expect(buildReasoningRequestFields(mistralThinking, 'high', 'mistral-medium-3-5')).toEqual({
			reasoning_effort: 'high',
		});
	});

	it('keeps the thinking object for legacy DeepSeek-compatible models', () => {
		expect(buildReasoningRequestFields(legacyThinking, 'none', 'deepseek-v4-flash')).toEqual({
			thinking: { type: 'disabled' },
		});
		expect(buildReasoningRequestFields(legacyThinking, 'high', 'deepseek-v4-flash')).toEqual({
			thinking: { type: 'enabled' },
			reasoning_effort: 'high',
		});
	});

	it('protects cached Mistral capabilities without the new format flag', () => {
		expect(
			buildReasoningRequestFields(legacyThinking, 'none', 'mistral/mistral-small-2603'),
		).toEqual({ reasoning_effort: 'none' });
	});

	it('uses Claude adaptive thinking and output effort', () => {
		expect(
			buildReasoningRequestFields(claudeAdaptiveThinking, 'high', 'claude-sonnet-4-6'),
		).toEqual({
			thinking: { type: 'adaptive', display: 'summarized' },
			output_config: { effort: 'high' },
		});
		expect(buildReasoningRequestFields(claudeAdaptiveThinking, 'none', 'claude-opus-4-6')).toEqual(
			{ thinking: { type: 'disabled' } },
		);
		expect(
			buildReasoningRequestFields(
				{ ...claudeAdaptiveThinking, canDisable: false },
				'none',
				'claude-opus-4-7',
			),
		).toEqual({});
	});

	it('uses a bounded token budget for legacy Claude thinking', () => {
		expect(
			buildReasoningRequestFields(claudeManualThinking, 'high', 'claude-sonnet-4-5-20250929'),
		).toEqual({
			thinking: { type: 'enabled', budget_tokens: 8192, display: 'summarized' },
		});
		expect(
			buildReasoningRequestFields(claudeManualThinking, 'high', 'claude-opus-4-5-20251101'),
		).toEqual({
			thinking: { type: 'enabled', budget_tokens: 8192, display: 'summarized' },
			output_config: { effort: 'high' },
		});
	});
});
