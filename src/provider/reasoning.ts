import type { ReasoningRequestFormat } from '../types';

/**
 * Shared, provider-agnostic helpers for classifying model families from a raw
 * model id. Centralizing normalization + Claude/Mistral regexes here prevents
 * the capability picker (client/models.ts) and the request builder
 * (provider/request.ts) from drifting out of sync when new models ship.
 */

/**
 * Normalize a raw model id: lowercase, trim surrounding whitespace, and drop
 * any provider/qualifier prefix (e.g. `anthropic/claude-opus-4-6` → `claude-opus-4-6`).
 */
export function normalizeModelId(modelId: string): string {
	const normalized = modelId.trim().toLowerCase();
	return normalized.split('/').pop() ?? normalized;
}

/**
 * Claude models that use `thinking.type = adaptive` (Claude 4.6/4.7/4.8,
 * and Claude 5 family including fable/mythos/mythos-preview).
 */
export function isClaudeAdaptiveModel(modelIdInput: string): boolean {
	const modelId = normalizeModelId(modelIdInput);
	return (
		/^claude-(?:opus|sonnet)-4-(?:6|7|8)(?:-|$)/u.test(modelId) ||
		/^claude-(?:opus|sonnet|fable|mythos)-5(?:-|$)/u.test(modelId) ||
		/^claude-mythos-preview(?:-|$)/u.test(modelId)
	);
}

/**
 * Claude 4.x models that use `thinking.type = enabled` with `budget_tokens`.
 * Matches Claude 4, 4.0–4.5 (including date-suffixed snapshots) but explicitly
 * excludes the 4.6/4.7/4.8 adaptive variants.
 */
export function isClaudeManualModel(modelIdInput: string): boolean {
	const modelId = normalizeModelId(modelIdInput);
	return /^claude-(?:opus|sonnet|haiku)-4(?:-[0-5](?:-|$)|$)/u.test(modelId);
}

/**
 * Claude models that expose the extra `xhigh` reasoning effort.
 */
export function isClaudeXhighModel(modelIdInput: string): boolean {
	const modelId = normalizeModelId(modelIdInput);
	return (
		/^claude-opus-4-(?:7|8)(?:-|$)/u.test(modelId) ||
		/^claude-(?:opus|sonnet|fable|mythos)-5(?:-|$)/u.test(modelId) ||
		/^claude-mythos-preview(?:-|$)/u.test(modelId)
	);
}

/**
 * Claude models where thinking is always-on (cannot be cleanly disabled in
 * their adaptive schema), e.g. Claude Opus/Sonnet 5.
 */
export function isClaudeAlwaysOnModel(modelIdInput: string): boolean {
	const modelId = normalizeModelId(modelIdInput);
	return /^claude-(?:opus|sonnet)-5(?:-|$)/u.test(modelId);
}

/**
 * Claude Opus 4.5 — the only Opus 4.x variant that uses adaptive `output_config.effort`.
 */
export function isClaudeOpus45Model(modelIdInput: string): boolean {
	const modelId = normalizeModelId(modelIdInput);
	return /^claude-opus-4-5(?:-|$)/u.test(modelId);
}

/**
 * Mistral reasoning models that send reasoning via `reasoning_effort`.
 */
export function isMistralReasoningModel(modelIdInput: string): boolean {
	const modelId = normalizeModelId(modelIdInput);
	return /^mistral-(?:small-(?:latest|2603)|medium-(?:latest|3-5))(?:-|$)/u.test(modelId);
}

/**
 * Default reasoning request format inferred from the model family, used when a
 * model has no explicit/known capability metadata.
 */
export function getDefaultReasoningRequestFormat(modelIdInput: string): ReasoningRequestFormat {
	const modelId = normalizeModelId(modelIdInput);
	if (isClaudeAdaptiveModel(modelId)) {
		return 'claude_adaptive';
	}
	if (isClaudeManualModel(modelId)) {
		return 'claude_manual';
	}
	return isMistralReasoningModel(modelId) ? 'reasoning_effort' : 'thinking';
}
