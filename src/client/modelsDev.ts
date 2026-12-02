import { safeFetch, validateBaseUrl } from '../endpoint';
import { logger } from '../logger';

export interface ModelsDevSpec {
	id: string;
	provider?: string;
	name?: string;
	reasoning?: boolean;
	modalities?: {
		input?: string[];
		output?: string[];
	};
	limit?: {
		context?: number;
		input?: number;
		output?: number;
	};
	cost?: {
		input?: number;
		output?: number;
		cache_read?: number;
		cache_write?: number;
	};
}

export interface ModelsDevStorage {
	get<T>(key: string): T | undefined;
	update(key: string, value: unknown): Thenable<void> | Promise<void>;
}

const MODELS_DEV_URL = 'https://models.dev/api.json';
const CATALOG_STORAGE_KEY = 'dc-ai-copilot.modelsDevCatalog';
const CATALOG_TIMESTAMP_KEY = 'dc-ai-copilot.modelsDevCatalogTimestamp';
const CATALOG_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours (matches dsh-dc-ai-api)

/** Providers whose copy of a shared model id is generally the canonical one. */
const PREFERRED_PROVIDERS = new Set([
	'openai',
	'anthropic',
	'google',
	'deepseek',
	'xai',
	'zhipuai',
	'alibaba',
	'moonshotai',
	'minimax',
	'mistral',
]);

let catalogCache: Map<string, ModelsDevSpec> | undefined;
let normalizedCatalogCache: Map<string, ModelsDevSpec> | undefined;
let catalogEtag: string | undefined;
let catalogLoadedAt = 0;
let catalogFetchPromise: Promise<Map<string, ModelsDevSpec>> | undefined;
let globalMemento: ModelsDevStorage | undefined;

/**
 * Normalize a model id so dotted gateway spellings match hyphenated
 * models.dev spellings (e.g. `deepseek-v4.1-flash` ↔ `deepseek-v4-1-flash`),
 * and namespaced ids match their bare tail.
 */
export function normalizeModelsDevId(id: string): string {
	const tail = String(id).toLowerCase().split('/').pop() ?? '';
	return tail
		.replace(/[._]/gu, '-')
		.replace(/[^a-z0-9-]/gu, '')
		.replace(/-+/gu, '-')
		.replace(/^-|-$/gu, '');
}

/**
 * Initialize persistent storage memento (e.g. context.globalState) to restore
 * the models.dev catalog across extension restarts without re-downloading.
 */
export function initModelsDevStorage(storage: ModelsDevStorage): void {
	globalMemento = storage;

	try {
		const saved = storage.get<Record<string, ModelsDevSpec>>(CATALOG_STORAGE_KEY);
		const timestamp = storage.get<number>(CATALOG_TIMESTAMP_KEY) ?? 0;

		if (saved && typeof saved === 'object' && Object.keys(saved).length > 0) {
			const restored = new Map<string, ModelsDevSpec>(Object.entries(saved));
			const normalized = new Map<string, ModelsDevSpec>();
			for (const [key, spec] of restored.entries()) {
				const normKey = normalizeModelsDevId(key);
				if (normKey && !normalized.has(normKey)) {
					normalized.set(normKey, spec);
				}
			}
			catalogCache = restored;
			normalizedCatalogCache = normalized;
			catalogLoadedAt = timestamp;
			logger.info(
				`Restored ${restored.size} model definitions from persistent storage (age: ${Math.round(
					(Date.now() - timestamp) / 60000,
				)}m)`,
			);
		}
	} catch (error) {
		logger.warn('Failed to restore models.dev catalog from storage:', error);
	}
}

/**
 * Reset in-memory cache and state for testing purposes.
 */
export function resetModelsDevCatalogForTesting(): void {
	catalogCache = undefined;
	normalizedCatalogCache = undefined;
	catalogEtag = undefined;
	catalogLoadedAt = 0;
	catalogFetchPromise = undefined;
	globalMemento = undefined;
}

/**
 * Fetch and build an in-memory lookup catalog from https://models.dev/api.json.
 * Uses 6-hour cache TTL with conditional ETag revalidation and persistent storage.
 */
