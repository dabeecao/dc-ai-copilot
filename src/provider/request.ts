import vscode from 'vscode';
import { AuthManager } from '../auth';
import { DcAiClient } from '../client';
import { getApiModelId, getBaseUrl, getMaxTokens } from '../config';
import { MODELS } from '../consts';
import { t } from '../i18n';
import type { ChatStreamClient, DcAiRequest, ModelDefinition, ThinkingCapability } from '../types';
import { convertMessages, countMessageChars } from './convert';
import { dumpDcAiRequest, type CacheDiagnosticsRecorder, type CacheDiagnosticsRun } from './debug';
import {
	getConfiguredThinkingEffort,
	type ModelConfigurationOptions,
	type ThinkingEffort,
} from './models';
import { getDefaultReasoningRequestFormat, isClaudeOpus45Model } from './reasoning';
import type { ConversationSegment } from './segment';
import type { ReplayMarkerMetadata } from './replay';
import { prepareRequestTools } from './tools/request';
import { resolveImageMessages, type VisionDescriber } from './vision';

export interface PreparedChatRequest {
	client: ChatStreamClient;
	request: DcAiRequest;
	isThinkingModel: boolean;
	totalRequestChars: number;
	cacheDiagnostics: CacheDiagnosticsRun;
	segment: ConversationSegment;
	initialResponseNotice?: string;
	replayMarkerMetadata: ReplayMarkerMetadata;
}

export interface PrepareChatRequestOptions {
	authManager: AuthManager;
	globalStorageUri: vscode.Uri;
	modelInfo: vscode.LanguageModelChatInformation;
	segment: ConversationSegment;
	messages: readonly vscode.LanguageModelChatRequestMessage[];
	options: vscode.ProvideLanguageModelChatResponseOptions;
	token: vscode.CancellationToken;
	cacheDiagnostics: CacheDiagnosticsRecorder;
	getVisionDescriber: () => Promise<VisionDescriber | undefined>;
	activeModels?: ModelDefinition[];
}

export async function prepareChatRequest({
	authManager,
	globalStorageUri,
	modelInfo,
	segment,
	messages,
	options,
	token,
	cacheDiagnostics,
	getVisionDescriber,
	activeModels = [],
}: PrepareChatRequestOptions): Promise<PreparedChatRequest> {
	const apiKey = await authManager.getApiKey();
	if (!apiKey) {
		throw new Error(t('auth.notConfigured'));
	}

	const baseUrl = getBaseUrl();
	// The native Language Model Chat Provider API leaves the upstream wire
	// format to the extension. Use the gateway's OpenAI Chat Completions route.
	const client: ChatStreamClient = new DcAiClient(baseUrl, apiKey);
	const modelDef =
		activeModels.find((m) => m.id === modelInfo.id) || MODELS.find((m) => m.id === modelInfo.id);
	const thinkingCapability = modelDef?.capabilities.thinking;
	const isThinkingModel = Boolean(thinkingCapability);
	const apiModelId = getApiModelId(modelInfo.id);
	const maxTokens = getMaxTokens();

	const tools = prepareRequestTools(
		modelDef?.capabilities.toolCalling ?? modelInfo.capabilities.toolCalling,
		options,
	);
	const required = options.toolMode === vscode.LanguageModelChatToolMode.Required;
	if (required && !tools?.length) throw new Error(t('error.stream.requiredTool'));

	const visionResolution = await resolveImageMessages(
		messages,
		token,
		getVisionDescriber,
		modelInfo.id,
		modelDef?.capabilities.imageInput ?? true,
	);
	const resolvedMessages = visionResolution.messages;
	const dcAiMessages = convertMessages(resolvedMessages, isThinkingModel);

	const totalRequestChars = countMessageChars(dcAiMessages);
	const baseRequest: DcAiRequest = {
		model: apiModelId,
		messages: dcAiMessages,
		stream: true,
		tools,
		tool_choice: tools?.length ? (required ? 'required' : 'auto') : undefined,
		max_tokens: maxTokens,
	};

	const configuredThinkingEffort = thinkingCapability
		? getConfiguredThinkingEffort(options as ModelConfigurationOptions, thinkingCapability)
		: 'none';

	// Disable thinking for tool requests only when the model explicitly supports it.
	// Some newer models (for example Gemini 3) cannot turn thinking off.
	const thinkingEffort =
		tools &&
		tools.length > 0 &&
		typeof thinkingCapability === 'object' &&
		thinkingCapability.canDisable
			? 'none'
			: configuredThinkingEffort;

	const request: DcAiRequest = {
		...baseRequest,
		...(typeof thinkingCapability === 'object'
			? buildReasoningRequestFields(thinkingCapability, thinkingEffort, apiModelId)
			: {}),
	};

	dumpDcAiRequest(request, {
		globalStorageUri,
		segment,
		requestKind: 'unknown',
		vscodeModelId: modelInfo.id,
		isThinkingModel,
		thinkingEffort,
		maxTokens,
		inputMessages: messages,
		resolvedMessages,
		requestOptions: options,
		visionModelId: visionResolution.visionModelId,
		visionProxySource: visionResolution.visionProxySource,
		visionStats: visionResolution.stats,
	});

	const diagnosticsRun = cacheDiagnostics.beginRequest({
		request,
		segment,
		requestKind: 'unknown',
		vscodeModelId: modelInfo.id,
		isThinkingModel,
		thinkingEffort,
		maxTokens,
		inputMessages: messages,
		resolvedMessages,
		visionModelId: visionResolution.visionModelId,
		visionProxySource: visionResolution.visionProxySource,
		visionStats: visionResolution.stats,
	});

	return {
		client,
		request,
		isThinkingModel,
		totalRequestChars,
		cacheDiagnostics: diagnosticsRun,
		segment,
		initialResponseNotice: visionResolution.initialResponseNotice,
		replayMarkerMetadata: visionResolution.replayMarkerMetadata,
	};
}

export function buildReasoningRequestFields(
	thinkingCapability: ThinkingCapability,
	thinkingEffort: ThinkingEffort,
	modelId: string,
): Pick<DcAiRequest, 'thinking' | 'reasoning_effort' | 'output_config'> {
	const requestFormat =
		thinkingCapability.reasoningRequestFormat ?? getDefaultReasoningRequestFormat(modelId);

	if (requestFormat === 'claude_adaptive') {
		if (thinkingEffort === 'none') {
			return thinkingCapability.canDisable ? { thinking: { type: 'disabled' } } : {};
		}

		return {
			thinking: { type: 'adaptive', display: 'summarized' },
			output_config: { effort: thinkingEffort },
		};
	}

	if (requestFormat === 'claude_manual') {
		if (thinkingEffort === 'none') {
			return { thinking: { type: 'disabled' } };
		}

		return {
			thinking: {
				type: 'enabled',
				budget_tokens: getClaudeThinkingBudget(thinkingEffort),
				display: 'summarized',
			},
			...(isClaudeOpus45Model(modelId) ? { output_config: { effort: thinkingEffort } } : {}),
		};
	}

	if (requestFormat === 'reasoning_effort') {
		return { reasoning_effort: thinkingEffort };
	}

	return {
		thinking: {
			type: thinkingEffort === 'none' ? 'disabled' : 'enabled',
		},
		...(thinkingEffort === 'none' ? {} : { reasoning_effort: thinkingEffort }),
	};
}

function getClaudeThinkingBudget(effort: ThinkingEffort): number {
	return {
		minimal: 1024,
		low: 2048,
		medium: 4096,
		high: 8192,
		xhigh: 12288,
		max: 12288,
	}[effort === 'none' ? 'minimal' : effort];
}
