import { workaround } from '../runtime/toolSearch';
import vscode from 'vscode';
import { AuthManager } from '../auth';
import {
	getAllowPrivateBaseUrl,
	getBaseUrl,
	getDebugMode,
	getLanguage,
	getVisionProxyEnabledModels,
	type DebugMode,
	type ExtensionLanguage,
} from '../config';
import { DEFAULT_BASE_URL, WALKTHROUGH_ID } from '../consts';
import { validateBaseUrl } from '../endpoint';
import { logger } from '../logger';
import type { BillingInfo } from '../provider/billing';
import { fetchBillingInfo } from '../provider/billing';
import { checkForUpdate, normalizeVersion, type UpdateCheckResult } from '../client/updates';
import type { DcAiChatProvider } from '../provider';
import { modelScope, readCachedModels } from '../provider/modelCache';

import { t } from '../i18n';

export class DcAiSidebarViewProvider implements vscode.WebviewViewProvider {
	public static readonly viewType = 'dc-ai-copilot.settingsView';

	private _view?: vscode.WebviewView;
	private readonly authManager: AuthManager;
	private billing: BillingInfo | undefined;
	private billingError: string | undefined;
	private billingLoading = false;
	private billingInFlight: Promise<void> | undefined;
	private billingAutoLoaded = false;
	private updateInfo: UpdateCheckResult | undefined;
	private updateError: string | undefined;
	private updateLoading = false;
	private updateInFlight: Promise<void> | undefined;
	private updateAutoChecked = false;

	constructor(
		private readonly context: vscode.ExtensionContext,
		private readonly providerSupplier: () => DcAiChatProvider | undefined,
	) {
		this.authManager = new AuthManager(context);

		// Watch configuration changes to update webview
		context.subscriptions.push(
			vscode.workspace.onDidChangeConfiguration((e) => {
				if (e.affectsConfiguration('dc-ai-copilot')) {
					void this.refreshWebviewState();
				}
			}),
			context.secrets.onDidChange(() => {
				void this.refreshWebviewState();
			}),
		);
	}

	public resolveWebviewView(
		webviewView: vscode.WebviewView,
		_context: vscode.WebviewViewResolveContext,
		_token: vscode.CancellationToken,
	): void {
		this._view = webviewView;

		webviewView.webview.options = {
			enableScripts: true,
			localResourceRoots: [this.context.extensionUri],
		};

		webviewView.webview.html = this._getHtmlForWebview(webviewView.webview);
		void this.refreshWebviewState();
		if (!this.billingAutoLoaded) {
			this.billingAutoLoaded = true;
			void this.loadBilling();
		}
		if (!this.updateAutoChecked) {
			this.updateAutoChecked = true;
			void this.checkUpdates(false);
		}

		webviewView.webview.onDidReceiveMessage(async (data) => {
			const provider = this.providerSupplier();
			switch (data.type) {
				case 'ready': {
					await this.refreshWebviewState();
					break;
				}
				case 'setApiKey': {
					if (provider) {
						await provider.configureApiKey();
					} else {
						await this.authManager.promptForApiKey();
					}
					await this.refreshWebviewState();
					break;
				}
				case 'clearApiKey': {
					if (provider) {
						await provider.clearApiKey();
					} else {
						await this.authManager.deleteApiKey();
					}
					await this.refreshWebviewState();
					break;
				}
				case 'updateBaseUrl': {
					const newUrl = data.value?.trim();
					if (newUrl) {
						try {
							const validated = validateBaseUrl(newUrl, {
								allowPrivate: getAllowPrivateBaseUrl(),
							});
							const config = vscode.workspace.getConfiguration('dc-ai-copilot');
							await config.update('baseUrl', validated, vscode.ConfigurationTarget.Global);
							vscode.window.showInformationMessage(`DC AI Base URL updated: ${validated}`);
						} catch (error) {
							const msg = error instanceof Error ? error.message : String(error);
							vscode.window.showErrorMessage(t('sidebar.invalidUrl', msg));
						}
					}
					await this.refreshWebviewState();
					break;
				}
				case 'setAllowPrivateBaseUrl': {
					const allow = Boolean(data.value);
					const config = vscode.workspace.getConfiguration('dc-ai-copilot');
					await config.update('allowPrivateBaseUrl', allow, vscode.ConfigurationTarget.Global);
					await this.refreshWebviewState();
					break;
				}
				case 'resetBaseUrl': {
					const config = vscode.workspace.getConfiguration('dc-ai-copilot');
					await config.update('baseUrl', undefined, vscode.ConfigurationTarget.Global);
					vscode.window.showInformationMessage(`Base URL reset to default: ${DEFAULT_BASE_URL}`);
					await this.refreshWebviewState();
					break;
				}
				case 'fetchModels': {
					if (provider) {
						await provider.fetchModels(true);
					} else {
						vscode.window.showWarningMessage('DC AI Provider is initializing...');
					}
					await this.refreshWebviewState();
					break;
				}
				case 'testConnection': {
					const baseUrl = getBaseUrl();
					const apiKey = await this.authManager.getApiKey();
					try {
						const { fetchEndpointModels } = await import('../client/models');
						const models = await fetchEndpointModels(baseUrl, apiKey);
						vscode.window.showInformationMessage(
							`DC AI Connection Successful! (${models.length} models available)`,
						);
						if (this._view) {
							void this._view.webview.postMessage({
								type: 'testResult',
								success: true,
								message: `Connected! ${models.length} models available`,
							});
						}
					} catch (error) {
						const errMsg = error instanceof Error ? error.message : String(error);
						vscode.window.showErrorMessage(`DC AI Connection Test Failed: ${errMsg}`);
						if (this._view) {
							void this._view.webview.postMessage({
								type: 'testResult',
								success: false,
								message: `Connection Failed: ${errMsg}`,
							});
						}
					}
					break;
				}
				case 'setDebugMode': {
					const mode = data.value as DebugMode;
					const config = vscode.workspace.getConfiguration('dc-ai-copilot');
					await config.update('debugMode', mode, vscode.ConfigurationTarget.Global);
					vscode.window.showInformationMessage(`Debug mode set to: ${mode}`);
					break;
				}
				case 'setLanguage': {
					const lang = data.value as ExtensionLanguage;
					const config = vscode.workspace.getConfiguration('dc-ai-copilot');
					await config.update('language', lang, vscode.ConfigurationTarget.Global);
					if (provider) {
						provider.refreshModelPicker();
					}
					await this.refreshWebviewState();
					vscode.window.showInformationMessage(t('sidebar.extLanguage') + `: ${lang}`);
					break;
				}
				case 'toggleVisionProxyModel': {
					const modelId = data.modelId as string;
					const enabled = getVisionProxyEnabledModels();
					let updated: string[];
					if (enabled.includes('*')) {
						// `*` enables vision proxy for every model. Toggling a specific
						// model drops the wildcard while keeping the remaining explicit
						// per-model overrides so user config isn't silently lost.
						const others = enabled.filter((m) => m !== '*');
						updated = others.includes(modelId)
							? others.filter((m) => m !== modelId)
							: [...others, modelId];
					} else if (enabled.includes(modelId)) {
						updated = enabled.filter((m) => m !== modelId);
					} else {
						updated = [...enabled, modelId];
					}
					const config = vscode.workspace.getConfiguration('dc-ai-copilot');
					await config.update(
						'visionProxy.enabledModels',
						updated,
						vscode.ConfigurationTarget.Global,
					);
					await this.refreshWebviewState();
					break;
				}
				case 'openVisionConfig': {
					if (provider) {
						await provider.setVisionModel();
					}
					break;
				}
				case 'showLogs': {
					await vscode.commands.executeCommand('dc-ai-copilot.showLogs');
					break;
				}
				case 'openDumps': {
					await vscode.commands.executeCommand('dc-ai-copilot.openRequestDumpsFolder');
					break;
				}
				case 'openWalkthrough': {
					await vscode.commands.executeCommand('workbench.action.openWalkthrough', WALKTHROUGH_ID);
					break;
				}
				case 'refreshBilling': {
					await this.loadBilling();
					break;
				}
				case 'checkUpdates': {
					await this.checkUpdates(true);
					break;
				}
				case 'openUpdateUrl': {
					const targetUrl = typeof data.url === 'string' ? data.url.trim() : '';
					if (/^https:\/\/github\.com\/dabeecao\/dc-ai-copilot\//iu.test(targetUrl)) {
						await vscode.env.openExternal(vscode.Uri.parse(targetUrl));
					}
					break;
				}
				case 'setToolSearchWorkaround': {
					if (typeof data.value !== 'boolean') break;
					try {
						await vscode.workspace
							.getConfiguration()
							.update(workaround, data.value, vscode.ConfigurationTarget.Global);
					} catch (error) {
						void vscode.window.showErrorMessage(String(error));
						await this.refreshWebviewState();
					}
					break;
				}
				case 'openSettings': {
					await vscode.commands.executeCommand('dc-ai-copilot.openSettings');
					break;
				}
			}
		});
	}