export function fetchModelsDevCatalog(forceRefresh = false): Promise<Map<string, ModelsDevSpec>> {
	const isFresh =
		catalogCache !== undefined &&
		catalogCache.size > 0 &&
		Date.now() - catalogLoadedAt < CATALOG_CACHE_TTL_MS;

	if (isFresh && !forceRefresh && catalogCache) {
		return Promise.resolve(catalogCache);
	}

	if (catalogFetchPromise) {
		return catalogFetchPromise;
	}

	catalogFetchPromise = loadModelsDevCatalog();
	return catalogFetchPromise;
}

function isUsableCatalog(
	body: unknown,
): body is Record<string, { models?: Record<string, ModelsDevSpec> }> {
	if (body === null || typeof body !== 'object' || Array.isArray(body)) {
		return false;
	}
	for (const provider of Object.values(body as Record<string, unknown>)) {
		const models =
			provider && typeof provider === 'object'
				? (provider as { models?: unknown }).models
				: undefined;
		if (models && typeof models === 'object' && Object.keys(models).length > 0) {
			return true;
		}
	}
	return false;
}

function pickBestSpec(candidates: readonly ModelsDevSpec[]): ModelsDevSpec | undefined {
	let best: ModelsDevSpec | undefined;
	let bestScore = -1;
	for (const candidate of candidates) {
		let score = 0;
		if (Array.isArray(candidate.modalities?.input) && candidate.modalities.input.length > 0) {
			score += 4;
		}
		if (Number.isFinite(candidate.limit?.context) && (candidate.limit?.context ?? 0) > 0) {
			score += 2;
		}
		if (Number.isFinite(candidate.limit?.output) && (candidate.limit?.output ?? 0) > 0) {
			score += 1;
		}
		if (typeof candidate.reasoning === 'boolean') {
			score += 1;
		}
		if (candidate.provider && PREFERRED_PROVIDERS.has(candidate.provider.toLowerCase())) {
			score += 1;
		}
		if (score > bestScore) {
			bestScore = score;
			best = candidate;
		}
	}
	return best;
}

