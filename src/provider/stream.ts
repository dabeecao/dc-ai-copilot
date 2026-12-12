import vscode from 'vscode';
import { t } from '../i18n';
import { createUserFacingError } from '../client';
import { logger } from '../logger';
import type { DcAiToolCall, DcAiUsage } from '../types';
import { observeCancellationToken } from './debug';
import { createReplayMarkerPart, hasReplayMarkerMetadata } from './replay';
import type { PreparedChatRequest } from './request';

const COPILOT_USAGE_DATA_PART_MIME = 'usage';

// EMA (exponentially-moving-average) weights when calibrating chars-per-token:
// keep 70% of the running estimate and blend in 30% of the latest observation.
const CHARS_PER_TOKEN_EMA_OLD_WEIGHT = 0.7;
const CHARS_PER_TOKEN_EMA_NEW_WEIGHT = 0.3;

export interface StreamChatCompletionOptions {
	prepared: PreparedChatRequest;
	progress: vscode.Progress<vscode.LanguageModelResponsePart>;
	token: vscode.CancellationToken;
	initialResponseNotice?: string;
	getCharsPerToken: () => number;
	setCharsPerToken: (charsPerToken: number) => void;
}

export function streamChatCompletion({
	prepared,
	progress,
	token,
	initialResponseNotice,
	getCharsPerToken,
	setCharsPerToken,
}: StreamChatCompletionOptions): Promise<void> {
	const cancelListener = observeCancellationToken(token, prepared.cacheDiagnostics);

	if (initialResponseNotice) {
		progress.report(new vscode.LanguageModelTextPart(initialResponseNotice));
	}

	// Track real counters for cache diagnostics instead of hardcoding zeros.
	let reasoningTextChars = 0;
	let emittedToolCalls = 0;
	// VS Code's chat renderer groups streamed thinking chunks by their part id.
	// A single stable id for the whole response keeps them in one thinking block
	// instead of fragmenting each chunk into a separate block (vscode#5907).
	const thinkingId = `dc-ai-thinking-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

	return prepared.client
		.streamChatCompletion(
			prepared.request,
			{
				onContent: (content: string) => {
					progress.report(new vscode.LanguageModelTextPart(content));
				},

				onThinking: (text: string) => {
					reasoningTextChars += text.length;
					// Only send reasoning to hosts with a dedicated thinking part.
					if (typeof vscode.LanguageModelThinkingPart === 'function') {
						progress.report(
							new vscode.LanguageModelThinkingPart(
								text,
								thinkingId,
							) as unknown as vscode.LanguageModelResponsePart,
						);
					}
				},

				onToolCall: (toolCall: DcAiToolCall, input: object) => {
					if (!prepared.request.tools?.length) throw new Error(t('error.stream.invalidTool'));
					emittedToolCalls += 1;
					progress.report(
						new vscode.LanguageModelToolCallPart(toolCall.id, toolCall.function.name, input),
					);
				},

				onError: (error: Error) => {
					throw createUserFacingError(error);
				},

				onDone: () => {
					if (hasReplayMarkerMetadata(prepared.replayMarkerMetadata)) {
						progress.report(createReplayMarkerPart(prepared.replayMarkerMetadata));
					}
					prepared.cacheDiagnostics.onDone({
						reasoningTextChars,
						emittedToolCalls,
						// Tool-drift/preflight tracking was removed; no trailing results are counted.
						trailingToolResults: 0,
					});
				},

				onUsage: (usage) => {
					const charsPerToken = updateCharsPerToken(
						prepared.totalRequestChars,
						usage,
						getCharsPerToken(),
					);
					setCharsPerToken(charsPerToken);
					prepared.cacheDiagnostics.onUsage(usage, charsPerToken);
					reportCopilotContextUsage(progress, usage);
				},
			},
			token,
		)
		.finally(() => {
			cancelListener.dispose();
		});
}

function updateCharsPerToken(
	totalRequestChars: number,
	usage: DcAiUsage,
	charsPerToken: number,
): number {
	if (totalRequestChars > 0 && Number.isFinite(usage.prompt_tokens) && usage.prompt_tokens > 0) {
		const observedRatio = totalRequestChars / usage.prompt_tokens;
		// Tool schemas and image tokens aren't proportional to message text.
		if (observedRatio < 0.5 || observedRatio > 8) return charsPerToken;
		return (
			charsPerToken * CHARS_PER_TOKEN_EMA_OLD_WEIGHT +
			observedRatio * CHARS_PER_TOKEN_EMA_NEW_WEIGHT
		);
	}
	return charsPerToken;
}

function reportCopilotContextUsage(
	progress: vscode.Progress<vscode.LanguageModelResponsePart>,
	usage: DcAiUsage,
): void {
	const data = {
		prompt_tokens: usage.prompt_tokens,
		completion_tokens: usage.completion_tokens,
		total_tokens: usage.total_tokens,
		prompt_tokens_details: {
			cached_tokens:
				usage.prompt_tokens_details?.cached_tokens ?? usage.prompt_cache_hit_tokens ?? 0,
		},
	};

	try {
		progress.report(
			new vscode.LanguageModelDataPart(
				new TextEncoder().encode(JSON.stringify(data)),
				COPILOT_USAGE_DATA_PART_MIME,
			),
		);
	} catch (error) {
		logger.warn('Failed to report usage data:', error);
	}
}
