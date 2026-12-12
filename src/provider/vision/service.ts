import vscode from 'vscode';
import { createVSCodeLanguageModelVisionDescriberGetter } from './sources/vscode';
import type { VisionDescriber } from './types';
import { openVisionProxyPanel } from './ui/panel';

/**
 * Vision Proxy service.
 *
 * The single image-description source is a VS Code Language Model selected
 * from the model picker (auto/Copilot or a DC AI model). There is no separate
 * API-endpoint configuration anymore.
 */
export function createVisionService(context: vscode.ExtensionContext): {
	get: () => Promise<VisionDescriber | undefined>;
	reset: () => void;
	openConfiguration: () => Promise<void>;
} {
	const vscodeLm = createVSCodeLanguageModelVisionDescriberGetter();

	context.subscriptions.push(
		vscode.workspace.onDidChangeConfiguration((event) => {
			if (
				event.affectsConfiguration('dc-ai-copilot.visionModel') ||
				event.affectsConfiguration('dc-ai-copilot.visionProxy.enabledModels')
			) {
				vscodeLm.reset();
			}
		}),
	);

	return {
		get: () => vscodeLm.get(),
		reset: () => vscodeLm.reset(),
		async openConfiguration() {
			openVisionProxyPanel(context, { onDidChange: () => vscodeLm.reset() });
		},
	};
}
