import { getAllowPrivateBaseUrl } from '../config';
import { safeFetch, validateBaseUrl } from '../endpoint';
import { logger } from '../logger';

/**
 * Quota / billing integration with the DC AI gateway.
 *
 * Mirrors the endpoint contract of `dabeecao/dsh-dc-ai-api` (lib/catalog.js):
 *   - subscription: `/v1/dashboard/billing/subscription` → `/dashboard/...`
 *   - usage:        `/v1/usage` → `/usage` → `/v1/dashboard/billing/usage` → `/dashboard/...`
 *
 * Every numeric value is optional.  A missing value renders as "—" rather than
 * a fabricated zero: a wrong quota is worse than no quota.
 */

const BILLING_TIMEOUT_MS = 8000;

export interface BillingWindow {
	readonly limitUsd?: number;
	readonly usedUsd?: number;
	readonly remainingUsd?: number;
	readonly totalRequests?: number;
	readonly tokens?: number;
	readonly resetsAt?: string;
	readonly resetInSeconds?: number;
}

export interface BillingCostWindow {
	readonly id?: string;
	readonly startsAt?: string;
	readonly endsAt?: string;
	readonly requests?: number;
	readonly tokens?: number;
	/** Cost in USD (gateway `cost` is in cents; converted here). */
	readonly costUsd?: number;
}

export interface BillingInfo {
	readonly accountName?: string;
	readonly plan?: string;
	readonly quotaPeriod?: string;
	readonly hardLimitUsd?: number;
	readonly softLimitUsd?: number;
	readonly remainingSpendableUsd?: number;
	readonly dailyLimitUsd?: number;
	readonly dailyUsedUsd?: number;
	readonly dailyRemainingUsd?: number;
	readonly dailyResetsAt?: string;
	readonly dailyUsedTokens?: number;
	readonly window: BillingWindow;
	readonly windowCosts: readonly BillingCostWindow[];
	readonly fetchedAt: string;
}

interface BillingSubscription {
	account_name?: unknown;
	plan?: { title?: unknown } | unknown;
	quota_period?: unknown;
	hard_limit_usd?: unknown;
	soft_limit_usd?: unknown;
	remaining_spendable_usd?: unknown;
	daily_limit_usd?: unknown;
	used_today_usd?: unknown;
	remaining_today_usd?: unknown;
	daily_resets_at?: unknown;
	window_limit?: Record<string, unknown>;
	[key: string]: unknown;
}

interface BillingUsage {
	window_usage?: Record<string, unknown>;
	used_today_usd?: unknown;
	used_today_tokens?: unknown;
	daily_limit_usd?: unknown;
	remaining_spendable_usd?: unknown;
	daily_resets_at?: unknown;
	total_usage?: unknown;
	window_costs?: unknown;
	daily_costs?: unknown;
	[key: string]: unknown;
}

/** Strip any API version suffix so billing paths attach to the gateway root. */
export function getGatewayRoot(baseUrl: string): string {
	const trimmed = baseUrl.trim().replace(/\/+$/u, '');
	return trimmed.replace(/\/v?\d+(?:\/.*)?$/u, '').replace(/\/v1beta?$/u, '') || trimmed;
}

async function tryPaths(
	root: string,
	paths: readonly string[],
	apiKey: string,
	signal: AbortSignal,
	label: string,
	allowPrivate: boolean,
): Promise<unknown> {
	let lastError: Error | undefined;
	for (const path of paths) {
		try {
			const response = await safeFetch(
				`${root}${path}`,
				{
					method: 'GET',
					headers: { Accept: 'application/json', Authorization: `Bearer ${apiKey}` },
					signal,
				},
				{ allowPrivate },
			);
			if (response.status === 404) {
				lastError = new Error(`${label} returned HTTP 404`);
				continue;
			}
			if (!response.ok) {
				throw new Error(`${label} returned HTTP ${response.status}`);
			}
			return (await response.json()) as unknown;
		} catch (error) {
			if (signal.aborted) {
				throw error;
			}
			lastError = error instanceof Error ? error : new Error(String(error));
		}
	}
	throw lastError ?? new Error(`${label} is unavailable`);
}

function num(value: unknown): number | undefined {
	if (typeof value === 'number' && Number.isFinite(value)) {
		return value;
	}
	if (typeof value === 'string' && value.trim() !== '') {
		const parsed = Number(value);
		if (Number.isFinite(parsed)) {
			return parsed;
		}
	}
	return undefined;
}

function str(value: unknown): string | undefined {
	return typeof value === 'string' && value.trim() ? value : undefined;
}

