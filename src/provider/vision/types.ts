import type vscode from 'vscode';
import type { ReplayMarkerMetadata } from '../replay';

/**
 * The Vision Proxy uses a VS Code Language Model (from the model picker,
 * including Copilot models and DC AI models) to describe images as text.
 * There is no separate API-endpoint source anymore.
 */
export type VisionProxySource = 'vscode-lm';

export interface VisionLanguageModelOption {
	key: string;
	id: string;
	vendor: string;
	name: string;
	family: string;
	version: string;
	label: string;
	description: string;
	costDescription?: string;
}

export interface VisionImagePart {
	mimeType: string;
	data: Uint8Array;
}

export interface VisionDescriptionRequest {
	prompt: string;
	images: readonly VisionImagePart[];
	token: vscode.CancellationToken;
}

export interface VisionDescriber {
	readonly id: string;
	readonly source: VisionProxySource;
	describe(request: VisionDescriptionRequest): Promise<string>;
}

export interface VisionResolutionStats {
	inputImageParts: number;
	inputImageMessages: number;
	currentImageMessages: number;
	generatedImageMessages: number;
	replayedImageMessages: number;
	omittedImageMessages: number;
	unavailableImageMessages: number;
	failedImageMessages: number;
	droppedImageParts: number;
	markerVisionTextChars: number;
	invalidMarkerVisionMetadata: number;
}

export interface VisionResolutionResult {
	messages: readonly vscode.LanguageModelChatRequestMessage[];
	stats: VisionResolutionStats;
	replayMarkerMetadata: ReplayMarkerMetadata;
	visionModelId?: string;
	visionProxySource?: VisionProxySource;
	initialResponseNotice?: string;
}
