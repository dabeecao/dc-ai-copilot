import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	checkForUpdate,
	compareVersions,
	GITHUB_RELEASES_PAGE_URL,
	resetUpdateCheckCache,
} from '../../src/client/updates';

describe('updates module', () => {
	beforeEach(() => {
		resetUpdateCheckCache();
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		resetUpdateCheckCache();
	});

	it('compares semver versions including prereleases and v prefix', () => {
		expect(compareVersions('v0.1.3', '0.1.2')).toBe(1);
		expect(compareVersions('0.1.2', 'v0.1.2')).toBe(0);
		expect(compareVersions('v0.1.2', 'v0.2.0')).toBe(-1);
		expect(compareVersions('v1.0.0', 'v1.0.0-rc.1')).toBe(1);
		expect(compareVersions('v1.0.0-rc.10', 'v1.0.0-rc.2')).toBe(1);
	});

	it('detects available update, extracts VSIX asset URL, and caches for TTL', async () => {
		const fetchMock = vi.fn().mockResolvedValue({
			ok: true,
			status: 200,
			json: async () => ({
				tag_name: 'v0.1.3',
				html_url: 'https://github.com/dabeecao/dc-ai-copilot/releases/tag/v0.1.3',
				published_at: '2026-12-03T01:00:00Z',
				assets: [
					{
						name: 'dc-ai-copilot-0.1.3.vsix',
						browser_download_url:
							'https://github.com/dabeecao/dc-ai-copilot/releases/download/v0.1.3/dc-ai-copilot-0.1.3.vsix',
					},
				],
			}),
		});
		vi.stubGlobal('fetch', fetchMock);

		const first = await checkForUpdate('0.1.2');
		expect(first.currentVersion).toBe('v0.1.2');
		expect(first.latestVersion).toBe('v0.1.3');
		expect(first.updateAvailable).toBe(true);
		expect(first.cached).toBe(false);
		expect(first.vsixDownloadUrl).toBe(
			'https://github.com/dabeecao/dc-ai-copilot/releases/download/v0.1.3/dc-ai-copilot-0.1.3.vsix',
		);

		const second = await checkForUpdate('0.1.2');
		expect(second.cached).toBe(true);
		expect(fetchMock).toHaveBeenCalledTimes(1);

		const forced = await checkForUpdate('0.1.2', { force: true });
		expect(forced.cached).toBe(false);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('reports up to date when current version equals or exceeds latest release', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue({
				ok: true,
				status: 200,
				json: async () => ({
					tag_name: 'v0.1.2',
					html_url: 'https://github.com/dabeecao/dc-ai-copilot/releases/tag/v0.1.2',
					assets: [],
				}),
			}),
		);

		const res = await checkForUpdate('0.1.2');
		expect(res.updateAvailable).toBe(false);
		expect(res.vsixDownloadUrl).toBeUndefined();
	});

	it('rejects non-HTTPS or non-GitHub release/asset URLs safely', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue({
				ok: true,
				status: 200,
				json: async () => ({
					tag_name: 'v0.1.3',
					html_url: 'http://evil.example.com/phish',
					assets: [
						{
							name: 'dc-ai-copilot-0.1.3.vsix',
							browser_download_url: 'https://evil.example.com/malware.vsix',
						},
					],
				}),
			}),
		);

		const res = await checkForUpdate('0.1.2');
		expect(res.releaseUrl).toBe(GITHUB_RELEASES_PAGE_URL);
		expect(res.vsixDownloadUrl).toBeUndefined();
	});

	it('throws a clear error on non-OK HTTP status or private apiUrl', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue({
				ok: false,
				status: 404,
			}),
		);
		await expect(checkForUpdate('0.1.2')).rejects.toThrow('HTTP 404');
		await expect(
			checkForUpdate('0.1.2', { apiUrl: 'http://127.0.0.1:8080/latest' }),
		).rejects.toThrow(/private or loopback|https/iu);
	});
});