	/** Fetch quota/billing data from the gateway (best effort, never throws). */
	public async loadBilling(): Promise<void> {
		if (this.billingInFlight) {
			return this.billingInFlight;
		}
		const apiKey = await this.authManager.getApiKey();
		if (!apiKey) {
			this.billing = undefined;
			this.billingError = undefined;
			await this.refreshWebviewState();
			return;
		}
		this.billingLoading = true;
		this.billingError = undefined;
		await this.refreshWebviewState();
		const request = fetchBillingInfo(getBaseUrl(), apiKey)
			.then((info) => {
				this.billing = info;
			})
			.catch((error) => {
				this.billing = undefined;
				this.billingError = error instanceof Error ? error.message : String(error);
				logger.warn('DC AI billing refresh failed:', error);
			})
			.finally(() => {
				this.billingLoading = false;
				this.billingInFlight = undefined;
			});
		this.billingInFlight = request;
		await request;
		await this.refreshWebviewState();
	}

	/** Check GitHub Releases for a newer version of dc-ai-copilot (never throws). */
	public async checkUpdates(force: boolean): Promise<void> {
		if (this.updateInFlight) {
			await this.updateInFlight;
			if (!force) {
				return;
			}
		}

		const currentVersion = String(this.context.extension.packageJSON?.version ?? '0.0.0');
		this.updateLoading = true;
		this.updateError = undefined;
		await this.refreshWebviewState();

		const request = checkForUpdate(currentVersion, { force })
			.then((res) => {
				this.updateInfo = res;
				if (force) {
					if (res.updateAvailable) {
						const openLabel = t('update.openRelease');
						const dlLabel = t('update.downloadVsix');
						const actions = res.vsixDownloadUrl ? [openLabel, dlLabel] : [openLabel];
						void vscode.window
							.showInformationMessage(
								t('update.availableMessage', res.currentVersion, res.latestVersion),
								...actions,
							)
							.then((choice) => {
								if (choice === openLabel) {
									void vscode.env.openExternal(vscode.Uri.parse(res.releaseUrl));
								} else if (choice === dlLabel && res.vsixDownloadUrl) {
									void vscode.env.openExternal(vscode.Uri.parse(res.vsixDownloadUrl));
								}
							});
					} else {
						void vscode.window.showInformationMessage(
							t('update.upToDateMessage', res.currentVersion),
						);
					}
				}
			})
			.catch((error) => {
				const msg = error instanceof Error ? error.message : String(error);
				this.updateError = msg;
				logger.warn('DC AI update check failed:', error);
				if (force) {
					void vscode.window.showErrorMessage(t('update.checkFailedMessage', msg));
				}
			})
			.finally(() => {
				this.updateLoading = false;
				this.updateInFlight = undefined;
			});

		this.updateInFlight = request;
		await request;
		await this.refreshWebviewState();
	}

