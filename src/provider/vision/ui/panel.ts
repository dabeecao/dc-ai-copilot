import vscode from 'vscode';
import { AuthManager } from '../../../auth';
import { getBaseUrl, getVisionProxyEnabledModels } from '../../../config';
import { MODELS } from '../../../consts';
import { t } from '../../../i18n';
import { modelScope, readCachedModels } from '../../modelCache';
import { AUTO_VISION_MODEL_KEY } from '../consts';
import { showVisionLogs } from '../log';
import {
	getConfiguredVisionModelKey,
	listVSCodeVisionModelOptions,
	pickPreferredVSCodeVisionModelKey,
	saveVSCodeVisionModelKey,
} from '../sources/vscode';
import { getVisionProxyPanelHtml, type VisionProxyPanelState } from './html';

let currentPanel: vscode.WebviewPanel | undefined;

export function openVisionProxyPanel(
	context: vscode.ExtensionContext,
	options: { onDidChange: () => void },
): void {
	if (currentPanel) {
		currentPanel.reveal();
		return;
	}

	const panel = vscode.window.createWebviewPanel(
		'dcAiVisionProxy',
		t('vision.panel.title'),
		vscode.ViewColumn.Active,
		{
			enableScripts: true,
			retainContextWhenHidden: false,
		},
	);
	currentPanel = panel;

	panel.onDidDispose(() => {
		currentPanel = undefined;
	});

	panel.webview.onDidReceiveMessage((message: unknown) => {
		void handleMessage(panel, context, options, message);
	});

	void renderPanel(panel, context);
}

async function handleMessage(
	panel: vscode.WebviewPanel,
	context: vscode.ExtensionContext,
	options: { onDidChange: () => void },
	message: unknown,
): Promise<void> {
	if (!isWebviewMessage(message)) {
		return;
	}

	if (message.type === 'showLogs') {
		showVisionLogs();
		return;
	}

	if (message.type === 'fetchModels') {
		await vscode.commands.executeCommand('dc-ai-copilot.fetchModels');
		await postState(panel, context);
		return;
	}

	try {
		if (message.type === 'saveConfig') {
			const payload = getWebviewPayload(message.value);
			await saveVSCodeVisionModelKey(
				getRequiredString(payload.lmModelKey, t('vision.panel.field.visionModel')),
			);

			if (Array.isArray(payload.enabledVisionModels)) {
				const config = vscode.workspace.getConfiguration('dc-ai-copilot');
				await config.update(
					'visionProxy.enabledModels',
					payload.enabledVisionModels,
					vscode.ConfigurationTarget.Global,
				);
			}

			options.onDidChange();
			await postState(panel, context);
			postStatus(panel, t('vision.panel.status.vscodeLmSaved'), 'success');
			return;
		}
	} catch (error) {
		postStatus(panel, error instanceof Error ? error.message : String(error), 'error');
	}
}

async function renderPanel(
	panel: vscode.WebviewPanel,
	context: vscode.ExtensionContext,
): Promise<void> {
	panel.webview.html = getVisionProxyPanelHtml(panel.webview, await getState(context));
}

async function postState(
	panel: vscode.WebviewPanel,
	context: vscode.ExtensionContext,
): Promise<void> {
	await panel.webview.postMessage({ type: 'state', value: await getState(context) });
}

async function getState(context: vscode.ExtensionContext): Promise<VisionProxyPanelState> {
	const lmModels = await listVSCodeVisionModelOptions();
	const configuredKey = getConfiguredVisionModelKey();
	const selectedLmModelKey = configuredKey
		? pickPreferredVSCodeVisionModelKey(lmModels, configuredKey)
		: AUTO_VISION_MODEL_KEY;
	const enabledVisionModels = getVisionProxyEnabledModels();
	const apiKey = await new AuthManager(context).getApiKey();
	const cachedModels = readCachedModels(context.globalState, modelScope(getBaseUrl(), apiKey));
	const modelsList = cachedModels.length > 0 ? cachedModels : MODELS;
	const activeModels = modelsList.map((m) => ({
		id: m.id,
		name: m.name,
		hasVision: Boolean(m.capabilities?.imageInput),
	}));

	return {
		lmModels,
		selectedLmModelKey,
		enabledVisionModels,
		activeModels,
	};
}

function postStatus(
	panel: vscode.WebviewPanel,
	message: string,
	tone: 'info' | 'success' | 'error' = 'info',
): void {
	void panel.webview.postMessage({
		type: 'status',
		value: {
			message,
			error: tone === 'error',
			success: tone === 'success',
		},
	});
}

function isWebviewMessage(value: unknown): value is { type: string; value?: unknown } {
	return (
		typeof value === 'object' &&
		value !== null &&
		'type' in value &&
		typeof (value as { type: unknown }).type === 'string'
	);
}

function asRecord(value: unknown): Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

type WebviewPayload = {
	lmModelKey: string | undefined;
	enabledVisionModels?: string[];
};

function getWebviewPayload(value: unknown): WebviewPayload {
	const payload = asRecord(value);
	const lmModelKey = typeof payload.lmModelKey === 'string' ? payload.lmModelKey.trim() : '';
	const enabledVisionModels = Array.isArray(payload.enabledVisionModels)
		? payload.enabledVisionModels.filter((item): item is string => typeof item === 'string')
		: undefined;
	return {
		lmModelKey: lmModelKey || undefined,
		enabledVisionModels,
	};
}

function getRequiredString(value: string | undefined, label: string): string {
	if (!value) {
		throw new Error(t('vision.panel.error.required', label));
	}
	return value;
}
