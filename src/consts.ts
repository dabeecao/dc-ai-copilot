import { DC_AI_TOOLS_LIMIT } from './provider/tools/consts';
import { splitContextWindow } from './tokenLimits';
import type { ModelDefinition } from './types';

/**
 * Compile-time constants shared across the extension.
 *
 * These do NOT depend on the VS Code runtime (no workspace configuration,
 * no secrets API). For run-time settings reads see `config.ts`.
 */

/** VS Code configuration section prefix for all extension settings. */
export const CONFIG_SECTION = 'dc-ai-copilot';

/** Default API base URL for DC AI. */
export const DEFAULT_BASE_URL = 'https://dc-ai.dabeecao.org/v1';

export const EXTERNAL_URLS = {
	dcAi: {
		apiKeys: 'https://dc-ai.dabeecao.org',
		usage: 'https://dc-ai.dabeecao.org',
		status: 'https://dc-ai.dabeecao.org',
	},
} as const;

/** URI path handled by this extension to reveal the output log. */
export const SHOW_LOGS_URI_PATH = '/showLogs';

/** URI path handled by this extension to open API key configuration. */
export const CONFIGURE_API_KEY_URI_PATH = '/setApiKey';

/** URI path handled by this extension to open vision model configuration. */
export const SET_VISION_MODEL_URI_PATH = '/setVisionModel';

// VS Code's internal LanguageModelChatMessageRole.System is not exposed in @types/vscode.
export const LANGUAGE_MODEL_CHAT_SYSTEM_ROLE = 3;

// ---- Secret keys ----

/** SecretStorage key for the DC AI API key. */
export const API_KEY_SECRET = 'dc-ai-copilot.apiKey';

/** memento key tracking whether the welcome walkthrough has been shown. */
export const WELCOME_SHOWN_KEY = 'dc-ai-copilot.welcomeShown';

// ---- Walkthrough ----

/** Walkthrough contribution ID. */
export const WALKTHROUGH_ID = 'dabeecao.dc-ai-copilot#dcAiGettingStarted';

// ---- Model registry ----

