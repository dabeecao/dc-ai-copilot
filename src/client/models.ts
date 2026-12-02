import { getAllowPrivateBaseUrl, getUseModelsDev } from '../config';
import { validateBaseUrl } from '../endpoint';
import { logger } from '../logger';
import {
	isClaudeAdaptiveModel,
	isClaudeManualModel,
	isMistralReasoningModel,
	normalizeModelId,
} from '../provider/reasoning';
import { DC_AI_TOOLS_LIMIT } from '../provider/tools/consts';
import { splitContextWindow } from '../tokenLimits';
import {
	filterReasoningEfforts,
	getDefaultReasoningEffort,
	getVendorReasoningEfforts,
	vendorCanDisableThinking,
} from '../provider/reasoningLadders';
import type {
	ModelDefinition,
	ModelPricing,
	PriceCategory,
	PricingCurrency,
	ReasoningEffort,
	ReasoningRequestFormat,
	ThinkingCapability,
} from '../types';
import { fetchWithRetry } from './core';
import { fetchModelsDevCatalog, lookupModelsDevSpec, type ModelsDevSpec } from './modelsDev';

export interface OpenAIModelItem {
	id: string;
	object?: string;
	created?: number;
	owned_by?: string;
	name?: string;
	description?: string;
	context_length?: number;
	max_tokens?: number;
	[key: string]: unknown;
}

export interface OpenAIModelListResponse {
	object?: string;
	data?: OpenAIModelItem[];
}

/**
 * Fetch available models dynamically from the API endpoint (/models).
 * Automatically filters out non-chat models (TTS, speech, image generation)
 * and extracts pricing metadata if present.
 */
export async function fetchEndpointModels(
	baseUrl: string,
	apiKey?: string,
): Promise<ModelDefinition[]> {
	const validatedBaseUrl = validateBaseUrl(baseUrl, {
		allowPrivate: getAllowPrivateBaseUrl(),
	});
	const url = validatedBaseUrl.endsWith('/models')
		? validatedBaseUrl
		: `${validatedBaseUrl}/models`;
	const useModelsDev = getUseModelsDev();

	const headers: Record<string, string> = {
		Accept: 'application/json',
	};

	if (apiKey && apiKey.trim()) {
		headers['Authorization'] = `Bearer ${apiKey.trim()}`;
	}

	// Fetch or ensure models.dev catalog is ready (instant if cached)
	const catalogPromise = useModelsDev
		? Promise.race([
				fetchModelsDevCatalog(),
				new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 3500)),
			]).catch((err) => {
				logger.warn('Failed to load models.dev catalog:', err);
				return undefined;
			})
		: Promise.resolve(undefined);

	logger.info(`Fetching model list from endpoint: ${url}`);
	const controller = new AbortController();
	const timeoutId = setTimeout(() => controller.abort(), 15000);

	try {
		const [response] = await Promise.all([
			fetchWithRetry(url, {
				method: 'GET',
				headers,
				signal: controller.signal,
			}),
			catalogPromise,
		]);

		if (!response.ok) {
			throw new Error(`Failed to fetch models from ${url} (HTTP ${response.status})`);
		}

		const body = (await response.json()) as OpenAIModelListResponse;
		const items = body.data;

		if (!Array.isArray(items) || items.length === 0) {
			logger.warn(`No models returned from ${url}`);
			return [];
		}

		const chatModels = items.filter((item) =>
			isChatModel(item, useModelsDev ? lookupModelsDevSpec(item.id) : undefined),
		);
		return chatModels.map((item) => mapOpenAIItemToModelDefinition(item, useModelsDev));
	} finally {
		clearTimeout(timeoutId);
	}
}

