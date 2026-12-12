import vscode from 'vscode';
import { logger } from '../logger';
import { registerToolSearch } from './toolSearch';
import { DcAiChatProvider } from '../provider';

export async function registerProvider(
	context: vscode.ExtensionContext,
): Promise<DcAiChatProvider> {
	const provider = new DcAiChatProvider(context);
	registerToolSearch(
		context,
		() => provider.getActiveModels().map((model) => model.id),
		provider.onDidChangeLanguageModelChatInformation,
	);

	context.subscriptions.push(
		vscode.commands.registerCommand('dc-ai-copilot.setApiKey', () => provider.configureApiKey()),
		vscode.commands.registerCommand('dc-ai-copilot.clearApiKey', () => provider.clearApiKey()),
		vscode.commands.registerCommand('dc-ai-copilot.fetchModels', () => provider.fetchModels(true)),
		vscode.commands.registerCommand('dc-ai-copilot.setVisionModel', () =>
			provider.setVisionModel(),
		),
		vscode.commands.registerCommand('dc-ai-copilot.setVisionProxyForModels', () =>
			provider.setVisionProxyForModels(),
		),
		vscode.lm.registerLanguageModelChatProvider('dc-ai', provider),
	);

	// Copilot Chat can serve cached model info without configurationSchema.
	// Activate it first so this refresh reaches a live listener and re-queries the provider.
	await activateCopilotChat();
	provider.refreshModelPicker();

	return provider;
}

async function activateCopilotChat(): Promise<void> {
	try {
		await vscode.extensions.getExtension('github.copilot-chat')?.activate();
	} catch (error) {
		logger.warn('Copilot Chat activation unavailable; model picker refresh may be delayed', error);
	}
}
