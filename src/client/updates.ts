import { safeFetch } from '../endpoint';

export const GITHUB_REPO = 'dabeecao/dc-ai-copilot';
export const GITHUB_LATEST_RELEASE_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
export const GITHUB_RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO}/releases`;
export const UPDATE_CACHE_TTL_MS = 30 * 60 * 1000;
export const UPDATE_TIMEOUT_MS = 10_000;

export interface UpdateCheckResult {
	readonly currentVersion: string;
	readonly latestVersion: string;
	readonly updateAvailable: boolean;
	readonly releaseUrl: string;
	readonly vsixDownloadUrl?: string;
	readonly publishedAt?: string;
	readonly checkedAt: string;
	readonly cached: boolean;
}

export interface CheckForUpdateOptions {
	readonly force?: boolean;
	readonly apiUrl?: string;
}

interface GitHubReleaseAsset {
	readonly name?: unknown;
	readonly browser_download_url?: unknown;
}

interface GitHubReleaseResponse {
	readonly tag_name?: unknown;
	readonly html_url?: unknown;
	readonly published_at?: unknown;
	readonly assets?: readonly GitHubReleaseAsset[];
}

interface CachedUpdateEntry {
	readonly apiUrl: string;
	readonly expiresAt: number;
	readonly result: UpdateCheckResult;
}

let cachedEntry: CachedUpdateEntry | undefined;

export function resetUpdateCheckCache(): void {
	cachedEntry = undefined;
}

export function normalizeVersion(raw: string): string {
	const trimmed = String(raw ?? '').trim();
	if (!trimmed) {
		return 'v0.0.0';
	}
	return trimmed.startsWith('v') || trimmed.startsWith('V')
		? `v${trimmed.slice(1)}`
		: `v${trimmed}`;
}

interface ParsedSemver {
	readonly nums: readonly [number, number, number];
	readonly pre: string;
}

function parseSemver(raw: string): ParsedSemver | undefined {
	let s = String(raw ?? '').trim();
	if (s.startsWith('v') || s.startsWith('V')) {
		s = s.slice(1);
	}
	const plusIdx = s.indexOf('+');
	if (plusIdx >= 0) {
		s = s.slice(0, plusIdx);
	}
	let pre = '';
	const dashIdx = s.indexOf('-');
	if (dashIdx >= 0) {
		pre = s.slice(dashIdx + 1);
		s = s.slice(0, dashIdx);
	}
	const parts = s.split('.');
	if (parts.length < 1 || parts.length > 3) {
		return undefined;
	}
	const nums: [number, number, number] = [0, 0, 0];
	for (let i = 0; i < parts.length; i += 1) {
		if (!/^\d+$/u.test(parts[i])) {
			return undefined;
		}
		nums[i] = Number(parts[i]);
	}
	return { nums, pre };
}

function comparePrerelease(a: string, b: string): number {
	const pa = a.split('.');
	const pb = b.split('.');
	const limit = Math.min(pa.length, pb.length);
	for (let i = 0; i < limit; i += 1) {
		if (pa[i] === pb[i]) {
			continue;
		}
		const isNumA = /^\d+$/u.test(pa[i]);
		const isNumB = /^\d+$/u.test(pb[i]);
		if (isNumA && isNumB) {
			return Number(pa[i]) > Number(pb[i]) ? 1 : -1;
		}
		if (isNumA) {
			return -1;
		}
		if (isNumB) {
			return 1;
		}
		return pa[i] > pb[i] ? 1 : -1;
	}
	if (pa.length === pb.length) {
		return 0;
	}
	return pa.length > pb.length ? 1 : -1;
}

export function compareVersions(a: string, b: string): number {
	const pa = parseSemver(a);
	const pb = parseSemver(b);
	if (!pa || !pb) {
		const na = String(a ?? '')
			.trim()
			.replace(/^[vV]/u, '');
		const nb = String(b ?? '')
			.trim()
			.replace(/^[vV]/u, '');
		return na === nb ? 0 : na > nb ? 1 : -1;
	}
	for (let i = 0; i < 3; i += 1) {
		if (pa.nums[i] !== pb.nums[i]) {
			return pa.nums[i] > pb.nums[i] ? 1 : -1;
		}
	}
	if (pa.pre === pb.pre) {
		return 0;
	}
	if (!pa.pre) {
		return 1;
	}
	if (!pb.pre) {
		return -1;
	}
	return comparePrerelease(pa.pre, pb.pre);
}

function safeHttpsGitHubUrl(raw: unknown): string | undefined {
	if (typeof raw !== 'string') {
		return undefined;
	}
	try {
		const parsed = new URL(raw.trim());
		if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
			return undefined;
		}
		if (
			parsed.hostname.toLowerCase() !== 'github.com' &&
			!parsed.hostname.toLowerCase().endsWith('.github.com')
		) {
			return undefined;
		}
		return parsed.toString();
	} catch {
		return undefined;
	}
}

export async function checkForUpdate(
	currentVersion: string,
	options: CheckForUpdateOptions = {},
): Promise<UpdateCheckResult> {
	const apiUrl = options.apiUrl?.trim() || GITHUB_LATEST_RELEASE_URL;
	const now = Date.now();
	if (
		!options.force &&
		cachedEntry &&
		cachedEntry.apiUrl === apiUrl &&
		cachedEntry.expiresAt > now
	) {
		return { ...cachedEntry.result, cached: true };
	}

	const response = await safeFetch(
		apiUrl,
		{
			headers: {
				Accept: 'application/vnd.github+json',
				'User-Agent': 'dc-ai-copilot',
			},
			signal: AbortSignal.timeout(UPDATE_TIMEOUT_MS),
		},
		{ allowPrivate: false },
	);

	if (!response.ok) {
		throw new Error(`GitHub Releases API returned HTTP ${response.status}`);
	}

	const data = (await response.json()) as GitHubReleaseResponse;
	if (typeof data.tag_name !== 'string' || !data.tag_name.trim()) {
		throw new Error('GitHub release response missing tag_name');
	}

	const normalizedCurrent = normalizeVersion(currentVersion);
	const normalizedLatest = normalizeVersion(data.tag_name);
	const releaseUrl = safeHttpsGitHubUrl(data.html_url) ?? GITHUB_RELEASES_PAGE_URL;

	let vsixDownloadUrl: string | undefined;
	if (Array.isArray(data.assets)) {
		for (const asset of data.assets) {
			if (asset && typeof asset.name === 'string' && asset.name.toLowerCase().endsWith('.vsix')) {
				const validatedAssetUrl = safeHttpsGitHubUrl(asset.browser_download_url);
				if (validatedAssetUrl) {
					vsixDownloadUrl = validatedAssetUrl;
					break;
				}
			}
		}
	}

	const result: UpdateCheckResult = {
		currentVersion: normalizedCurrent,
		latestVersion: normalizedLatest,
		updateAvailable: compareVersions(normalizedLatest, normalizedCurrent) > 0,
		releaseUrl,
		...(vsixDownloadUrl ? { vsixDownloadUrl } : {}),
		...(typeof data.published_at === 'string' && data.published_at.trim()
			? { publishedAt: data.published_at.trim() }
			: {}),
		checkedAt: new Date(now).toISOString(),
		cached: false,
	};

	cachedEntry = {
		apiUrl,
		expiresAt: now + UPDATE_CACHE_TTL_MS,
		result,
	};

	return result;
}