/** Default DC AI models exposed through the language model provider when dynamic fetch is pending. */
export const MODELS: ModelDefinition[] = [
	{
		id: 'dc-ai-standard',
		name: 'DC AI Standard',
		family: 'dc-ai',
		version: 'v1',
		detail: 'Standard DC AI chat model',
		...splitContextWindow({ contextWindow: 128000, outputTokens: 16384 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: true,
			thinking: false,
		},
		requiresThinkingParam: false,
	},
	{
		id: 'dc-ai-reasoning',
		name: 'DC AI Reasoning',
		family: 'dc-ai',
		version: 'v1',
		detail: 'High capability reasoning model',
		...splitContextWindow({ contextWindow: 128000, outputTokens: 16384 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: true,
			thinking: {
				supportedEfforts: ['low', 'medium', 'high', 'max'],
				defaultEffort: 'high',
				canDisable: true,
			},
		},
		requiresThinkingParam: true,
	},
	{
		id: 'gpt-4o',
		name: 'GPT-4o',
		family: 'dc-ai',
		version: 'v1',
		detail: 'OpenAI GPT-4o multimodal model',
		...splitContextWindow({ contextWindow: 128000, outputTokens: 16384 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: true,
			thinking: false,
		},
		requiresThinkingParam: false,
	},
	{
		id: 'claude-opus-4-6',
		name: 'Claude Opus 4.6',
		family: 'dc-ai',
		version: 'v1',
		detail: 'Anthropic Claude Opus 4.6 with adaptive thinking',
		...splitContextWindow({ contextWindow: 1000000, outputTokens: 128000 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: true,
			thinking: {
				supportedEfforts: ['low', 'medium', 'high', 'max'],
				defaultEffort: 'high',
				canDisable: false,
				reasoningRequestFormat: 'claude_adaptive',
			},
		},
		requiresThinkingParam: true,
	},
	{
		id: 'claude-sonnet-4-6',
		name: 'Claude Sonnet 4.6',
		family: 'dc-ai',
		version: 'v1',
		detail: 'Anthropic Claude Sonnet 4.6 with adaptive thinking',
		...splitContextWindow({ contextWindow: 1000000, outputTokens: 128000 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: true,
			thinking: {
				supportedEfforts: ['low', 'medium', 'high', 'max'],
				defaultEffort: 'medium',
				canDisable: false,
				reasoningRequestFormat: 'claude_adaptive',
			},
		},
		requiresThinkingParam: true,
	},
	{
		id: 'deepseek-v4-flash',
		name: 'DeepSeek V4 Flash',
		family: 'dc-ai',
		version: 'v1',
		detail: 'DeepSeek V4 Flash fast reasoning model',
		...splitContextWindow({ contextWindow: 1000000, outputTokens: 384000 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: false,
			thinking: {
				supportedEfforts: ['low', 'high', 'max'],
				defaultEffort: 'high',
				canDisable: true,
			},
		},
		requiresThinkingParam: true,
	},
	{
		id: 'deepseek-v4-pro',
		name: 'DeepSeek V4 Pro',
		family: 'dc-ai',
		version: 'v1',
		detail: 'DeepSeek V4 Pro flagship reasoning model',
		...splitContextWindow({ contextWindow: 1000000, outputTokens: 384000 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: false,
			thinking: {
				supportedEfforts: ['low', 'high', 'max'],
				defaultEffort: 'high',
				canDisable: true,
			},
		},
		requiresThinkingParam: true,
	},
	{
		id: 'gemini-3.6-flash',
		name: 'Gemini 3.6 Flash',
		family: 'dc-ai',
		version: 'v1',
		detail: 'Google Gemini 3.6 Flash multimodal reasoning model',
		...splitContextWindow({ contextWindow: 1048576, outputTokens: 65536 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: true,
			thinking: {
				supportedEfforts: ['minimal', 'low', 'medium', 'high'],
				defaultEffort: 'medium',
				canDisable: false,
			},
		},
		requiresThinkingParam: true,
	},
	{
		id: 'gemini-3.5-flash',
		name: 'Gemini 3.5 Flash',
		family: 'dc-ai',
		version: 'v1',
		detail: 'Google Gemini 3.5 Flash multimodal reasoning model',
		...splitContextWindow({ contextWindow: 1048576, outputTokens: 65536 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: true,
			thinking: {
				supportedEfforts: ['minimal', 'low', 'medium', 'high'],
				defaultEffort: 'medium',
				canDisable: false,
			},
		},
		requiresThinkingParam: true,
	},
	{
		id: 'gemini-2.5-flash',
		name: 'Gemini 2.5 Flash',
		family: 'dc-ai',
		version: 'v1',
		detail: 'Google Gemini 2.5 Flash multimodal reasoning model',
		...splitContextWindow({ contextWindow: 1048576, outputTokens: 65536 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: true,
			thinking: {
				supportedEfforts: ['low', 'medium', 'high'],
				defaultEffort: 'medium',
				canDisable: false,
			},
		},
		requiresThinkingParam: true,
	},
	{
		id: 'mistral-small-latest',
		name: 'Mistral Small 4',
		family: 'dc-ai',
		version: 'v1',
		detail: 'Mistral Small 4 hybrid multimodal reasoning model',
		...splitContextWindow({ contextWindow: 262144, outputTokens: 65536 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: true,
			thinking: {
				supportedEfforts: ['high'],
				defaultEffort: 'high',
				canDisable: true,
				reasoningRequestFormat: 'reasoning_effort',
			},
		},
		requiresThinkingParam: true,
	},
	{
		id: 'mistral-medium-3-5',
		name: 'Mistral Medium 3.5',
		family: 'dc-ai',
		version: 'v1',
		detail: 'Mistral Medium 3.5 multimodal reasoning model',
		...splitContextWindow({ contextWindow: 262144, outputTokens: 65536 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: true,
			thinking: {
				supportedEfforts: ['high'],
				defaultEffort: 'high',
				canDisable: true,
				reasoningRequestFormat: 'reasoning_effort',
			},
		},
		requiresThinkingParam: true,
	},
	{
		id: 'gpt-5.5',
		name: 'GPT 5.5',
		family: 'dc-ai',
		version: 'v1',
		detail: 'GPT 5.5 advanced model',
		...splitContextWindow({ contextWindow: 1050000, outputTokens: 65536 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: true,
			thinking: {
				supportedEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
				defaultEffort: 'medium',
				canDisable: false,
			},
		},
		requiresThinkingParam: true,
	},
	{
		id: 'gpt-5.6',
		name: 'GPT 5.6',
		family: 'dc-ai',
		version: 'v1',
		detail: 'GPT 5.6 flagship model',
		...splitContextWindow({ contextWindow: 1050000, outputTokens: 128000 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: true,
			thinking: {
				supportedEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
				defaultEffort: 'medium',
				canDisable: false,
			},
		},
		requiresThinkingParam: true,
	},
	{
		id: 'gpt-5.6-sol',
		name: 'GPT 5.6 Sol',
		family: 'dc-ai',
		version: 'v1',
		detail: 'GPT 5.6 Sol frontier research & coding flagship',
		...splitContextWindow({ contextWindow: 1050000, outputTokens: 128000 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: true,
			thinking: {
				supportedEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
				defaultEffort: 'medium',
				canDisable: false,
			},
		},
		requiresThinkingParam: true,
	},
	{
		id: 'gpt-5.6-terra',
		name: 'GPT 5.6 Terra',
		family: 'dc-ai',
		version: 'v1',
		detail: 'GPT 5.6 Terra balanced professional model',
		...splitContextWindow({ contextWindow: 1050000, outputTokens: 65536 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: true,
			thinking: {
				supportedEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
				defaultEffort: 'medium',
				canDisable: false,
			},
		},
		requiresThinkingParam: true,
	},
	{
		id: 'gpt-5.6-luna',
		name: 'GPT 5.6 Luna',
		family: 'dc-ai',
		version: 'v1',
		detail: 'GPT 5.6 Luna high-efficiency fast model',
		...splitContextWindow({ contextWindow: 1050000, outputTokens: 65536 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: true,
			thinking: {
				supportedEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
				defaultEffort: 'medium',
				canDisable: false,
			},
		},
		requiresThinkingParam: true,
	},
	{
		id: 'gemini-2.5-pro-thinking',
		name: 'Gemini 2.5 Pro Thinking',
		family: 'dc-ai',
		version: 'v1',
		detail: 'Google Gemini 2.5 Pro reasoning model',
		...splitContextWindow({ contextWindow: 1000000, outputTokens: 65536 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: true,
			thinking: {
				supportedEfforts: ['low', 'medium', 'high'],
				defaultEffort: 'high',
				canDisable: false,
			},
		},
		requiresThinkingParam: true,
	},
	{
		id: 'qwq-32b',
		name: 'Qwen QwQ 32B',
		family: 'dc-ai',
		version: 'v1',
		detail: 'Qwen QwQ 32B reasoning model',
		...splitContextWindow({ contextWindow: 32768, outputTokens: 16384 }),
		capabilities: {
			toolCalling: DC_AI_TOOLS_LIMIT,
			imageInput: true,
			thinking: {
				supportedEfforts: ['low', 'medium', 'high', 'max'],
				defaultEffort: 'high',
				canDisable: true,
			},
		},
		requiresThinkingParam: true,
	},
];