async function loadModelsDevCatalog(): Promise<Map<string, ModelsDevSpec>> {
	const catalog = new Map<string, ModelsDevSpec>();
	const normalizedCatalog = new Map<string, ModelsDevSpec>();
	const shortIdCandidates = new Map<string, ModelsDevSpec[]>();
	const normalizedCandidates = new Map<string, ModelsDevSpec[]>();

	try {
		const target = validateBaseUrl(MODELS_DEV_URL, { allowPrivate: false });
		const headers: Record<string, string> = {
			Accept: 'application/json',
			'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
		};
		if (catalogEtag && catalogCache && catalogCache.size > 0) {
			headers['If-None-Match'] = catalogEtag;
		}

		logger.info(`Fetching models.dev catalog from ${target}`);
		const response = await safeFetch(
			target,
			{
				method: 'GET',
				headers,
			},
			{ allowPrivate: false },
		);

		if (response.status === 304 && catalogCache && catalogCache.size > 0) {
			catalogLoadedAt = Date.now();
			return catalogCache;
		}

		if (!response.ok) {
			logger.warn(`Failed to fetch models.dev catalog (HTTP ${response.status})`);
			if (catalogCache && catalogCache.size > 0) {
				return catalogCache;
			}
			return catalog;
		}

		const body =
			typeof response.json === 'function'
				? ((await response.json()) as unknown)
				: (JSON.parse(await response.text()) as unknown);

		if (!isUsableCatalog(body)) {
			logger.warn('models.dev returned an unusable or empty catalog');
			if (catalogCache && catalogCache.size > 0) {
				return catalogCache;
			}
			return catalog;
		}

		for (const [providerId, provider] of Object.entries(body)) {
			if (provider && typeof provider.models === 'object' && provider.models !== null) {
				for (const [mId, mSpec] of Object.entries(provider.models)) {
					if (!mSpec || typeof mSpec !== 'object') {
						continue;
					}

					const spec: ModelsDevSpec = {
						id: mSpec.id || mId,
						provider: providerId,
						name: mSpec.name,
						reasoning: mSpec.reasoning,
						modalities: mSpec.modalities,
						limit: mSpec.limit,
						cost: mSpec.cost,
					};

					const rawKey = mId.trim().toLowerCase();
					catalog.set(rawKey, spec);
					if (mSpec.id && mSpec.id !== mId) {
						catalog.set(mSpec.id.trim().toLowerCase(), spec);
					}

					const normKey = normalizeModelsDevId(mId);
					if (normKey) {
						const bucket = normalizedCandidates.get(normKey) ?? [];
						bucket.push(spec);
						normalizedCandidates.set(normKey, bucket);
					}

					const shortId = (mId.includes('/') ? mId.split('/').pop() : mId)?.trim().toLowerCase();
					if (shortId) {
						const shortBucket = shortIdCandidates.get(shortId) ?? [];
						shortBucket.push(spec);
						shortIdCandidates.set(shortId, shortBucket);

						const stripped = shortId.replace(/(?:-\d{4,8}|:\w+|-free)$/u, '');
						if (stripped && stripped !== shortId) {
							const strippedBucket = shortIdCandidates.get(stripped) ?? [];
							strippedBucket.push(spec);
							shortIdCandidates.set(stripped, strippedBucket);
						}
					}
				}
			}
		}

		for (const [shortKey, specs] of shortIdCandidates.entries()) {
			if (!catalog.has(shortKey) && specs.length > 0) {
				const best = pickBestSpec(specs);
				if (best) {
					catalog.set(shortKey, best);
				}
			}
		}

		for (const [normKey, specs] of normalizedCandidates.entries()) {
			const best = pickBestSpec(specs);
			if (best) {
				normalizedCatalog.set(normKey, best);
			}
		}

		logger.info(`Loaded ${catalog.size} model definitions from models.dev catalog`);
		catalogCache = catalog;
		normalizedCatalogCache = normalizedCatalog;
		catalogEtag = response.headers?.get?.('etag') ?? undefined;
		catalogLoadedAt = Date.now();

		if (globalMemento) {
			const serialized: Record<string, ModelsDevSpec> = {};
			for (const [k, v] of catalog.entries()) {
				serialized[k] = v;
			}
			void Promise.resolve(globalMemento.update(CATALOG_STORAGE_KEY, serialized)).catch((error) =>
				logger.warn('Failed to persist models.dev catalog cache:', error),
			);
			void Promise.resolve(globalMemento.update(CATALOG_TIMESTAMP_KEY, catalogLoadedAt)).catch(
				(error) => logger.warn('Failed to persist models.dev catalog timestamp:', error),
			);
		}

		return catalog;
	} catch (error) {
		logger.warn('Error fetching models.dev catalog:', error);
		if (catalogCache && catalogCache.size > 0) {
			return catalogCache;
		}
		return catalog;
	} finally {
		catalogFetchPromise = undefined;
	}
}

/**
 * Look up a model spec in models.dev catalog by ID, short name, or normalized ID.
 */
export function lookupModelsDevSpec(modelId: string): ModelsDevSpec | undefined {
	if (!catalogCache || catalogCache.size === 0) {
		return undefined;
	}

	const lower = modelId.trim().toLowerCase();

	const direct = catalogCache.get(lower);
	if (direct) {
		return direct;
	}

	if (lower.includes('/')) {
		const short = lower.split('/').pop();
		if (short) {
			const shortEntry = catalogCache.get(short);
			if (shortEntry) {
				return shortEntry;
			}
		}
	}

	const stripped = lower.replace(/(?:-\d{4,8}|:\w+|-free)$/u, '');
	if (stripped && stripped !== lower) {
		const strippedEntry = catalogCache.get(stripped);
		if (strippedEntry) {
			return strippedEntry;
		}
		if (stripped.includes('/')) {
			const shortStripped = stripped.split('/').pop();
			if (shortStripped) {
				const shortEntry = catalogCache.get(shortStripped);
				if (shortEntry) {
					return shortEntry;
				}
			}
		}
	}

	const normKey = normalizeModelsDevId(modelId);
	if (normKey && normalizedCatalogCache) {
		return normalizedCatalogCache.get(normKey);
	}

	return undefined;
}
