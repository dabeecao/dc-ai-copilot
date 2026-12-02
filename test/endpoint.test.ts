import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	isOfficialDcAiBaseUrl,
	isPrivateHost,
	safeFetch,
	validateBaseUrl,
} from '../src/endpoint';

afterEach(() => {
	vi.restoreAllMocks();
});

describe('endpoint security & URL validation', () => {
	it('recognizes dc-ai.dabeecao.org as official and rejects legacy api.deepseek.com', () => {
		expect(isOfficialDcAiBaseUrl('https://dc-ai.dabeecao.org/v1')).toBe(true);
		expect(isOfficialDcAiBaseUrl('https://dc-ai.dabeecao.org')).toBe(true);
		expect(isOfficialDcAiBaseUrl('https://api.deepseek.com/v1')).toBe(false);
		expect(isOfficialDcAiBaseUrl('not-a-url')).toBe(false);
	});

	it('identifies private, loopback, and metadata hostnames', () => {
		expect(isPrivateHost('localhost')).toBe(true);
		expect(isPrivateHost('127.0.0.1')).toBe(true);
		expect(isPrivateHost('::1')).toBe(true);
		expect(isPrivateHost('10.0.0.5')).toBe(true);
		expect(isPrivateHost('172.16.1.1')).toBe(true);
		expect(isPrivateHost('192.168.1.10')).toBe(true);
		expect(isPrivateHost('169.254.169.254')).toBe(true);
		expect(isPrivateHost('metadata.google.internal')).toBe(true);
		expect(isPrivateHost('gateway.local')).toBe(true);
		expect(isPrivateHost('dc-ai.dabeecao.org')).toBe(false);
		expect(isPrivateHost('8.8.8.8')).toBe(false);
	});

	it('enforces https and blocks private hosts unless allowPrivate is enabled', () => {
		expect(validateBaseUrl('https://dc-ai.dabeecao.org/v1/')).toBe(
			'https://dc-ai.dabeecao.org/v1',
		);
		expect(() => validateBaseUrl('http://dc-ai.dabeecao.org/v1')).toThrow(/https/iu);
		expect(() => validateBaseUrl('https://user:pass@dc-ai.dabeecao.org/v1')).toThrow(
			/credentials/iu,
		);
		expect(() => validateBaseUrl('http://127.0.0.1:8080/v1')).toThrow(/private or loopback/iu);
		expect(validateBaseUrl('http://127.0.0.1:8080/v1', { allowPrivate: true })).toBe(
			'http://127.0.0.1:8080/v1',
		);
	});

	it('validates redirect hops and strips auth headers cross-host in safeFetch', async () => {
		const fetchSpy = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValueOnce(
				new Response(null, {
					status: 302,
					headers: { location: 'https://other.example.com/v1/models' },
				}),
			)
			.mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }));

		const res = await safeFetch('https://dc-ai.dabeecao.org/v1/models', {
			headers: { Authorization: 'Bearer secret', Accept: 'application/json' },
		});
		expect(res.status).toBe(200);
		expect(fetchSpy).toHaveBeenCalledTimes(2);
		const secondCallHeaders = fetchSpy.mock.calls[1][1]?.headers as Record<string, string>;
		expect(secondCallHeaders['Authorization']).toBeUndefined();
		expect(secondCallHeaders['Accept']).toBe('application/json');
	});

	it('blocks redirects to private/loopback addresses', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
			new Response(null, {
				status: 302,
				headers: { location: 'http://169.254.169.254/latest/meta-data' },
			}),
		);

		await expect(safeFetch('https://dc-ai.dabeecao.org/v1/models')).rejects.toThrow(
			/private or loopback/iu,
		);
	});
});