export function isChatModel(item: OpenAIModelItem, devSpec?: ModelsDevSpec): boolean {
	if (!item || typeof item !== 'object' || !item.id || typeof item.id !== 'string') {
		return false;
	}
	if (Array.isArray(item.supported_endpoints) && item.supported_endpoints.length > 0) {
		const servesChat = item.supported_endpoints.some(
			(ep) =>
				typeof ep === 'string' &&
				(ep.includes('chat/completions') || ep.replace(/\/+$/u, '').endsWith('/responses')),
		);
		if (!servesChat) {
			return false;
		}
	}
	const target = item.id.toLowerCase();
	const excludedKeywords = [
		// Audio & Speech
		'tts',
		'whisper',
		'audio',
		'speech',
		'voice',
		'sound',
		'music',
		'transcribe',
		'text-to-speech',
		'speech-to-text',
		// Embedding & Rerank & Moderation
		'embed',
		'embedding',
		'bge',
		'rerank',
		'reranker',
		'vector',
		'moderation',
		// Image & Video Generation
		'image',
		'imagine',
		'dall-e',
		'dalle',
		'flux',
		'midjourney',
		'stable-diffusion',
		'sdxl',
		'image-gen',
		'imagen',
		'diffusion',
		'kolors',
		'cogview',
		'text-to-image',
		'img-gen',
		'veo',
		'sora',
	];
	if (excludedKeywords.some((keyword) => target.includes(keyword))) {
		return false;
	}
	const outputModalities = devSpec?.modalities?.output;
	if (
		Array.isArray(outputModalities) &&
		outputModalities.length > 0 &&
		outputModalities.every((modality) => modality !== 'text')
	) {
		return false;
	}
	return true;
}

const TEXT_ONLY_DESCRIPTION = /\btext[- ]only\b|\btext input\b/iu;

export function isVisionModel(item: OpenAIModelItem, useModelsDev = true): boolean {
	if (!item || typeof item !== 'object') {
		return true;
	}
	// 1. Check explicit boolean flags in item
	if (
		item.attachment === true ||
		item.vision === true ||
		item.supports_vision === true ||
		item.image_input === true
	) {
		return true;
	}
	if (
		item.attachment === false ||
		item.vision === false ||
		item.supports_vision === false ||
		item.image_input === false
	) {
		return false;
	}

	// 2. Check capabilities object if present
	if (typeof item.capabilities === 'object' && item.capabilities !== null) {
		const caps = item.capabilities as Record<string, unknown>;
		for (const value of [caps.imageInput, caps.image_input, caps.vision]) {
			const supported = getCapabilitySupport(value);
			if (supported !== undefined) {
				return supported;
			}
		}
	}

	// 2b. Gateway text-only description beats inherited models.dev base model entries
	if (typeof item.description === 'string' && TEXT_ONLY_DESCRIPTION.test(item.description)) {
		return false;
	}

	// 3. Check modalities structure (models.dev / OpenRouter schema on endpoint item)
	if (typeof item.modalities === 'object' && item.modalities !== null) {
		const modalities = item.modalities as { input?: unknown };
		if (Array.isArray(modalities.input)) {
			return modalities.input.includes('image') || modalities.input.includes('vision');
		}
	}

	// 4. Look up in models.dev catalog
	if (useModelsDev && item.id) {
		const devSpec = lookupModelsDevSpec(item.id);
		if (devSpec?.modalities?.input && Array.isArray(devSpec.modalities.input)) {
			return (
				devSpec.modalities.input.includes('image') || devSpec.modalities.input.includes('vision')
			);
		}
	}

	const target = `${item.id || ''} ${item.name || ''} ${item.description || ''}`.toLowerCase();

	// 5. Keyword heuristic for explicit non-vision indicators
	if (
		target.includes('no-vision') ||
		target.includes('nothink-text') ||
		target.includes('text-only') ||
		target.includes('non-vision')
	) {
		return false;
	}

	const knownVision = item.id ? getKnownVisionCapability(item.id) : undefined;
	if (knownVision !== undefined) {
		return knownVision;
	}

	const knownTextOnlyPatterns = [
		'deepseek-chat',
		'deepseek-v3',
		'deepseek-v4',
		'deepseek-r1',
		'deepseek-coder',
		'deepseek-reasoner',
		'hunyuan',
		'hy3',
	];
	if (knownTextOnlyPatterns.some((pattern) => target.includes(pattern))) {
		return false;
	}

	// 6. Fallback for unlisted / custom / unknown models:
	// Default to true so custom vision-capable models are not blocked from receiving image inputs.
	return true;
}

