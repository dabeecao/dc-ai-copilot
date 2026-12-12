/**
 * Shared types for the DC AI extension.
 */

// ---- API request/response types ----

/** API-level reasoning efforts. Disabling thinking is modeled separately. */
export type ReasoningEffort = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export type ThinkingEffort = 'none' | ReasoningEffort;

/** Request field used by the upstream API to control reasoning. */
export type ReasoningRequestFormat =
	| 'thinking'
	| 'reasoning_effort'
	| 'claude_adaptive'
	| 'claude_manual';

export type DcAiContentPart =
	| { type: 'text'; text: string }
	| { type: 'image_url'; image_url: { url: string } };

export interface DcAiMessage {
	role: 'system' | 'user' | 'assistant' | 'tool';
	content: string | DcAiContentPart[];
	tool_call_id?: string;
	tool_calls?: DcAiToolCall[];
	reasoning_content?: string;
}

export interface DcAiToolCall {
	id: string;
	type: 'function';
	function: {
		name: string;
		arguments: string;
	};
}

/** Structured content chunks emitted by providers such as Mistral. */
export interface DcAiStreamContentChunk {
	type?: string;
	text?: string;
	thinking?: unknown;
	content?: unknown;
}

export interface DcAiTool {
	type: 'function';
	function: {
		name: string;
		description?: string;
		parameters?: Record<string, unknown>;
	};
}

export interface DcAiUsage {
	prompt_tokens: number;
	completion_tokens: number;
	total_tokens: number;
	prompt_cache_hit_tokens?: number;
	prompt_tokens_details?: { cached_tokens?: number };
	prompt_cache_miss_tokens?: number;
}

export interface DcAiRequest {
	model: string;
	messages: DcAiMessage[];
	stream: boolean;
	temperature?: number;
	top_p?: number;
	max_tokens?: number;
	tools?: DcAiTool[];
	tool_choice?: 'none' | 'auto' | 'required';
	thinking?: {
		type: 'enabled' | 'disabled' | 'adaptive';
		budget_tokens?: number;
		display?: 'summarized' | 'omitted';
	};
	reasoning_effort?: ThinkingEffort;
	output_config?: {
		effort?: ReasoningEffort;
	};
	stream_options?: {
		include_usage: boolean;
	};
}

export interface DcAiStreamChunk {
	error?: { message?: string } | string;
	id: string;
	object: string;
	created: number;
	model: string;
	choices: Array<{
		error?: { message?: string };
		index: number;
		delta: {
			role?: string;
			content?: string | DcAiStreamContentChunk[] | null;
			reasoning_content?: string;
			tool_calls?: Array<{
				index: number;
				id?: string;
				type?: string;
				function?: {
					name?: string;
					arguments?: string;
				};
			}>;
		};
		finish_reason: string | null;
	}>;
	usage?: DcAiUsage;
}

// ---- Stream callbacks ----

export interface StreamCallbacks {
	onContent: (content: string) => void;
	onThinking: (text: string) => void;
	onToolCall: (toolCall: DcAiToolCall, input: object) => void;
	onError: (error: Error) => void;
	onDone: () => void;
	onUsage?: (usage: DcAiUsage) => void;
}

/** Common streaming client contract implemented by both wire protocols. */
export interface ChatStreamClient {
	streamChatCompletion(
		request: DcAiRequest,
		callbacks: StreamCallbacks,
		cancellationToken?: import('vscode').CancellationToken,
	): Promise<void>;
}

// ---- Model definitions ----

export type PricingCurrency = 'USD' | 'CNY';

export type PriceCategory = 'low' | 'medium' | 'high' | 'very_high';

export interface ModelPricing {
	cacheHitInput: number;
	cacheMissInput: number;
	output: number;
}

export interface ThinkingCapability {
	/** Effort values this model implements and may receive in API requests. */
	supportedEfforts: readonly ReasoningEffort[];
	defaultEffort: ThinkingEffort;
	canDisable: boolean;
	/** Provider-specific request format for reasoning controls. */
	reasoningRequestFormat?: ReasoningRequestFormat;
}

export interface ModelDefinition {
	id: string;
	name: string;
	family: string;
	version: string;
	detail: string;
	maxInputTokens: number;
	maxOutputTokens: number;
	capabilities: {
		toolCalling: boolean | number;
		imageInput: boolean;
		thinking: ThinkingCapability | false;
	};
	requiresThinkingParam: boolean;
	pricing?: Readonly<Record<PricingCurrency, ModelPricing>>;
	priceCategory?: PriceCategory;
}
