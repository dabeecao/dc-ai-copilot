import type { ReasoningEffort } from '../types';
import { normalizeModelId } from './reasoning';

/**
 * Vendor-documented reasoning effort ladders, ported from the DC AI gateway
 * plugin (`dabeecao/dsh-dc-ai-api`, lib/catalog.js).  The gateway serves many
 * vendors behind one OpenAI-compatible endpoint, so a model's ladder is a
 * vendor fact — not something to probe at request time.  Advertising a level
 * the vendor does not document makes the gateway reject the request (often as
 * a misleading HTTP 502 "all upstream providers failed").
 *
 * `none` appears only where the vendor has a spelling that actually disables
 * thinking.  Elsewhere the ladder starts at the lowest real level: omitting the
 * field would silently fall back to the vendor's default (thinking ON).
 */

const ALL_EFFORTS: readonly ReasoningEffort[] = [
	'minimal',
	'low',
	'medium',
	'high',
	'xhigh',
	'max',
];

/** Family ladder: the vendor's current-generation effort vocabulary. */
const FAMILY_EFFORTS: Readonly<Record<string, readonly ReasoningEffort[]>> = {
	// api-docs.deepseek.com: reasoning_effort accepts none/low/high/max.
	deepseek: ['low', 'high', 'max'],
	// platform.openai.com/docs/guides/reasoning: low..max are the safe common
	// set (newer GPT models reject `none`, and some reject `minimal`).
	openai: ['low', 'medium', 'high', 'xhigh', 'max'],
	gemini: ['low', 'medium', 'high'],
	// Anthropic effort: xhigh only from Opus 4.7 / Sonnet 5 / Haiku 5.5.
	claude: ['low', 'medium', 'high', 'xhigh', 'max'],
	// xAI: xhigh on 4.6+, reasoning cannot be disabled.
	grok: ['low', 'medium', 'high', 'xhigh'],
	// Z.AI GLM 5.3: exactly low/high/max, thinking cannot be disabled.
	glm: ['low', 'high', 'max'],
	// Qwen and unrecognised vendors document a toggle, not an effort scale.
	other: ['high'],
};

/** Per-model corrections where the vendor's own page narrows the family set. */
const MODEL_EFFORT_OVERRIDES: Readonly<Record<string, readonly ReasoningEffort[]>> = {
	// Anthropic: "Not every model that supports max supports xhigh" — 4.6 has
	// max but not xhigh.
	'claude-opus-4-6': ['low', 'medium', 'high', 'max'],
	'claude-sonnet-4-6': ['low', 'medium', 'high', 'max'],
	// xAI: xhigh arrived in 4.6; 4.5 silently downgrades it to high.
	'grok-4.5': ['low', 'medium', 'high'],
};

/**
 * Gemini publishes a per-model "Levels Supported" table (aistudio.google.com/
 * docs/thinking).  xhigh exists only on gemini-4-neon / gemini-4-hydrogen;
 * minimal belongs to the Flash/Flash-Lite lines, never Gemini 4.
 * Unknown/new Gemini ids fall back to the three levels every Gemini 4 accepts.
 */
const GEMINI_LEVELS: Readonly<Record<string, readonly ReasoningEffort[]>> = {
	'gemini-4-carbon': ['low', 'medium', 'high'],
	'gemini-4-argon': ['low', 'medium', 'high'],
	'gemini-4-neon': ['low', 'medium', 'high', 'xhigh'],
	'gemini-4-hydrogen': ['low', 'medium', 'high', 'xhigh'],
	'gemini-3.8-flash': ['low', 'medium', 'high'],
	'gemini-3.6-flash': ['minimal', 'low', 'medium', 'high'],
	'gemini-3.5-flash-lite': ['minimal', 'low', 'medium', 'high'],
	'gemini-3.1-pro-preview': ['low', 'medium', 'high'],
	'gemini-3.1-flash-lite': ['minimal', 'low', 'medium', 'high'],
	'gemini-3.1-flash-lite-image': ['minimal', 'high'],
	'gemini-3-flash-preview': ['minimal', 'low', 'medium', 'high'],
	'gemini-3-pro-preview': ['low', 'high'],
	'gemini-2.5-pro': ['low', 'medium', 'high'],
	'gemini-2.5-flash': ['low', 'medium', 'high'],
	'gemini-2.5-flash-lite': ['low', 'medium', 'high'],
	'gemini-robotics-er-2-preview': ['minimal', 'low', 'medium', 'high'],
};

export type ModelFamily =
	| 'deepseek'
	| 'openai'
	| 'gemini'
	| 'claude'
	| 'grok'
	| 'glm'
	| 'qwen'
	| 'other';

/** Identify the model family that decides which ladder applies. */
export function getModelFamily(modelIdInput: string, provider?: string): ModelFamily {
	const id = normalizeModelId(modelIdInput);
	const vendor = provider?.toLowerCase() ?? '';
	if (
		id.includes('deepseek') ||
		id.startsWith('r1') ||
		id.includes('-r1') ||
		vendor === 'deepseek'
	) {
		return 'deepseek';
	}
	if (
		id.startsWith('gpt-') ||
		id.includes('-gpt-') ||
		id.startsWith('o1') ||
		id.startsWith('o3') ||
		id.startsWith('o4') ||
		vendor === 'openai'
	) {
		return 'openai';
	}
	if (id.includes('gemini') || vendor === 'google') {
		return 'gemini';
	}
	if (id.includes('claude') || vendor === 'anthropic') {
		return 'claude';
	}
	if (id.includes('grok') || vendor === 'xai') {
		return 'grok';
	}
	if (id.includes('glm') || vendor === 'zhipuai' || vendor === 'z-ai') {
		return 'glm';
	}
	if (id.includes('qwen') || vendor === 'alibaba') {
		return 'qwen';
	}
	return 'other';
}

/**
 * Resolve the documented reasoning-effort ladder for a model id.
 * Returns `undefined` when no vendor ladder is known, so callers can keep
 * preferring explicit endpoint metadata over these derived defaults.
 */
export function getVendorReasoningEfforts(
	modelIdInput: string,
	provider?: string,
): readonly ReasoningEffort[] | undefined {
	const id = normalizeModelId(modelIdInput);
	const family = getModelFamily(id, provider);
	if (family === 'gemini') {
		return GEMINI_LEVELS[id] ?? FAMILY_EFFORTS.gemini;
	}
	const override = MODEL_EFFORT_OVERRIDES[id];
	if (override) {
		return override;
	}
	// Models that accept `none` are handled by the request builder's
	// canDisable flag; the ladder itself lists real levels only.
	return FAMILY_EFFORTS[family];
}

/** Whether the vendor documents a spelling that truly disables thinking. */
export function vendorCanDisableThinking(modelIdInput: string, provider?: string): boolean {
	return getModelFamily(modelIdInput, provider) === 'deepseek';
}

/** Keep only known effort tokens, in the canonical vendor order. */
export function filterReasoningEfforts(values: readonly unknown[]): ReasoningEffort[] {
	const present = new Set(
		values.filter((value): value is ReasoningEffort =>
			ALL_EFFORTS.includes(value as ReasoningEffort),
		),
	);
	return ALL_EFFORTS.filter((effort) => present.has(effort));
}
