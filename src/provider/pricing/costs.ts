import type { ModelDefinition, PriceCategory, PricingCurrency } from '../../types';

/**
 * VS Code's proposed cost fields are numeric values representing credits/price.
 * We pass raw numbers here so BYOK prices appear correctly in the native cost slots.
 *
 * Mapping:
 * - inputCost  <- cacheMissInput, the representative non-cached input price.
 * - cacheCost  <- cacheHitInput, shown separately as the cached-input tier.
 * - outputCost <- output.
 */
export interface ModelCostInformation {
	readonly inputCost?: number;
	readonly outputCost?: number;
	readonly cacheCost?: number;
	readonly priceCategory?: PriceCategory;
}

export function toModelCostInfo(
	model: ModelDefinition,
	currency?: PricingCurrency,
): ModelCostInformation {
	const activeCurrency = currency || 'USD';
	const pricing =
		model.pricing?.[activeCurrency] ?? model.pricing?.['USD'] ?? model.pricing?.['CNY'];
	if (!pricing) {
		return {};
	}

	return {
		...(model.priceCategory ? { priceCategory: model.priceCategory } : {}),
		inputCost: pricing.cacheMissInput,
		outputCost: pricing.output,
		cacheCost: pricing.cacheHitInput,
	};
}