	public async refreshWebviewState(): Promise<void> {
		if (!this._view) {
			return;
		}

		try {
			const apiKey = await this.authManager.getApiKey();
			const hasKey = Boolean(apiKey && apiKey.length > 0);
			const maskedKey = apiKey ? `${apiKey.slice(0, 4)}...${apiKey.slice(-4)}` : '';
			const baseUrl = getBaseUrl();
			const allowPrivateBaseUrl = getAllowPrivateBaseUrl();
			const debugMode = getDebugMode();
			const language = getLanguage();
			const visionProxyModels = getVisionProxyEnabledModels();

			const cachedModels = readCachedModels(this.context.globalState, modelScope(baseUrl, apiKey));

			await this._view.webview.postMessage({
				type: 'state',
				state: {
					hasKey,
					maskedKey,
					baseUrl,
					allowPrivateBaseUrl,
					workaround: vscode.workspace.getConfiguration().get(workaround, false),
					isDefaultBaseUrl: baseUrl === DEFAULT_BASE_URL,
					debugMode,
					language,
					visionProxyModels,
					modelsCount: cachedModels.length,
					billing: this.billing
						? {
								accountName: this.billing.accountName,
								plan: this.billing.plan,
								quotaPeriod: this.billing.quotaPeriod,
								hardLimitUsd: this.billing.hardLimitUsd,
								softLimitUsd: this.billing.softLimitUsd,
								remainingSpendableUsd: this.billing.remainingSpendableUsd,
								dailyLimitUsd: this.billing.dailyLimitUsd,
								dailyUsedUsd: this.billing.dailyUsedUsd,
								dailyRemainingUsd: this.billing.dailyRemainingUsd,
								dailyResetsAt: this.billing.dailyResetsAt,
								dailyUsedTokens: this.billing.dailyUsedTokens,
								window: this.billing.window,
								windowCosts: this.billing.windowCosts,
								fetchedAt: this.billing.fetchedAt,
							}
						: undefined,
					billingLoading: this.billingLoading,
					billingError: this.billingError,
					extensionVersion: normalizeVersion(
						String(this.context.extension.packageJSON?.version ?? '0.0.0'),
					),
					updateInfo: this.updateInfo,
					updateLoading: this.updateLoading,
					updateError: this.updateError,
					models: cachedModels
						.filter((m) => m && typeof m === 'object')
						.map((m) => ({
							id: m.id || '',
							name: m.name || m.id || '',
							reasoning: Boolean(m.capabilities?.thinking),
							vision: Boolean(m.capabilities?.imageInput),
							priceCategory: m.priceCategory ?? 'medium',
						})),
					translations: {
						service: t('sidebar.service'),
						endpointUrl: t('sidebar.endpointUrl'),
						modelsAndSync: t('sidebar.modelsAndSync'),
						displayLanguage: t('sidebar.displayLanguage'),
						advanced: t('sidebar.advanced'),
						workaround: t('sidebar.workaround'),
						workaroundHint: t('sidebar.workaroundHint'),
						diagnostics: t('sidebar.diagnostics'),
						quickActions: t('sidebar.quickActions'),
						setKey: t('sidebar.setKey'),
						clearKey: t('sidebar.clearKey'),
						testConn: t('sidebar.testConn'),
						testing: t('sidebar.testing'),
						connected: t('sidebar.connected'),
						failed: t('sidebar.failed'),
						saveUrl: t('sidebar.saveUrl'),
						resetUrl: t('sidebar.resetUrl'),
						fetchModels: t('sidebar.fetchModels'),
						cachedModels: t('sidebar.cachedModels'),
						extLanguage: t('sidebar.extLanguage'),
						langAuto: t('sidebar.langAuto'),
						langVi: t('sidebar.langVi'),
						langEn: t('sidebar.langEn'),
						debugMode: t('sidebar.debugMode'),
						allowPrivateUrl: t('sidebar.allowPrivateUrl'),
						priceTag: t('sidebar.priceTag'),
						debugMinimal: t('sidebar.debugMinimal'),
						debugMetadata: t('sidebar.debugMetadata'),
						debugVerbose: t('sidebar.debugVerbose'),
						showLogs: t('sidebar.showLogs'),
						openDumps: t('sidebar.openDumps'),
						configureVision: t('sidebar.configureVision'),
						launchWalkthrough: t('sidebar.launchWalkthrough'),
						openSettings: t('sidebar.openSettings'),
						statusActive: t('sidebar.statusActive'),
						statusNoKey: t('sidebar.statusNoKey'),
						statusChecking: t('sidebar.statusChecking'),
						keyConfigured: t('sidebar.keyConfigured', maskedKey || 'Configured'),
						keyNotConfigured: t('sidebar.keyNotConfigured'),
						noModelsCached: t('sidebar.noModelsCached'),
						billing: t('sidebar.billing'),
						billingHint: t('sidebar.billingHint'),
						billingRefresh: t('sidebar.billingRefresh'),
						billingLoading: t('sidebar.billingLoading'),
						billingNoKey: t('sidebar.billingNoKey'),
						billingError: t('sidebar.billingError'),
						billingMissingData: t('sidebar.billingMissingData'),
						billingWindow: t('sidebar.billingWindow'),
						billingDaily: t('sidebar.billingDaily'),
						billingBalance: t('sidebar.billingBalance'),
						billingUsed: t('sidebar.billingUsed'),
						billingLimit: t('sidebar.billingLimit'),
						billingRemaining: t('sidebar.billingRemaining'),
						billingRequests: t('sidebar.billingRequests'),
						billingTokens: t('sidebar.billingTokens'),
						billingResetIn: t('sidebar.billingResetIn', '{0}'),
						billingUsageRate: t('sidebar.billingUsageRate'),
						billingPlan: t('sidebar.billingPlan'),
						billingHardLimit: t('sidebar.billingHardLimit'),
						billingSoftLimit: t('sidebar.billingSoftLimit'),
						billingRecent: t('sidebar.billingRecent'),
						billingWindowCol: t('sidebar.billingWindowCol'),
						billingCostCol: t('sidebar.billingCostCol'),
						billingCurrent: t('sidebar.billingCurrent'),
						billingUpdated: t('sidebar.billingUpdated', '{0}'),
						updates: t('sidebar.updates'),
						checkUpdates: t('sidebar.checkUpdates'),
						checkingUpdates: t('sidebar.checkingUpdates'),
						updateUpToDate: t('sidebar.updateUpToDate', '{0}'),
						updateAvailable: t('sidebar.updateAvailable', '{0}', '{1}'),
						updateFailed: t('sidebar.updateFailed', '{0}'),
						openRelease: t('sidebar.openRelease'),
						downloadVsix: t('sidebar.downloadVsix'),
					},
				},
			});
		} catch (error) {
			logger.error('Failed to refresh webview state:', error);
		}
	}

