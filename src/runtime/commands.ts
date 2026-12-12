import vscode from 'vscode';
import { EXTERNAL_URLS } from '../consts';
import { t } from '../i18n';
import { logger } from '../logger';
import { ensureRequestDumpRoot } from '../provider/debug';
import { fixToolSearch } from './toolSearch';

export function registerCommands(
	context: vscode.ExtensionContext,
	onCheckUpdates?: () => Promise<void>,
): void {
	context.subscriptions.push(
		vscode.commands.registerCommand('dc-ai-copilot.openSettings', () =>
			vscode.commands.executeCommand(
				'workbench.action.openSettings',
				'@ext:' + context.extension.id,
			),
		),
		vscode.commands.registerCommand('dc-ai-copilot.fixToolSearch', fixToolSearch),
		vscode.commands.registerCommand('dc-ai-copilot.focusSettingsView', () =>
			vscode.commands.executeCommand('dc-ai-copilot.settingsView.focus'),
		),
		vscode.commands.registerCommand('dc-ai-copilot.showLogs', () => logger.show()),
		vscode.commands.registerCommand('dc-ai-copilot.openRequestDumpsFolder', () =>
			openRequestDumpsFolder(context),
		),
		vscode.commands.registerCommand('dc-ai-copilot.getApiKey', () =>
			vscode.env.openExternal(vscode.Uri.parse(EXTERNAL_URLS.dcAi.apiKeys)),
		),
		vscode.commands.registerCommand('dc-ai-copilot.checkForUpdates', () =>
			onCheckUpdates ? onCheckUpdates() : Promise.resolve(),
		),
	);
}

async function openRequestDumpsFolder(context: vscode.ExtensionContext): Promise<void> {
	try {
		const root = await ensureRequestDumpRoot(context.globalStorageUri);
		logger.info(`Opening request dumps folder: ${root.toString(true)}`);
		await vscode.commands.executeCommand('revealFileInOS', root);
	} catch (error) {
		logger.warn('Failed to open request dumps folder', error);
		void vscode.window.showErrorMessage(t('extension.openRequestDumpsFolderFailed'));
	}
}