export function isThinkingModel(item: OpenAIModelItem, useModelsDev = true): boolean {
	if (!item || typeof item !== 'object') {
		return false;
	}
	// 1. Check explicit boolean flags in item
	if (
		item.reasoning === true ||
		item.thinking === true ||
		item.is_reasoning === true ||
		item.supports_thinking === true
	) {
		return true;
	}
	if (
		item.reasoning === false ||
		item.thinking === false ||
		item.is_reasoning === false ||
		item.supports_thinking === false
	) {
		return false;
	}

	// 2. Check reasoning_options or capabilities object
	if (Array.isArray(item.reasoning_options) && item.reasoning_options.length > 0) {
		return true;
	}
	if (typeof item.capabilities === 'object' && item.capabilities !== null) {
		const caps = item.capabilities as Record<string, unknown>;
		for (const value of [caps.thinking, caps.reasoning]) {
			const supported = getCapabilitySupport(value);
			if (supported !== undefined) {
				return supported;
			}
			if (value) {
				return true;
			}
		}
	}

	const target = `${item.id || ''} ${item.name || ''} ${item.description || ''}`.toLowerCase();
	if (
		target.includes('nothink') ||
		target.includes('non-reasoning') ||
		target.includes('non_reasoning') ||
		target.includes('no-reasoning') ||
		target.includes('gpt-5-chat')
	) {
		return false;
	}

	// 3. Look up in models.dev catalog.
	if (useModelsDev && item.id) {
		const devSpec = lookupModelsDevSpec(item.id);
		if (devSpec?.reasoning !== undefined) {
			return devSpec.reasoning;
		}
	}

	// 4. Built-in reasoning families (Claude adaptive/manual, Mistral reasoning).
	if (item.id) {
		const normalized = normalizeModelId(item.id);
		if (
			isClaudeAdaptiveModel(normalized) ||
			isClaudeManualModel(normalized) ||
			isMistralReasoningModel(normalized)
		) {
			return true;
		}
	}

	// 5. Keyword heuristic fallback
	const reasoningKeywords = [
		'think',
		'reason',
		'r1',
		'qwq',
		'qvq',
		'o1',
		'o3',
		'o4',
		'o5',
		'gpt-5',
		'gpt-6',
		'gemini-2.5-pro-thinking',
		'gemini-2.5-pro',
		'gemini-2.5-flash',
		'gemini-3.',
		'gemini-3-',
		'gemini-4',
		'deepseek-r1',
		'deepseek-v4',
		'grok-4',
		'glm-5',
		'mistral-small-latest',
		'mistral-small-2603',
		'mistral-medium-3-5',
		'mistral-medium-latest',
		'zero',
		'sol',
		'terra',
		'luna',
		'astra',
	];

	return reasoningKeywords.some((keyword) => target.includes(keyword));
}

function mapOpenAIItemToModelDefinition(
	item: OpenAIModelItem,
	useModelsDev = true,
): ModelDefinition {
	const id = item.id;
	const devSpec = useModelsDev ? lookupModelsDevSpec(id) : undefined;

	const isReasoning = isThinkingModel(item, useModelsDev);
	const hasVision = isVisionModel(item, useModelsDev);

	const pricing = extractPricing(item, devSpec);
	const priceCategory = computePriceCategory(pricing);
	const formattedName = formatModelDisplayName(item.name || devSpec?.name, id);

	// `context_length` (and models.dev's `limit.context`) is the TOTAL window, not
	// a prompt budget. VS Code renders the context size as maxInputTokens +
	// maxOutputTokens, so the pair has to add back up to that window.
	const { maxInputTokens, maxOutputTokens } = splitContextWindow({
		contextWindow: item.context_length ?? devSpec?.limit?.context,
		inputTokens: devSpec?.limit?.input,
		outputTokens: item.max_tokens ?? devSpec?.limit?.output,
	});

	return {
		id,
		name: formattedName,
		family: 'dc-ai',
		version: 'v1',
		detail: item.description || devSpec?.name || `DC AI model (${formattedName})`,
		maxInputTokens,
		maxOutputTokens,
		pricing,
		priceCategory,
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: hasVision,
			thinking: isReasoning ? getThinkingCapability(item, devSpec?.provider) : false,
		},
		requiresThinkingParam: isReasoning,
	};
}

