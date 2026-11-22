import { describe, expect, it } from 'vitest';
import { getGatewayRoot, parseBillingInfo } from '../../src/provider/billing';

describe('billing gateway root', () => {
	it('strips /v1 and older path suffixes', () => {
		expect(getGatewayRoot('https://dc-ai.dabeecao.org/v1')).toBe('https://dc-ai.dabeecao.org');
		expect(getGatewayRoot('https://dc-ai.dabeecao.org/v1/')).toBe('https://dc-ai.dabeecao.org');
		expect(getGatewayRoot('https://dc-ai.dabeecao.org')).toBe('https://dc-ai.dabeecao.org');
	});
});

describe('parseBillingInfo (dsh-dc-ai-api contract)', () => {
	it('prefers _usd fields and never fabricates missing quota', () => {
		const subscription = {
			account_name: 'acme',
			plan: { title: 'Pro' },
			quota_period: 'weekly',
			hard_limit_usd: 100,
			soft_limit_usd: 80,
			remaining_spendable_usd: 42.5,
			window_limit: {
				limit_usd: 10,
				used_usd: 2.5,
				remaining_usd: 7.5,
				total_requests: 12,
				tokens: 3400,
				resets_at: '2026-11-23T00:00:00Z',
			},
		};
		const usage = {
			window_usage: { used_usd: 3, total_requests: 15 },
			used_today_usd: 1.25,
			daily_limit_usd: 5,
			used_today_tokens: 900,
			window_costs: [
				{ window_id: 'w1', requests: 4, tokens: 500, cost: 150 },
				{ window_id: 'w2', requests: 6, tokens: 900, cost: 275 },
			],
		};
		const info = parseBillingInfo(subscription, usage);
		expect(info.accountName).toBe('acme');
		expect(info.plan).toBe('Pro');
		expect(info.hardLimitUsd).toBe(100);
		expect(info.remainingSpendableUsd).toBe(42.5);
		// window_usage.used_usd wins over subscription's used_usd
		expect(info.window.usedUsd).toBe(3);
		expect(info.window.limitUsd).toBe(10);
		expect(info.window.remainingUsd).toBe(7.5);
		// subscription.window_limit.total_requests wins over usage's value
		// (matches dsh-dc-ai-api's `sub ?? usage` precedence).
		expect(info.window.totalRequests).toBe(12);
		expect(info.dailyUsedUsd).toBe(1.25);
		expect(info.dailyRemainingUsd).toBe(3.75);
		expect(info.dailyUsedTokens).toBe(900);
		expect(info.windowCosts.map((w) => w.costUsd)).toEqual([1.5, 2.75]);
	});

	it('returns undefined for absent values (renders as dash)', () => {
		const info = parseBillingInfo(undefined, undefined);
		expect(info.window.usedUsd).toBeUndefined();
		expect(info.window.limitUsd).toBeUndefined();
		expect(info.remainingSpendableUsd).toBeUndefined();
		expect(info.windowCosts).toEqual([]);
		expect(info.dailyRemainingUsd).toBeUndefined();
	});

	it('converts total_usage cents when no explicit used_usd is present', () => {
		const info = parseBillingInfo({}, { total_usage: 425 });
		expect(info.window.usedUsd).toBe(4.25);
	});
});
