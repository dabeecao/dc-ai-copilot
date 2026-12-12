import { createHash } from 'node:crypto';
import type { Memento } from 'vscode';
import { getAllowPrivateBaseUrl } from '../config';
import { normalizeBaseUrl } from '../endpoint';
import type { ModelDefinition } from '../types';

export const MODEL_CACHE_KEY = 'dc-ai-copilot.cachedModels';

interface ModelCache {
	scope: string;
	models: ModelDefinition[];
}

// Keep one last-known list. Never put the bearer key or URL in globalState.
export function modelScope(baseUrl: string, apiKey?: string): string {
	return createHash('sha256')
		.update(JSON.stringify([normalizeBaseUrl(baseUrl), getAllowPrivateBaseUrl(), apiKey]))
		.digest('hex');
}

export function readCachedModels(state: Memento, scope: string): ModelDefinition[] {
	const cached = state.get<ModelCache>(MODEL_CACHE_KEY);
	// Older versions stored an unscoped array. Refresh it from the gateway.
	return cached?.scope === scope && Array.isArray(cached.models) ? cached.models : [];
}