function getThinkingCapability(item: OpenAIModelItem, provider?: string): ThinkingCapability {
	const explicit = getExplicitThinkingCapability(item, provider);
	if (explicit) {
		return explicit;
	}

	const vendorEfforts = getVendorReasoningEfforts(item.id, provider);
	const canDisable = vendorCanDisableThinking(item.id, provider);
	const defaultEffort = getDefaultReasoningEffort(item.id, vendorEfforts, provider);
	const reasoningRequestFormat = getReasoningRequestFormat(item.id);

	return {
		supportedEfforts: vendorEfforts,
		defaultEffort,
		canDisable,
		...(reasoningRequestFormat ? { reasoningRequestFormat } : {}),
	};
}

function getKnownVisionCapability(modelIdInput: string): boolean | undefined {
	const modelId = normalizeModelId(modelIdInput);

	if (/^deepseek-(?:chat|v3|v4(?:\.\d+)?-(?:flash|pro)|r1|coder|reasoner)(?:-|$)/u.test(modelId)) {
		return false;
	}

	if (isMistralReasoningModel(modelId) || /^gemini-(?:2\.5|3|4)(?:[.-]|$)/u.test(modelId)) {
		return true;
	}

	return undefined;
}

function getExplicitThinkingCapability(
	item: OpenAIModelItem,
	provider?: string,
): ThinkingCapability | undefined {
	const rawOptions = [item.reasoning_options, item.reasoning_efforts, item.effort].find(
		Array.isArray,
	);
	const capabilityEfforts = getCapabilityEfforts(item);
	if (!Array.isArray(rawOptions) && capabilityEfforts.length === 0) {
		return undefined;
	}

	const values = (Array.isArray(rawOptions) ? rawOptions : capabilityEfforts)
		.filter((value): value is string => typeof value === 'string')
		.map((value) => value.toLowerCase());
	// Canonicalize to the documented effort order while preserving exactly the
	// levels the gateway declared (no extra levels are invented here).
	const declared = new Set(values.filter(isReasoningEffort));
	const supportedEfforts = filterReasoningEfforts([...declared]);
	if (supportedEfforts.length === 0) {
		return undefined;
	}

	const canDisable =
		values.includes('none') ||
		(!Array.isArray(rawOptions) && vendorCanDisableThinking(item.id, provider));
	const configuredDefault = item.default_reasoning_effort;
	const vendorDefault = getDefaultReasoningEffort(item.id, supportedEfforts, provider);
	const defaultEffort =
		configuredDefault === 'none' && canDisable
			? 'none'
			: isReasoningEffort(configuredDefault) && supportedEfforts.includes(configuredDefault)
				? configuredDefault
				: vendorDefault;
	const reasoningRequestFormat = getReasoningRequestFormat(item.id);

	return {
		supportedEfforts,
		defaultEffort,
		canDisable,
		...(reasoningRequestFormat ? { reasoningRequestFormat } : {}),
	};
}

function getReasoningRequestFormat(modelId: string): ReasoningRequestFormat | undefined {
	const normalized = normalizeModelId(modelId);
	if (isClaudeAdaptiveModel(normalized)) {
		return 'claude_adaptive';
	}
	if (isClaudeManualModel(normalized)) {
		return 'claude_manual';
	}
	if (isMistralReasoningModel(normalized)) {
		return 'reasoning_effort';
	}
	return undefined;
}

function getCapabilityEfforts(item: OpenAIModelItem): ReasoningEffort[] {
	if (typeof item.capabilities !== 'object' || item.capabilities === null) {
		return [];
	}

	const effort = (item.capabilities as Record<string, unknown>).effort;
	if (Array.isArray(effort)) {
		return effort.filter(isReasoningEffort);
	}
	if (!effort || typeof effort !== 'object') {
		return [];
	}

	return Object.entries(effort)
		.filter(([key, value]) => isReasoningEffort(key) && getCapabilitySupport(value) !== false)
		.map(([key]) => key as ReasoningEffort);
}

