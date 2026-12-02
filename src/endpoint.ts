import { DEFAULT_BASE_URL } from './consts';

export const OFFICIAL_DC_AI_HOST = new URL(DEFAULT_BASE_URL).hostname.toLowerCase();

const MAX_REDIRECTS = 3;

const PRIVATE_HOSTNAMES = new Set([
	'localhost',
	'localhost.localdomain',
	'metadata',
	'metadata.google.internal',
	'instance-data',
]);

export interface BaseUrlValidationOptions {
	readonly allowPrivate?: boolean;
}

export function isOfficialDcAiBaseUrl(baseUrl: string): boolean {
	try {
		return new URL(baseUrl).hostname.toLowerCase() === OFFICIAL_DC_AI_HOST;
	} catch {
		return false;
	}
}

export function normalizeBaseUrl(baseUrl: string): string {
	return baseUrl.trim().replace(/\/+$/u, '');
}

/**
 * Whether an IP literal or hostname points at the local machine, a private
 * network, or cloud metadata endpoints.
 */
export function isPrivateHost(hostname: string): boolean {
	const host = String(hostname)
		.trim()
		.toLowerCase()
		.replace(/^\.|\[|\]$/gu, '')
		.replace(/\.$/u, '');
	if (host.length === 0) {
		return true;
	}
	if (PRIVATE_HOSTNAMES.has(host)) {
		return true;
	}
	if (host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
		return true;
	}

	if (host.includes(':')) {
		if (host === '::' || host === '::1') {
			return true;
		}
		if (/^f[cd]/u.test(host) || /^fe[89ab]/u.test(host)) {
			return true;
		}
		const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/u.exec(host);
		if (mapped) {
			const high = Number.parseInt(mapped[1], 16);
			const low = Number.parseInt(mapped[2], 16);
			return isPrivateIPv4(`${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`);
		}
		return false;
	}

	return isPrivateIPv4(host);
}

function isPrivateIPv4(host: string): boolean {
	const parts = host.split('.');
	if (parts.length !== 4) {
		return false;
	}
	const octets = parts.map((part) => (/^\d{1,3}$/u.test(part) ? Number(part) : Number.NaN));
	if (octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
		return false;
	}
	const [a, b] = octets;
	if (a === 0 || a === 10 || a === 127) {
		return true;
	}
	if (a === 169 && b === 254) {
		return true;
	}
	if (a === 172 && b >= 16 && b <= 31) {
		return true;
	}
	if (a === 192 && b === 168) {
		return true;
	}
	return false;
}

/**
 * Validate and normalize a gateway base URL before outbound fetch.
 * Rejects non-http(s) schemes, embedded credentials, public http:// URLs, and
 * loopback/private/metadata hosts unless `allowPrivate` is explicitly enabled.
 */
export function validateBaseUrl(value: string, options: BaseUrlValidationOptions = {}): string {
	let url: URL;
	try {
		url = new URL(String(value).trim());
	} catch {
		throw new Error('baseUrl is not a valid absolute URL');
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:') {
		throw new Error('baseUrl must use http or https');
	}
	if (url.username || url.password) {
		throw new Error('baseUrl must not embed credentials');
	}
	if (url.protocol === 'http:' && !options.allowPrivate && !isPrivateHost(url.hostname)) {
		throw new Error('baseUrl must use https for a public gateway');
	}
	if (!options.allowPrivate && isPrivateHost(url.hostname)) {
		throw new Error(
			'baseUrl points to a private or loopback address. Enable "dc-ai-copilot.allowPrivateBaseUrl" if you self-host the gateway.',
		);
	}
	return `${url.origin}${url.pathname.replace(/\/+$/u, '')}`;
}

function stripCrossHostAuthHeaders(
	headers: RequestInit['headers'],
): Record<string, string> | undefined {
	if (!headers) {
		return undefined;
	}
	const entries =
		headers instanceof Headers
			? Array.from(headers.entries())
			: Array.isArray(headers)
				? headers
				: Object.entries(headers);
	const sanitized: Record<string, string> = {};
	for (const [key, val] of entries) {
		const lower = key.toLowerCase();
		if (
			lower === 'authorization' ||
			lower === 'x-api-key' ||
			lower === 'x-goog-api-key' ||
			lower === 'cookie'
		) {
			continue;
		}
		if (val !== undefined) {
			sanitized[key] = val;
		}
	}
	return sanitized;
}

/**
 * Fetch a URL while validating initial target and every redirect hop against
 * `validateBaseUrl`, stripping auth headers on cross-host redirects.
 */
export async function safeFetch(
	url: string,
	init: RequestInit = {},
	options: BaseUrlValidationOptions = {},
): Promise<Response> {
	let current = validateBaseUrl(url, options);
	let currentInit = init;

	for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
		const response = await fetch(current, { ...currentInit, redirect: 'manual' });
		if (typeof response.status !== 'number' || response.status < 300 || response.status >= 400) {
			return response;
		}
		const location = response.headers?.get?.('location');
		if (!location) {
			return response;
		}
		if (hop === MAX_REDIRECTS) {
			throw new Error('too many redirects');
		}
		const nextUrl = new URL(location, current);
		const prevUrl = new URL(current);
		const validatedNext = validateBaseUrl(nextUrl.toString(), options);
		if (nextUrl.host.toLowerCase() !== prevUrl.host.toLowerCase()) {
			currentInit = {
				...currentInit,
				headers: stripCrossHostAuthHeaders(currentInit.headers),
			};
		}
		current = validatedNext;
	}

	throw new Error('too many redirects');
}