function object(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

/** Fetch and normalize subscription + usage from the gateway. */
export async function fetchBillingInfo(baseUrl: string, apiKey: string): Promise<BillingInfo> {
	const allowPrivate = getAllowPrivateBaseUrl();
	const validated = validateBaseUrl(baseUrl, { allowPrivate });
	const root = getGatewayRoot(validated);
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), BILLING_TIMEOUT_MS);
	try {
		// One failing endpoint must not hide the other one's data.
		const [subscriptionResult, usageResult] = await Promise.allSettled([
			tryPaths(
				root,
				['/v1/dashboard/billing/subscription', '/dashboard/billing/subscription'],
				apiKey,
				controller.signal,
				'Billing subscription',
				allowPrivate,
			),
			tryPaths(
				root,
				['/v1/usage', '/usage', '/v1/dashboard/billing/usage', '/dashboard/billing/usage'],
				apiKey,
				controller.signal,
				'Usage',
				allowPrivate,
			),
		]);
		if (subscriptionResult.status === 'rejected') {
			logger.warn('DC AI billing subscription unavailable:', subscriptionResult.reason);
		}
		if (usageResult.status === 'rejected') {
			logger.warn('DC AI usage unavailable:', usageResult.reason);
		}
		const rawSubscription =
			subscriptionResult.status === 'fulfilled' ? subscriptionResult.value : undefined;
		const rawUsage = usageResult.status === 'fulfilled' ? usageResult.value : undefined;

		return parseBillingInfo(rawSubscription, rawUsage);
	} finally {
		clearTimeout(timeout);
	}
}

/** Normalize raw gateway payloads into the UI-facing shape. Exported for tests. */
export function parseBillingInfo(rawSubscription: unknown, rawUsage: unknown): BillingInfo {
	const sub = object(rawSubscription) as BillingSubscription | undefined;
	const usage = object(rawUsage) as BillingUsage | undefined;
	const subWindow = object(sub?.window_limit);
	const usageWindow = object(usage?.window_usage);

	const usedUsd =
		num(usageWindow?.used_usd) ??
		num(subWindow?.used_usd) ??
		(num(usage?.total_usage) === undefined ? undefined : (usage?.total_usage as number) / 100);
	const limitUsd =
		num(subWindow?.limit_usd) ?? num(usageWindow?.limit_usd) ?? num(sub?.hard_limit_usd);
	const remainingUsd =
		num(subWindow?.remaining_usd) ??
		num(usageWindow?.remaining_usd) ??
		num(sub?.remaining_spendable_usd);

	const dailyUsedUsd = num(sub?.used_today_usd) ?? num(usage?.used_today_usd);
	const dailyLimitUsd = num(sub?.daily_limit_usd) ?? num(usage?.daily_limit_usd);
	const dailyRemainingUsd =
		num(sub?.remaining_today_usd) ??
		(dailyUsedUsd !== undefined && dailyLimitUsd !== undefined
			? Math.max(0, dailyLimitUsd - dailyUsedUsd)
			: undefined);

	return {
		accountName: str(sub?.account_name),
		plan: str(object(sub?.plan)?.title),
		quotaPeriod: str(sub?.quota_period),
		hardLimitUsd: num(sub?.hard_limit_usd),
		softLimitUsd: num(sub?.soft_limit_usd),
		remainingSpendableUsd: num(sub?.remaining_spendable_usd) ?? num(usage?.remaining_spendable_usd),
		dailyLimitUsd,
		dailyUsedUsd,
		dailyRemainingUsd,
		dailyResetsAt: str(sub?.daily_resets_at) ?? str(usage?.daily_resets_at),
		dailyUsedTokens: num(usage?.used_today_tokens),
		window: {
			limitUsd,
			usedUsd,
			remainingUsd,
			totalRequests: num(subWindow?.total_requests) ?? num(usageWindow?.total_requests),
			tokens: num(subWindow?.tokens) ?? num(usageWindow?.tokens),
			resetsAt: str(subWindow?.resets_at) ?? str(usageWindow?.resets_at),
			resetInSeconds: num(subWindow?.reset_in_seconds) ?? num(usageWindow?.reset_in_seconds),
		},
		windowCosts: parseWindowCosts(usage?.window_costs),
		fetchedAt: new Date().toISOString(),
	};
}

function parseWindowCosts(value: unknown): BillingCostWindow[] {
	if (!Array.isArray(value)) {
		return [];
	}
	return value.flatMap((raw): BillingCostWindow[] => {
		const item = object(raw);
		if (!item) {
			return [];
		}
		return [
			{
				id: str(item.window_id),
				startsAt: str(item.starts_at),
				endsAt: str(item.ends_at),
				requests: num(item.requests),
				tokens: num(item.tokens),
				// The gateway's `cost` field is in cents.
				costUsd:
					num(item.cost_usd) ??
					(num(item.cost) === undefined ? undefined : (item.cost as number) / 100),
			},
		];
	});
}