function getCapabilitySupport(value: unknown): boolean | undefined {
	if (typeof value === 'boolean') {
		return value;
	}
	if (value && typeof value === 'object') {
		const supported = (value as Record<string, unknown>).supported;
		return typeof supported === 'boolean' ? supported : undefined;
	}
	return undefined;
}

function isReasoningEffort(value: unknown): value is ReasoningEffort {
	return (
		value === 'minimal' ||
		value === 'low' ||
		value === 'medium' ||
		value === 'high' ||
		value === 'xhigh' ||
		value === 'max'
	);
}

/**
 * Format raw model IDs / names into clean, beautifully formatted display names.
 * Examples:
 *   deepseek-v4-flash -> DeepSeek V4 Flash
 *   gpt-5.6-sol      -> GPT 5.6 Sol
 *   gemini-2.5-flash -> Gemini 2.5 Flash
 *   claude-opus-4-6 -> Claude Opus 4.6
 *   qwen-2.5-72b-instruct -> Qwen 2.5 72B Instruct
 */
export function formatModelDisplayName(rawName: string | undefined, id: string): string {
	const source = rawName && rawName.trim() && rawName.trim() !== id ? rawName.trim() : id;

	// Normalize version numbers like "4-6" into "4.6" for model IDs such as claude-opus-4-6
	const str = source.replace(/(?<=\b[a-zA-Z]+)-(\d+)-(\d+)(?=\b)/gu, '-$1.$2');

	// Split by hyphens, underscores, or spaces
	const parts = str.split(/[-_\s]+/u).filter(Boolean);

	const formatted = parts.map((part) => {
		const lower = part.toLowerCase();

		// Specific brand / acronym dictionary
		const brandMap: Record<string, string> = {
			dc: 'DC',
			ai: 'AI',
			gpt: 'GPT',
			deepseek: 'DeepSeek',
			gemini: 'Gemini',
			claude: 'Claude',
			qwen: 'Qwen',
			llama: 'Llama',
			mistral: 'Mistral',
			mixtral: 'Mixtral',
			openai: 'OpenAI',
			yi: 'Yi',
			phi: 'Phi',
			gemma: 'Gemma',
			cohere: 'Cohere',
			command: 'Command',
			instruct: 'Instruct',
			chat: 'Chat',
			coder: 'Coder',
			reasoning: 'Reasoning',
			thinking: 'Thinking',
			standard: 'Standard',
			pro: 'Pro',
			flash: 'Flash',
			ultra: 'Ultra',
			lite: 'Lite',
			mini: 'Mini',
			nano: 'Nano',
			sol: 'Sol',
			terra: 'Terra',
			luna: 'Luna',
			preview: 'Preview',
			latest: 'Latest',
			turbo: 'Turbo',
			plus: 'Plus',
			max: 'Max',
			distill: 'Distill',
		};

		if (brandMap[lower]) {
			return brandMap[lower];
		}

		// Check for Version prefixes (e.g. v4 -> V4, v5 -> V5, v2.5 -> V2.5, r1 -> R1)
		if (/^v\d+(\.\d+)?$/i.test(part)) {
			return `V${part.slice(1)}`;
		}
		if (/^r\d+$/i.test(part)) {
			return `R${part.slice(1)}`;
		}

		// Check for parameter sizes (e.g. 70b -> 70B, 8b -> 8B, 32b -> 32B)
		if (/^\d+[bBkKmM]$/i.test(part)) {
			return part.toUpperCase();
		}

		// Capitalize first letter of any other word
		return part.charAt(0).toUpperCase() + part.slice(1);
	});

	return formatted.join(' ');
}

