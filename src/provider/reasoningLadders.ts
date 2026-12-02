import type { ReasoningEffort } from '../types';
import { isClaudeManualModel, normalizeModelId } from './reasoning';

/**
 * Vendor-documented reasoning effort ladders, aligned with the canonical
 * DC AI gateway specification (`dabeecao/dsh-dc-ai-api`, lib/catalog.js).
 *
 * `none` appears only where the vendor documents a spelling that actually
 * disables thinking (`deepseek` via `none`, or `qwen`/`other` toggle).
 * Elsewhere the ladder starts at the lowest real level: omitting the field
 * would silently fall back to the vendor's default (thinking ON).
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
	qwen: ['high'],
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
 * docs/thinking). xhigh exists only on gemini-4-neon / gemini-4-hydrogen;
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

const GEMINI_DEFAULTS: Readonly<Record<string, ReasoningEffort>> = {
	'gemini-4-carbon': 'medium',
	'gemini-4-argon': 'medium',
	'gemini-4-neon': 'high',
	'gemini-4-hydrogen': 'high',
	'gemini-3.8-flash': 'medium',
	'gemini-3.6-flash': 'medium',
	'gemini-3.5-flash-lite': 'minimal',
	'gemini-3.1-pro-preview': 'high',
	'gemini-3.1-flash-lite': 'minimal',
	'gemini-3.1-flash-lite-image': 'minimal',
	'gemini-3-flash-preview': 'high',
	'gemini-3-pro-preview': 'high',
	'gemini-2.5-pro': 'high',
	'gemini-2.5-flash': 'medium',
	'gemini-2.5-flash-lite': 'medium',
	'gemini-robotics-er-2-preview': 'high',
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
	if (id.includes('qwen') || id.includes('qwq') || vendor === 'alibaba') {
		return 'qwen';
	}
	return 'other';
}

function lookupGeminiTable<T>(table: Readonly<Record<string, T>>, id: string): T | undefined {
	if (table[id] !== undefined) {
		return table[id];
	}
	let bestKey = '';
	for (const key of Object.keys(table)) {
		if (id.startsWith(`${key}-`) && key.length > bestKey.length) {
			bestKey = key;
		}
	}
	return bestKey ? table[bestKey] : undefined;
}

/**
 * Resolve the documented reasoning-effort ladder for a model id.
 */
export function getVendorReasoningEfforts(
	modelIdInput: string,
	provider?: string,
): readonly ReasoningEffort[] {
	const id = normalizeModelId(modelIdInput);
	const family = getModelFamily(id, provider);
	if (family === 'gemini') {
		return lookupGeminiTable(GEMINI_LEVELS, id) ?? FAMILY_EFFORTS.gemini;
	}
	const override = MODEL_EFFORT_OVERRIDES[id];
	if (override) {
		return override;
	}
	if (isClaudeManualModel(id)) {
		return ['low', 'medium', 'high', 'max'];
	}
	return FAMILY_EFFORTS[family];
}

/** Whether the vendor documents a spelling or toggle that disables thinking. */
export function vendorCanDisableThinking(modelIdInput: string, provider?: string): boolean {
	const family = getModelFamily(modelIdInput, provider);
	return family === 'deepseek' || family === 'qwen' || family === 'other';
}

/** Default reasoning effort for a model, matching vendor documentation. */
export function getDefaultReasoningEffort(
	modelIdInput: string,
	supportedEfforts: readonly ReasoningEffort[],
	provider?: string,
): ReasoningEffort {
	const id = normalizeModelId(modelIdInput);
	const family = getModelFamily(id, provider);

	let preferred: ReasoningEffort | undefined;
	if (family === 'gemini') {
		preferred = lookupGeminiTable(GEMINI_DEFAULTS, id);
	} else if (family === 'claude') {
		preferred = id.includes('sonnet-4-6') ? 'medium' : 'high';
	} else if (family === 'deepseek') {
		preferred = 'high';
	}

	if (preferred && supportedEfforts.includes(preferred)) {
		return preferred;
	}
	if (supportedEfforts.includes('medium')) {
		return 'medium';
	}
	return supportedEfforts[0] ?? 'high';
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
