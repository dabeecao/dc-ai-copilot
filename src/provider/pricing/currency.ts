import vscode from 'vscode';
import { AuthManager } from '../../auth';
import { getBaseUrl } from '../../config';
import { isOfficialDcAiBaseUrl, normalizeBaseUrl } from '../../endpoint';
import type { PricingCurrency } from '../../types';

/**
 * Resolves the display currency for model pricing metadata.
 * DC AI bills in USD; no legacy `/user/balance` probe is issued.
 */
export class BalanceCurrencyResolver {
	constructor(
		_context: vscode.ExtensionContext,
		_authManager: AuthManager,
		_onDidChangeCurrency: () => void,
	) {}

	getDisplayCurrency(): PricingCurrency | undefined {
		const baseUrl = normalizeBaseUrl(getBaseUrl());
		if (!isOfficialDcAiBaseUrl(baseUrl)) {
			return undefined;
		}
		return 'USD';
	}

	refreshInBackground(): void {
		// DC AI gateway reports quota/balance in USD via /v1/dashboard/billing/subscription.
	}

	async invalidate(): Promise<void> {
		// No-op: currency is derived from the configured baseUrl without cached network state.
	}
}