function extractPricing(
	item: OpenAIModelItem,
	devSpec?: ModelsDevSpec,
): Readonly<Record<PricingCurrency, ModelPricing>> | undefined {
	const rawPricing = item.pricing as Record<string, unknown> | undefined;
	const rawPrice = item.price as Record<string, unknown> | undefined;
	const rawCost = item.cost as Record<string, unknown> | undefined;

	const usdObj = (rawPricing?.USD || rawPrice?.USD || rawCost?.USD) as
		| Record<string, unknown>
		| undefined;
	const cnyObj = (rawPricing?.CNY || rawPrice?.CNY || rawCost?.CNY) as
		| Record<string, unknown>
		| undefined;

	if (usdObj || cnyObj) {
		const parseObj = (obj: Record<string, unknown> | undefined): ModelPricing => {
			const input = normalizePricePer1M(
				toNum(obj?.cacheMissInput ?? obj?.cache_miss ?? obj?.input ?? obj?.prompt),
			);
			const output = normalizePricePer1M(toNum(obj?.output ?? obj?.completion));
			const cacheHit = normalizePricePer1M(
				toNum(obj?.cacheHitInput ?? obj?.cache_hit ?? obj?.cached_input ?? input),
			);
			return { cacheHitInput: cacheHit, cacheMissInput: input, output };
		};
		return {
			USD: parseObj(usdObj),
			CNY: parseObj(cnyObj),
		};
	}

	const inputVal = normalizePricePer1M(
		toNum(
			rawPricing?.input ??
				rawPricing?.prompt ??
				rawPrice?.input ??
				rawPrice?.prompt ??
				rawCost?.prompt ??
				item.input_cost ??
				item.prompt_price ??
				item.input_price,
		),
	);

	const outputVal = normalizePricePer1M(
		toNum(
			rawPricing?.output ??
				rawPricing?.completion ??
				rawPrice?.output ??
				rawPrice?.completion ??
				rawCost?.completion ??
				item.output_cost ??
				item.completion_price ??
				item.output_price,
		),
	);

	const cacheHitVal = normalizePricePer1M(
		toNum(rawPricing?.cached_input ?? rawPricing?.cache_hit ?? rawPrice?.cache_hit ?? inputVal),
	);

	if (inputVal > 0 || outputVal > 0) {
		const usd: ModelPricing = {
			cacheHitInput: cacheHitVal,
			cacheMissInput: inputVal,
			output: outputVal,
		};
		return {
			USD: usd,
			CNY: {
				cacheHitInput: cacheHitVal * 7,
				cacheMissInput: inputVal * 7,
				output: outputVal * 7,
			},
		};
	}

	// Fallback to models.dev pricing if endpoint didn't provide pricing
	if (devSpec?.cost && (devSpec.cost.input !== undefined || devSpec.cost.output !== undefined)) {
		const input = devSpec.cost.input ?? 0;
		const output = devSpec.cost.output ?? 0;
		const cacheHit = devSpec.cost.cache_read ?? input;
		if (input > 0 || output > 0) {
			return {
				USD: {
					cacheHitInput: cacheHit,
					cacheMissInput: input,
					output,
				},
				CNY: {
					cacheHitInput: cacheHit * 7,
					cacheMissInput: input * 7,
					output: output * 7,
				},
			};
		}
	}

	return undefined;
}

/**
 * Normalize price values to standard price per 1 Million (1M) tokens.
 * Many API endpoints (like OneAPI, NewAPI, OpenAI proxies) return raw cost per 1 token
 * (e.g. 0.000001 per token). If value is < 0.01 (per single token), we multiply by 1,000,000.
 */
function normalizePricePer1M(value: number): number {
	if (value > 0 && value < 0.01) {
		return Math.round(value * 1_000_000 * 10000) / 10000;
	}
	return value;
}

function toNum(val: unknown): number {
	if (typeof val === 'number' && !isNaN(val)) return val;
	if (typeof val === 'string') {
		const parsed = parseFloat(val);
		if (!isNaN(parsed)) return parsed;
	}
	return 0;
}

export function computePriceCategory(
	pricing?: Readonly<Record<PricingCurrency, ModelPricing>>,
): PriceCategory | undefined {
	if (!pricing?.USD) return undefined;
	const outputCost = pricing.USD.output;
	if (outputCost <= 0.3) return 'low';
	if (outputCost <= 1.5) return 'medium';
	if (outputCost <= 5.0) return 'high';
	return 'very_high';
}
