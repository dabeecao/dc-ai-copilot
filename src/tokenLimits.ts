/**
 * Token-budget helpers shared by the static model registry (`consts.ts`) and
 * the dynamic `/v1/models` mapper (`client/models.ts`).
 *
 * VS Code renders a model's context size as `maxInputTokens + maxOutputTokens`,
 * and GitHub Copilot derives its real prompt budget from that same sum. The two
 * numbers therefore have to add up to the model's actual window: copying a
 * gateway's total `context_length` (or models.dev's `limit.context`) straight
 * into `maxInputTokens` inflates the reported context size and lets Copilot
 * assemble prompts that overflow the real limit.
 */

/**
 * Total context window assumed when neither the endpoint nor models.dev reports
 * one. Matches `DEFAULT_CONTEXT_WINDOW` in the `dsh-dc-ai-api` gateway plugin so
 * both clients describe the same fallback model identically.
 */
export const DEFAULT_CONTEXT_WINDOW = 262144;

/** Output budget assumed when no cap is declared. */
export const DEFAULT_MAX_OUTPUT_TOKENS = 16384;

export interface TokenLimits {
	maxInputTokens: number;
	maxOutputTokens: number;
}

export interface ContextWindowInput {
	/** Total window: `context_length` or models.dev `limit.context`. */
	contextWindow?: number;
	/** Declared prompt budget: models.dev `limit.input`. */
	inputTokens?: number;
	/** Declared output cap: `max_tokens` or models.dev `limit.output`. */
	outputTokens?: number;
}

function positive(value: number | undefined): number | undefined {
	return typeof value === 'number' && Number.isFinite(value) && value > 0
		? Math.floor(value)
		: undefined;
}

/**
 * Split a total context window into the `maxInputTokens` / `maxOutputTokens`
 * pair VS Code expects, keeping `maxInputTokens + maxOutputTokens === window`.
 *
 * When the catalog declares an explicit prompt budget that leaves room for
 * output, it wins: models.dev already publishes the authoritative split (for
 * example `gpt-5.6-sol` is `922000 + 128000 = 1050000`). Otherwise the window is
 * divided by reserving the declared output cap, which is capped at half the
 * window so a conversation always keeps a usable prompt budget.
 */
export function splitContextWindow({
	contextWindow,
	inputTokens,
	outputTokens,
}: ContextWindowInput): TokenLimits {
	const window = positive(contextWindow) ?? DEFAULT_CONTEXT_WINDOW;
	const declaredInput = positive(inputTokens);
	const declaredOutput = positive(outputTokens);

	if (declaredInput !== undefined && declaredInput < window) {
		const remaining = window - declaredInput;
		const output = Math.min(declaredOutput ?? DEFAULT_MAX_OUTPUT_TOKENS, remaining);

		return {
			maxInputTokens: window - output,
			maxOutputTokens: Math.max(1, output),
		};
	}

	const maxOutputTokens = Math.max(
		1,
		Math.min(declaredOutput ?? DEFAULT_MAX_OUTPUT_TOKENS, Math.floor(window / 2)),
	);

	return { maxInputTokens: window - maxOutputTokens, maxOutputTokens };
}