	private _getHtmlForWebview(webview: vscode.Webview): string {
		const nonce = getNonce();

		return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
	<title>DC AI Control Panel</title>
	<style>
		:root {
			--container-padding: 12px;
			--card-bg: var(--vscode-sideBar-background);
			--border-color: var(--vscode-widget-border, rgba(127, 127, 127, 0.2));
		}
		body {
			padding: var(--container-padding);
			color: var(--vscode-foreground);
			font-family: var(--vscode-font-family);
			font-size: var(--vscode-font-size);
			line-height: 1.4;
			user-select: none;
		}
		h3 {
			font-size: 11px;
			font-weight: 700;
			text-transform: uppercase;
			letter-spacing: 0.5px;
			color: var(--vscode-sideBarSectionHeader-foreground, var(--vscode-descriptionForeground));
			margin: 16px 0 6px 0;
			padding-bottom: 4px;
			border-bottom: 1px solid var(--border-color);
		}
		h3:first-of-type {
			margin-top: 0;
		}
		.section-card {
			background: var(--vscode-editor-background);
			border: 1px solid var(--border-color);
			border-radius: 6px;
			padding: 10px;
			margin-bottom: 10px;
		}
		.status-badge {
			display: inline-flex;
			align-items: center;
			gap: 6px;
			font-size: 11px;
			font-weight: 600;
			padding: 3px 8px;
			border-radius: 12px;
		}
		.status-badge.ok {
			background: rgba(40, 167, 69, 0.15);
			color: #28a745;
			border: 1px solid rgba(40, 167, 69, 0.3);
		}
		.status-badge.warn {
			background: rgba(255, 193, 7, 0.15);
			color: #e0a800;
			border: 1px solid rgba(255, 193, 7, 0.3);
		}
		.status-dot {
			width: 6px;
			height: 6px;
			border-radius: 50%;
			background: currentColor;
		}
		.btn {
			display: inline-flex;
			align-items: center;
			justify-content: center;
			gap: 6px;
			width: 100%;
			padding: 6px 12px;
			margin-top: 6px;
			background: var(--vscode-button-background);
			color: var(--vscode-button-foreground);
			border: none;
			border-radius: 4px;
			font-size: 12px;
			font-weight: 500;
			cursor: pointer;
			transition: background 0.15s ease;
		}
		.btn:hover {
			background: var(--vscode-button-hoverBackground);
		}
		.btn.secondary {
			background: var(--vscode-button-secondaryBackground);
			color: var(--vscode-button-secondaryForeground);
		}
		.btn.secondary:hover {
			background: var(--vscode-button-secondaryHoverBackground);
		}
		.btn-group {
			display: flex;
			gap: 6px;
		}
		.btn-group .btn {
			flex: 1;
		}
		/* Keep button icons at their declared size when the button is narrow. */
		.btn > svg {
			flex-shrink: 0;
		}
		.btn > span {
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}
		input[type="text"], select {
			width: 100%;
			padding: 5px 8px;
			background: var(--vscode-input-background);
			color: var(--vscode-input-foreground);
			border: 1px solid var(--vscode-input-border, var(--border-color));
			border-radius: 4px;
			font-size: 12px;
			box-sizing: border-box;
			margin-top: 4px;
		}
		input[type="text"]:focus, select:focus {
			outline: 1px solid var(--vscode-focusBorder);
		}
		.model-list {
			max-height: 220px;
			overflow-y: auto;
			display: flex;
			flex-direction: column;
			gap: 6px;
			margin-top: 8px;
		}
		.model-item {
			display: flex;
			flex-direction: column;
			gap: 4px;
			padding: 8px 10px;
			background: var(--vscode-sideBar-background);
			border: 1px solid var(--border-color);
			border-radius: 6px;
			font-size: 11px;
			transition: border-color 0.15s ease;
		}
		.model-item:hover {
			border-color: var(--vscode-focusBorder);
		}
		.model-item-header {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: 6px;
		}
		.model-item-name {
			font-weight: 600;
			color: var(--vscode-foreground);
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
		}
		.model-item-id {
			font-size: 10px;
			font-family: var(--vscode-editor-font-family, monospace);
			color: var(--vscode-descriptionForeground);
		}
		.model-tags {
			display: flex;
			flex-wrap: wrap;
			gap: 4px;
			margin-top: 2px;
		}
		.tag {
			font-size: 9px;
			padding: 2px 6px;
			border-radius: 4px;
			background: var(--vscode-badge-background);
			color: var(--vscode-badge-foreground);
			font-weight: 500;
		}
		.tag.vision-proxy-active {
			background: rgba(40, 167, 69, 0.2);
			color: #28a745;
			border: 1px solid rgba(40, 167, 69, 0.3);
		}
		.tag.tag-recommend-proxy {
			background: rgba(255, 193, 7, 0.15);
			color: #ffc107;
			border: 1px solid rgba(255, 193, 7, 0.35);
			cursor: pointer;
		}
		.tag.tag-recommend-proxy:hover {
			background: rgba(255, 193, 7, 0.3);
		}
		/* Price badge — deliberately different from capability tags so the
		   effort-like words low/medium/high are never mistaken for thinking. */
		.tag.tag-price {
			background: transparent;
			color: var(--vscode-descriptionForeground);
			border: 1px solid var(--border-color);
			font-family: var(--vscode-editor-font-family, monospace);
			font-variant: small-caps;
		}
		.row-flex {
			display: flex;
			align-items: center;
			justify-content: space-between;
			margin-bottom: 4px;
		}
		.text-muted {
			color: var(--vscode-descriptionForeground);
			font-size: 11px;
		}
		.billing-grid {
			display: grid;
			grid-template-columns: 1fr 1fr;
			gap: 6px;
			margin-top: 8px;
		}
		.billing-metric {
			background: var(--vscode-sideBar-background);
			border: 1px solid var(--border-color);
			border-radius: 4px;
			padding: 6px 8px;
			min-width: 0;
		}
		.billing-metric.wide {
			grid-column: 1 / -1;
		}
		.billing-metric-label {
			display: block;
			font-size: 9px;
			text-transform: uppercase;
			letter-spacing: 0.4px;
			color: var(--vscode-descriptionForeground);
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
		}
		.billing-metric-value {
			display: block;
			font-size: 13px;
			font-weight: 600;
			margin-top: 2px;
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
		}
		.billing-bar {
			height: 4px;
			border-radius: 2px;
			background: var(--vscode-widget-border, rgba(127, 127, 127, 0.2));
			margin-top: 5px;
			overflow: hidden;
		}
		.billing-bar > span {
			display: block;
			height: 100%;
			background: var(--vscode-button-background);
			border-radius: 2px;
		}
		.billing-cost-table {
			width: 100%;
			border-collapse: collapse;
			font-size: 10px;
			margin-top: 6px;
		}
		.billing-cost-table th, .billing-cost-table td {
			text-align: right;
			padding: 3px 4px;
			border-bottom: 1px solid var(--border-color);
		}
		.billing-cost-table th:first-child, .billing-cost-table td:first-child {
			text-align: left;
		}
		.billing-cost-table th {
			color: var(--vscode-descriptionForeground);
			font-weight: 600;
		}
		.billing-current {
			font-size: 8px;
			color: var(--vscode-button-background);
			margin-left: 4px;
		}
	</style>
</head>
<body>
	<div class="section-card">
		<div class="row-flex">
			<span id="hdrService" style="font-weight: 600;">DC AI Service</span>
			<span id="statusBadge" class="status-badge warn">
				<span class="status-dot"></span>
				<span id="statusText">Checking...</span>
			</span>
		</div>
		<div id="keyInfo" class="text-muted" style="margin-top: 4px;">Key: Checking...</div>
		<div class="btn-group" style="margin-top: 8px;">
			<button id="btnSetKey" class="btn">
				<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M10.6 1.4a4 4 0 0 0-3.8 5.3L1.4 12.1v2.5h2.5v-1.6h1.6v-1.6h1.6l2.1-2.1a4 4 0 1 0 1.4-7.9zm0 1.9a2.1 2.1 0 1 1 0 4.2 2.1 2.1 0 0 1 0-4.2z"/></svg>
				<span id="lblSetKey">Set Key</span>
			</button>
			<button id="btnClearKey" class="btn secondary">
				<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M3.5 2.4 8 6.9l4.5-4.5 1.1 1.1L9.1 8l4.5 4.5-1.1 1.1L8 9.1l-4.5 4.5-1.1-1.1L6.9 8 2.4 3.5z"/></svg>
				<span id="lblClearKey">Clear</span>
			</button>
		</div>
		<button id="btnTestConn" class="btn secondary" style="margin-top: 6px;">
			<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M11.5 1h-6L2 9h5l-2 6 9-8H9l2.5-6z"/></svg>
			<span id="lblTestConn">Test Connection</span>
		</button>
	</div>

	<h3 id="hdrEndpointUrl">Endpoint URL</h3>
	<div class="section-card">
		<input type="text" id="baseUrlInput" placeholder="https://dc-ai.dabeecao.org/v1" />
		<div class="btn-group" style="margin-top: 6px;">
			<button id="btnSaveUrl" class="btn">
				<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8.9 1.6H4.5A1.6 1.6 0 0 0 2.9 3.2v9.6a1.6 1.6 0 0 0 1.6 1.6h6.6a1.6 1.6 0 0 0 1.6-1.6V5.2L8.9 1.6zm-.4 1.9 2.2 2.2H8.5V3.5zM4.6 12.9V3.2h1.9v3.5h4.4v6.2H4.6z"/><path d="M6.2 9.1h3.9v1.4H6.2z"/></svg>
				<span id="lblSaveUrl">Save URL</span>
			</button>
			<button id="btnResetUrl" class="btn secondary">
				<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M8 2.2a5.8 5.8 0 1 0 5.5 7.6h-1.9A3.9 3.9 0 1 1 8 4.1c1 0 1.9.4 2.6 1l-1.5 1.5h4.3V2.3l-1.5 1.5A5.8 5.8 0 0 0 8 2.2z"/></svg>
				<span id="lblResetUrl">Reset</span>
			</button>
		</div>
		<label style="display:flex;align-items:center;gap:6px;margin-top:8px;cursor:pointer;font-size:11px;">
			<input type="checkbox" id="chkAllowPrivateUrl" style="width:auto;margin:0;" />
			<span id="lblAllowPrivateUrl" class="text-muted">Allow private / loopback gateway address</span>
		</label>
	</div>

	<h3 id="hdrModelsAndSync">Models & Sync</h3>
	<div class="section-card">
		<div class="row-flex" style="margin-bottom: 8px;">
			<span id="lblCachedModels" class="text-muted">Cached Models</span>
			<span id="modelsCount" style="font-weight: 600; font-size: 12px;">0</span>
		</div>
		<button id="btnFetchModels" class="btn">
			<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M4.681 3H2V2h3.5l.5.5V6H5V3.58a6 6 0 1 0 5.867-1.554l.329-.945A7 7 0 1 1 4.681 3z"/></svg>
			<span id="lblFetchModels">Fetch / Refresh Models</span>
		</button>
		<div class="model-list" id="modelList"></div>
	</div>

	<h3 id="hdrBilling">Quota & Billing</h3>
	<div class="section-card">
		<div class="text-muted" id="billingHint">Quota, balance and cost from the DC AI Gateway</div>
		<div class="btn-group" style="margin-top: 6px;">
			<button id="btnBillingRefresh" class="btn secondary">
				<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M8 2.2a5.8 5.8 0 1 0 5.5 7.6h-1.9A3.9 3.9 0 1 1 8 4.1c1 0 1.9.4 2.6 1l-1.5 1.5h4.3V2.3l-1.5 1.5A5.8 5.8 0 0 0 8 2.2z"/></svg>
				<span id="lblBillingRefresh">Refresh</span>
			</button>
		</div>
		<div id="billingBody" style="margin-top: 8px;"></div>
	</div>

	<h3 id="hdrDisplayLanguage">Display Language</h3>
	<div class="section-card">
		<label id="lblExtLanguage" class="text-muted">Extension Language</label>
		<select id="languageSelect">
			<option value="auto" id="optLangAuto">Auto (Follow VS Code)</option>
			<option value="vi" id="optLangVi">Tiếng Việt (Vietnamese)</option>
			<option value="en" id="optLangEn">English</option>
		</select>
	</div>

	<h3 id="hdrAdvanced">Advanced</h3>
	<div class="section-card">
		<label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
			<input type="checkbox" id="chkWorkaround" style="width:auto;margin:0;" aria-describedby="workaroundHint" />
			<span id="lblWorkaround">Copilot CLI tool_search workaround</span>
		</label>
		<div id="workaroundHint" class="text-muted" style="margin-top:6px;"></div>
	</div>

	<h3 id="hdrDiagnostics">Diagnostics</h3>
	<div class="section-card">
		<label id="lblDebugMode" class="text-muted">Debug Mode</label>
		<select id="debugModeSelect">
			<option value="minimal" id="optDebugMinimal">Minimal (Token usage only)</option>
			<option value="metadata" id="optDebugMetadata">Metadata (Privacy-safe log)</option>
			<option value="verbose" id="optDebugVerbose">Verbose (Write dumps to disk)</option>
		</select>
		<div class="btn-group" style="margin-top: 8px;">
			<button id="btnShowLogs" class="btn secondary">
				<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M2.5 2.2h11a1 1 0 0 1 1 1v9.6a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V3.2a1 1 0 0 1 1-1zm.9 1.9v7.8h9.2V4.1H3.4z"/><path d="M4.6 5.6h6.8v1.2H4.6zM4.6 7.9h6.8v1.2H4.6zM4.6 10.2h4.2v1.2H4.6z"/></svg>
				<span id="lblShowLogs">Show Logs</span>
			</button>
			<button id="btnOpenDumps" class="btn secondary">
				<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M1.6 3.4A1.2 1.2 0 0 1 2.8 2.2h3.1l1.3 1.6h5.4a1.2 1.2 0 0 1 1.2 1.2v7.4a1.2 1.2 0 0 1-1.2 1.2H2.8a1.2 1.2 0 0 1-1.2-1.2V3.4zm1.9.7v7.5h9.4V5.3H6.7L5.4 3.7H3.5z"/></svg>
				<span id="lblOpenDumps">Open Dumps</span>
			</button>
		</div>
	</div>

	<h3 id="hdrQuickActions">Quick Actions</h3>
	<div style="display: flex; flex-direction: column; gap: 4px;">
		<button id="btnVisionConfig" class="btn secondary">
			<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M8 3.4c3 0 5.6 1.8 6.8 4.6-1.2 2.8-3.8 4.6-6.8 4.6S2.4 10.8 1.2 8C2.4 5.2 5 3.4 8 3.4zm0 1.8C5.8 5.2 3.9 6.4 2.9 8c1 1.6 2.9 2.8 5.1 2.8s4.1-1.2 5.1-2.8C12.1 6.4 10.2 5.2 8 5.2z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M8 5.9A2.1 2.1 0 1 1 8 10.1 2.1 2.1 0 0 1 8 5.9z"/></svg>
			<span id="lblVisionConfig">Configure Vision Proxy</span>
		</button>
		<button id="btnWalkthrough" class="btn secondary">
			<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M2.6 2.4h10.8a.9.9 0 0 1 .9.9v9.4a.9.9 0 0 1-.9.9H2.6a.9.9 0 0 1-.9-.9V3.3a.9.9 0 0 1 .9-.9zm.9 1.8v8.8h9V4.2h-9z"/><path d="M4.4 5.4h4.2v1.2H4.4zM4.4 7.7h6.2v1.2H4.4zM4.4 10h5.1v1.2H4.4z"/></svg>
			<span id="lblWalkthrough">Launch Getting Started</span>
		</button>
		<button id="btnOpenSettings" class="btn secondary">
			<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M8 5.5A2.5 2.5 0 1 1 8 10.5 2.5 2.5 0 0 1 8 5.5zm0 1.8a.7.7 0 1 0 0 1.4.7.7 0 0 0 0-1.4z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M6.9 1.6h2.2l.3 1.6.9.5 1.5-.7 1.5 1.5-.7 1.5.5.9 1.6.3v2.2l-1.6.3-.5.9.7 1.5-1.5 1.5-1.5-.7-.9.5-.3 1.6H6.9l-.3-1.6-.9-.5-1.5.7-1.5-1.5.7-1.5-.5-.9-1.6-.3V7.2l1.6-.3.5-.9-.7-1.5 1.5-1.5 1.5.7.9-.5.3-1.6zM8 4.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z"/></svg>
			<span id="lblOpenSettings">Open Extension Settings</span>
		</button>
	</div>

	<h3 id="hdrUpdates">Updates</h3>
	<div class="section-card">
		<div class="row-flex">
			<span id="updateStatus" class="text-muted">—</span>
			<span id="updateVersionBadge" class="tag">v—</span>
		</div>
		<div class="btn-group" style="margin-top: 6px;">
			<button id="btnCheckUpdates" class="btn secondary">
				<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M8 2.2a5.8 5.8 0 1 0 5.5 7.6h-1.9A3.9 3.9 0 1 1 8 4.1c1 0 1.9.4 2.6 1l-1.5 1.5h4.3V2.3l-1.5 1.5A5.8 5.8 0 0 0 8 2.2z"/></svg>
				<span id="lblCheckUpdates">Check for Updates</span>
			</button>
		</div>
		<div id="updateActions" class="btn-group" style="margin-top: 6px; display: none;">
			<button id="btnOpenRelease" class="btn">
				<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M9.5 2h4.5v4.5h-1.5V4.56L7.53 9.53 6.47 8.47 11.44 3.5H9.5V2z"/><path d="M3.5 3.5H7V5H4v7h7V9h1.5v3.5a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z"/></svg>
				<span id="lblOpenRelease">Open Release</span>
			</button>
			<button id="btnDownloadVsix" class="btn secondary" style="display: none;">
				<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M7.25 2h1.5v6.44l2.22-2.22 1.06 1.06L8 11.31 3.97 7.28l1.06-1.06 2.22 2.22V2z"/><path d="M2.5 11.5H4v1.5h8v-1.5h1.5V13a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 13v-1.5z"/></svg>
				<span id="lblDownloadVsix">Download VSIX</span>
			</button>
		</div>
	</div>

	<script nonce="${nonce}">
		const vscode = acquireVsCodeApi();
		let currentReleaseUrl = '';
		let currentVsixUrl = '';

		vscode.postMessage({ type: 'ready' });

		window.addEventListener('message', event => {
			const message = event.data;
			if (message.type === 'state') {
				updateState(message.state);
			} else if (message.type === 'testResult') {
				const lbl = document.getElementById('lblTestConn');
				lbl.textContent = message.success ? 'Connected' : 'Failed';
				setTimeout(() => {
					lbl.textContent = 'Test Connection';
				}, 3000);
			}
		});

		function updateState(state) {
			const badge = document.getElementById('statusBadge');
			const statusText = document.getElementById('statusText');
			const keyInfo = document.getElementById('keyInfo');

			if (state.translations) {
				const tr = state.translations;
				document.getElementById('hdrService').textContent = tr.service;
				document.getElementById('hdrEndpointUrl').textContent = tr.endpointUrl;
				document.getElementById('hdrModelsAndSync').textContent = tr.modelsAndSync;
				document.getElementById('hdrDisplayLanguage').textContent = tr.displayLanguage;
				document.getElementById('hdrDiagnostics').textContent = tr.diagnostics;
				document.getElementById('hdrQuickActions').textContent = tr.quickActions;
				document.getElementById('hdrBilling').textContent = tr.billing;
				document.getElementById('billingHint').textContent = tr.billingHint;
				document.getElementById('lblBillingRefresh').textContent = tr.billingRefresh;

				document.getElementById('lblCachedModels').textContent = tr.cachedModels;
				document.getElementById('lblExtLanguage').textContent = tr.extLanguage;
				document.getElementById('hdrAdvanced').textContent = tr.advanced;
				document.getElementById('lblWorkaround').textContent = tr.workaround;
				document.getElementById('workaroundHint').textContent = tr.workaroundHint;
				document.getElementById('lblDebugMode').textContent = tr.debugMode;

				document.getElementById('optLangAuto').textContent = tr.langAuto;
				document.getElementById('optLangVi').textContent = tr.langVi;
				document.getElementById('optLangEn').textContent = tr.langEn;

				document.getElementById('optDebugMinimal').textContent = tr.debugMinimal;
				document.getElementById('optDebugMetadata').textContent = tr.debugMetadata;
				document.getElementById('optDebugVerbose').textContent = tr.debugVerbose;

				document.getElementById('lblSetKey').textContent = tr.setKey;
				document.getElementById('lblClearKey').textContent = tr.clearKey;
				document.getElementById('lblSaveUrl').textContent = tr.saveUrl;
				document.getElementById('lblResetUrl').textContent = tr.resetUrl;
				document.getElementById('lblAllowPrivateUrl').textContent = tr.allowPrivateUrl;
				document.getElementById('lblShowLogs').textContent = tr.showLogs;
				document.getElementById('lblOpenDumps').textContent = tr.openDumps;
				document.getElementById('lblVisionConfig').textContent = tr.configureVision;
				document.getElementById('lblWalkthrough').textContent = tr.launchWalkthrough;
				document.getElementById('lblOpenSettings').textContent = tr.openSettings;

				document.getElementById('lblFetchModels').textContent = tr.fetchModels;
				document.getElementById('lblTestConn').textContent = tr.testConn;
				document.getElementById('hdrUpdates').textContent = tr.updates;
				document.getElementById('lblOpenRelease').textContent = tr.openRelease;
				document.getElementById('lblDownloadVsix').textContent = tr.downloadVsix;
			}

			if (state.hasKey) {
				badge.className = 'status-badge ok';
				statusText.textContent = state.translations ? state.translations.statusActive : 'Active';
				keyInfo.textContent = state.translations ? state.translations.keyConfigured : ('Key: ' + (state.maskedKey || 'Configured'));
			} else {
				badge.className = 'status-badge warn';
				statusText.textContent = state.translations ? state.translations.statusNoKey : 'No API Key';
				keyInfo.textContent = state.translations ? state.translations.keyNotConfigured : 'Key: Not configured';
			}

			const baseUrlInput = document.getElementById('baseUrlInput');
			if (document.activeElement !== baseUrlInput) {
				baseUrlInput.value = state.baseUrl;
			}

			document.getElementById('chkWorkaround').checked = Boolean(state.workaround);
			document.getElementById('chkAllowPrivateUrl').checked = Boolean(state.allowPrivateBaseUrl);
			document.getElementById('modelsCount').textContent = state.modelsCount;
			document.getElementById('debugModeSelect').value = state.debugMode;
			document.getElementById('languageSelect').value = state.language || 'auto';

			const modelList = document.getElementById('modelList');
			modelList.innerHTML = '';
			if (state.models && state.models.length > 0) {
				state.models.forEach(m => {
					const isProxyEnabled = (state.visionProxyModels || []).includes('*') || (state.visionProxyModels || []).includes(m.id);
					const div = document.createElement('div');
					div.className = 'model-item';
					div.innerHTML = 
						'<div class="model-item-header">' +
							'<span class="model-item-name">' + escapeHtml(m.name) + '</span>' +
							'<span class="model-item-id">' + escapeHtml(m.id) + '</span>' +
						'</div>' +
						'<div class="model-tags">' +
							(m.reasoning ? '<span class="tag">Thinking</span>' : '') +
							(m.vision ? '<span class="tag">Native Vision</span>' : (!isProxyEnabled ? '<span class="tag tag-recommend-proxy" data-model-id="' + escapeHtml(m.id) + '" title="Model lacks native vision. Click to enable Vision Proxy">💡 Enable Vision Proxy</span>' : '')) +
							(isProxyEnabled ? '<span class="tag vision-proxy-active">Vision Proxy</span>' : '') +
							'<span class="tag tag-price" title="' + escapeHtml((state.translations || {}).priceTag || 'Cost') + ': ' + escapeHtml(m.priceCategory) + '">' + escapeHtml((state.translations || {}).priceTag || 'Cost') + ': ' + escapeHtml(m.priceCategory) + '</span>' +
						'</div>';
					modelList.appendChild(div);
				});
			} else {
				modelList.innerHTML = '<div class="text-muted" style="text-align: center; padding: 8px;">No models cached. Click Fetch Models.</div>';
			}

			renderBilling(state);
			renderUpdates(state);
		}

		function renderUpdates(state) {
			const tr = state.translations || {};
			const badge = document.getElementById('updateVersionBadge');
			const status = document.getElementById('updateStatus');
			const btn = document.getElementById('btnCheckUpdates');
			const lbl = document.getElementById('lblCheckUpdates');
			const actions = document.getElementById('updateActions');
			const btnVsix = document.getElementById('btnDownloadVsix');

			badge.textContent = state.extensionVersion || 'v—';
			btn.disabled = Boolean(state.updateLoading);
			lbl.textContent = state.updateLoading ? (tr.checkingUpdates || 'Checking...') : (tr.checkUpdates || 'Check for Updates');

			currentReleaseUrl = state.updateInfo?.releaseUrl || '';
			currentVsixUrl = state.updateInfo?.vsixDownloadUrl || '';

			if (state.updateLoading) {
				status.textContent = tr.checkingUpdates || 'Checking...';
				actions.style.display = 'none';
				return;
			}
			if (state.updateError) {
				status.textContent = (tr.updateFailed || 'Check failed: {0}').replace('{0}', state.updateError);
				actions.style.display = 'none';
				return;
			}
			const u = state.updateInfo;
			if (!u) {
				status.textContent = state.extensionVersion || '—';
				actions.style.display = 'none';
				return;
			}
			if (u.updateAvailable) {
				status.textContent = (tr.updateAvailable || 'Update available: {0} → {1}')
					.replace('{0}', u.currentVersion)
					.replace('{1}', u.latestVersion);
				actions.style.display = 'flex';
				btnVsix.style.display = currentVsixUrl ? '' : 'none';
			} else {
				status.textContent = (tr.updateUpToDate || 'Up to date ({0}).').replace('{0}', u.latestVersion || u.currentVersion);
				actions.style.display = 'none';
			}
		}

		function formatUsd(value) {
			return typeof value === 'number' && isFinite(value) ? '$' + value.toFixed(4).replace(/0+$/, '').replace(/[.]$/, '') : '—';
		}
		function formatCount(value) {
			return typeof value === 'number' && isFinite(value) ? (value >= 1000 ? (value / 1000).toFixed(1) + 'K' : String(value)) : '—';
		}
		function metric(label, value, wide) {
			return '<div class="billing-metric' + (wide ? ' wide' : '') + '">' +
				'<span class="billing-metric-label">' + escapeHtml(label) + '</span>' +
				'<span class="billing-metric-value">' + escapeHtml(value) + '</span></div>';
		}
		function bar(percent) {
			if (typeof percent !== 'number' || !isFinite(percent)) return '';
			const pct = Math.max(0, Math.min(100, percent));
			return '<div class="billing-bar"><span style="width:' + pct + '%"></span></div>';
		}
		function countdown(seconds) {
			if (typeof seconds !== 'number' || !isFinite(seconds) || seconds < 0) return '—';
			const h = Math.floor(seconds / 3600);
			const m = Math.floor((seconds % 3600) / 60);
			return (h > 0 ? h + 'h ' : '') + m + 'm';
		}
		function formatTime(iso) {
			if (!iso) return '—';
			const d = new Date(iso);
			return isNaN(d.getTime()) ? '—' : d.toLocaleString();
		}

		function renderBilling(state) {
			const body = document.getElementById('billingBody');
			const tr = state.translations || {};
			if (state.billingLoading) {
				body.innerHTML = '<div class="text-muted">' + escapeHtml(tr.billingLoading || 'Loading...') + '</div>';
				return;
			}
			if (!state.hasKey) {
				body.innerHTML = '<div class="text-muted">' + escapeHtml(tr.billingNoKey || 'Set an API key to view billing.') + '</div>';
				return;
			}
			if (!state.billing) {
				body.innerHTML = '<div class="text-muted">' + escapeHtml(tr.billingError || tr.billingMissingData || 'Not reported by the gateway') + '</div>';
				return;
			}
			const b = state.billing;
			const w = b.window || {};
			const percent = (typeof w.usedUsd === 'number' && typeof w.limitUsd === 'number' && w.limitUsd > 0)
				? (w.usedUsd / w.limitUsd) * 100 : undefined;
			const dailyPercent = (typeof b.dailyUsedUsd === 'number' && typeof b.dailyLimitUsd === 'number' && b.dailyLimitUsd > 0)
				? (b.dailyUsedUsd / b.dailyLimitUsd) * 100 : undefined;
			let html = '';
			html += '<div class="billing-grid">';
			html += metric(tr.billingUsed || 'Used', formatUsd(w.usedUsd), false);
			html += metric(tr.billingLimit || 'Limit', formatUsd(w.limitUsd), false);
			html += metric(tr.billingRemaining || 'Remaining', formatUsd(w.remainingUsd), false);
			html += metric(tr.billingRequests || 'Requests', formatCount(w.totalRequests), false);
			html += metric(tr.billingTokens || 'Tokens', formatCount(w.tokens), false);
			html += metric((tr.billingResetIn || 'Resets in {0}').replace('{0}', countdown(w.resetInSeconds)), formatTime(w.resetsAt), false);
			if (typeof percent === 'number') html += '<div class="billing-metric wide">' + bar(percent) + '</div>';
			html += '</div>';
			html += '<div class="billing-grid" style="margin-top:8px;">';
			html += metric(tr.billingBalance || 'Spendable balance', formatUsd(b.remainingSpendableUsd), true);
			html += metric(tr.billingDaily || 'Daily quota', formatUsd(b.dailyUsedUsd) + ' / ' + formatUsd(b.dailyLimitUsd), false);
			html += metric(tr.billingUsageRate || 'Usage rate', typeof dailyPercent === 'number' ? dailyPercent.toFixed(0) + '%' : '—', false);
			if (b.plan) html += metric(tr.billingPlan || 'Plan', b.plan, false);
			if (typeof b.softLimitUsd === 'number') html += metric(tr.billingSoftLimit || 'Soft limit', formatUsd(b.softLimitUsd), false);
			html += '</div>';
			if (Array.isArray(b.windowCosts) && b.windowCosts.length > 0) {
				html += '<div class="text-muted" style="margin-top:10px;">' + escapeHtml(tr.billingRecent || 'Recent window activity') + '</div>';
				html += '<table class="billing-cost-table"><thead><tr><th>' + escapeHtml(tr.billingWindowCol || 'Window') + '</th><th>' + escapeHtml(tr.billingRequests || 'Requests') + '</th><th>' + escapeHtml(tr.billingTokens || 'Tokens') + '</th><th>' + escapeHtml(tr.billingCostCol || 'Cost (USD)') + '</th></tr></thead><tbody>';
				b.windowCosts.slice(-8).forEach((c, idx, arr) => {
					const isCurrent = idx === arr.length - 1;
					html += '<tr><td>' + escapeHtml(c.id || '#' + (idx + 1)) + (isCurrent ? '<span class="billing-current">' + escapeHtml(tr.billingCurrent || 'Current') + '</span>' : '') + '</td>' +
						'<td>' + formatCount(c.requests) + '</td><td>' + formatCount(c.tokens) + '</td><td>' + formatUsd(c.costUsd) + '</td></tr>';
				});
				html += '</tbody></table>';
			}
			body.innerHTML = html;
		}

		document.getElementById('modelList').addEventListener('click', (e) => {
			const target = e.target.closest('.tag-recommend-proxy');
			if (target && target.dataset.modelId) {
				vscode.postMessage({ type: 'toggleVisionProxyModel', modelId: target.dataset.modelId });
			}
		});

		function escapeHtml(str) {
			return str.replace(/[&<>'"]/g, 
				tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
			);
		}

		document.getElementById('btnSetKey').addEventListener('click', () => {
			vscode.postMessage({ type: 'setApiKey' });
		});
		document.getElementById('btnClearKey').addEventListener('click', () => {
			vscode.postMessage({ type: 'clearApiKey' });
		});
		document.getElementById('btnTestConn').addEventListener('click', () => {
			const lbl = document.getElementById('lblTestConn');
			if (lbl) {
				lbl.textContent = 'Testing...';
			}
			vscode.postMessage({ type: 'testConnection' });
		});
		document.getElementById('btnSaveUrl').addEventListener('click', () => {
			const val = document.getElementById('baseUrlInput').value;
			vscode.postMessage({ type: 'updateBaseUrl', value: val });
		});
		document.getElementById('btnResetUrl').addEventListener('click', () => {
			vscode.postMessage({ type: 'resetBaseUrl' });
		});
		document.getElementById('chkAllowPrivateUrl').addEventListener('change', (e) => {
			vscode.postMessage({ type: 'setAllowPrivateBaseUrl', value: e.target.checked });
		});
		document.getElementById('btnFetchModels').addEventListener('click', () => {
			const lbl = document.getElementById('lblFetchModels');
			if (lbl) {
				lbl.textContent = 'Fetching...';
			}
			vscode.postMessage({ type: 'fetchModels' });
		});
		document.getElementById('debugModeSelect').addEventListener('change', (e) => {
			vscode.postMessage({ type: 'setDebugMode', value: e.target.value });
		});
		document.getElementById('languageSelect').addEventListener('change', (e) => {
			vscode.postMessage({ type: 'setLanguage', value: e.target.value });
		});
		document.getElementById('btnShowLogs').addEventListener('click', () => {
			vscode.postMessage({ type: 'showLogs' });
		});
		document.getElementById('btnOpenDumps').addEventListener('click', () => {
			vscode.postMessage({ type: 'openDumps' });
		});
		document.getElementById('btnBillingRefresh').addEventListener('click', () => {
			vscode.postMessage({ type: 'refreshBilling' });
		});
		document.getElementById('btnVisionConfig').addEventListener('click', () => {
			vscode.postMessage({ type: 'openVisionConfig' });
		});
		document.getElementById('btnWalkthrough').addEventListener('click', () => {
			vscode.postMessage({ type: 'openWalkthrough' });
		});
		document.getElementById('chkWorkaround').addEventListener('change', (e) => {
			vscode.postMessage({ type: 'setToolSearchWorkaround', value: e.target.checked });
		});
		document.getElementById('btnOpenSettings').addEventListener('click', () => {
			vscode.postMessage({ type: 'openSettings' });
		});
		document.getElementById('btnCheckUpdates').addEventListener('click', () => {
			vscode.postMessage({ type: 'checkUpdates' });
		});
		document.getElementById('btnOpenRelease').addEventListener('click', () => {
			if (currentReleaseUrl) {
				vscode.postMessage({ type: 'openUpdateUrl', url: currentReleaseUrl });
			}
		});
		document.getElementById('btnDownloadVsix').addEventListener('click', () => {
			if (currentVsixUrl) {
				vscode.postMessage({ type: 'openUpdateUrl', url: currentVsixUrl });
			}
		});
	</script>
</body>
</html>`;
	}
}

function getNonce(): string {
	let text = '';
	const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
	for (let i = 0; i < 32; i++) {
		text += possible.charAt(Math.floor(Math.random() * possible.length));
	}
	return text;
}
