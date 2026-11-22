import { logger } from '../logger';
import { fetchWithRetry } from './core';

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

const CATALOG_STORAGE_KEY = 'dc-ai-copilot.modelsDevCatalog';
const CATALOG_TIMESTAMP_KEY = 'dc-ai-copilot.modelsDevCatalogTimestamp';
const CATALOG_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

let catalogCache: Map<string, ModelsDevSpec> | undefined;
let catalogLoadedAt = 0;
let catalogFetchPromise: Promise<Map<string, ModelsDevSpec>> | undefined;
let globalMemento: ModelsDevStorage | undefined;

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
			catalogCache = restored;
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
	catalogLoadedAt = 0;
	catalogFetchPromise = undefined;
	globalMemento = undefined;
}

/**
 * Fetch and build an in-memory lookup catalog from https://models.dev/api.json.
 * Uses 24-hour cache TTL and persistent storage to prevent repeated downloads.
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

async function loadModelsDevCatalog(): Promise<Map<string, ModelsDevSpec>> {
	const catalog = new Map<string, ModelsDevSpec>();
	const shortIdCandidates = new Map<string, ModelsDevSpec[]>();

	try {
		logger.info('Fetching models.dev catalog from https://models.dev/api.json');
		const response = await fetchWithRetry('https://models.dev/api.json', {
			method: 'GET',
			headers: {
				Accept: 'application/json',
				'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
			},
		});

		if (!response.ok) {
			logger.warn(`Failed to fetch models.dev catalog (HTTP ${response.status})`);
			if (catalogCache && catalogCache.size > 0) {
				return catalogCache;
			}
			return catalog;
		}

		const providers = (await response.json()) as Record<
			string,
			{ models?: Record<string, ModelsDevSpec> }
		>;

		for (const [providerId, provider] of Object.entries(providers)) {
			if (provider && typeof provider.models === 'object' && provider.models !== null) {
				for (const [mId, mSpec] of Object.entries(provider.models)) {
					if (!mSpec || typeof mSpec !== 'object') continue;

					const spec: ModelsDevSpec = {
						id: mSpec.id || mId,
						provider: providerId,
						name: mSpec.name,
						reasoning: mSpec.reasoning,
						modalities: mSpec.modalities,
						limit: mSpec.limit,
						cost: mSpec.cost,
					};

					// 1. Direct qualified ID (e.g. "tencent/hy3", "openai/gpt-4o")
					const rawKey = mId.trim().toLowerCase();
					catalog.set(rawKey, spec);
					if (mSpec.id && mSpec.id !== mId) {
						catalog.set(mSpec.id.trim().toLowerCase(), spec);
					}

					// 2. Collect short IDs (e.g. "hy3" from "tencent/hy3" or "tencent-token-plan/hy3")
					const shortId = (mId.includes('/') ? mId.split('/').pop() : mId)?.trim().toLowerCase();
					if (shortId) {
						if (!shortIdCandidates.has(shortId)) {
							shortIdCandidates.set(shortId, []);
						}
						shortIdCandidates.get(shortId)!.push(spec);

						// Also index stripped suffix versions (e.g. "hy3-preview-20250226" -> "hy3-preview" -> "hy3")
						const stripped = shortId.replace(/(?:-\d{4,8}|:\w+|-free)$/u, '');
						if (stripped && stripped !== shortId) {
							if (!shortIdCandidates.has(stripped)) {
								shortIdCandidates.set(stripped, []);
							}
							shortIdCandidates.get(stripped)!.push(spec);
						}
					}
				}
			}
		}

		// Resolve short ID candidates with preference for canonical vendor provider
		for (const [shortKey, specs] of shortIdCandidates.entries()) {
			if (!catalog.has(shortKey) && specs.length > 0) {
				const preferred =
					specs.find((s) => {
						const p = (s.provider || '').toLowerCase();
						const prefix = shortKey.split(/[-_]/u)[0];
						return (
							shortKey.startsWith(p) ||
							p.includes(prefix) ||
							p === 'openai' ||
							p === 'anthropic' ||
							p.startsWith('tencent')
						);
					}) || specs[0];
				catalog.set(shortKey, preferred);
			}
		}

		logger.info(`Loaded ${catalog.size} model definitions from models.dev catalog`);
		catalogCache = catalog;
		catalogLoadedAt = Date.now();

		// Persist to global storage asynchronously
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
 * Look up a model spec in models.dev catalog by ID or short name.
 */
export function lookupModelsDevSpec(modelId: string): ModelsDevSpec | undefined {
	if (!catalogCache || catalogCache.size === 0) {
		return undefined;
	}

	const lower = modelId.trim().toLowerCase();

	// 1. Direct match
	const direct = catalogCache.get(lower);
	if (direct) {
		return direct;
	}

	// 2. Match without provider prefix (e.g. "acme/hy3" -> "hy3" or "acme/some-model" -> "some-model")
	if (lower.includes('/')) {
		const short = lower.split('/').pop();
		if (short) {
			const shortEntry = catalogCache.get(short);
			if (shortEntry) return shortEntry;
		}
	}

	// 3. Match without date/snapshot suffix (e.g. "hy3-preview-20250226" -> "hy3-preview" -> "hy3")
	const stripped = lower.replace(/(?:-\d{4,8}|:\w+|-free)$/u, '');
	if (stripped && stripped !== lower) {
		const strippedEntry = catalogCache.get(stripped);
		if (strippedEntry) return strippedEntry;
		if (stripped.includes('/')) {
			const shortStripped = stripped.split('/').pop();
			if (shortStripped) {
				const shortEntry = catalogCache.get(shortStripped);
				if (shortEntry) return shortEntry;
			}
		}
	}

	return undefined;
}
