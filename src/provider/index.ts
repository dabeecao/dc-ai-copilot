import vscode from 'vscode';
import { AuthManager } from '../auth';
import { fetchEndpointModels, initModelsDevStorage } from '../client';
import { getBaseUrl } from '../config';
import { MODELS } from '../consts';
import { t } from '../i18n';
import { logger } from '../logger';
import type { ModelDefinition } from '../types';
import { createCacheDiagnosticsRecorder, dumpProviderInput } from './debug';
import { toChatInfo } from './models';
import { BalanceCurrencyResolver } from './pricing/currency';
import { prepareChatRequest } from './request';
import { resolveConversationSegment } from './segment';
import { streamChatCompletion } from './stream';
import { estimateTokenCount } from './tokens';
import { createVisionService } from './vision';

/**
 * DC AI Chat Provider — implements vscode.LanguageModelChatProvider so
 * DC AI models appear directly in the Copilot Chat model picker.
 */
export class DcAiChatProvider implements vscode.LanguageModelChatProvider {
	private readonly context: vscode.ExtensionContext;
	private readonly authManager: AuthManager;
	private readonly globalStorageUri: vscode.Uri;
	private readonly onDidChangeLanguageModelChatInformationEmitter = new vscode.EventEmitter<void>();
	private isActive = true;
	private dynamicModels: ModelDefinition[] = [];
	private isFetchingModels = false;

	readonly onDidChangeLanguageModelChatInformation =
		this.onDidChangeLanguageModelChatInformationEmitter.event;

	private readonly cacheDiagnostics = createCacheDiagnosticsRecorder();

	/** Vision proxy: internal bridge + VS Code LM fallback. */
	private readonly vision: ReturnType<typeof createVisionService>;
	private readonly balanceCurrencyResolver: BalanceCurrencyResolver;

	/**
	 * Adaptive chars-per-token ratio, calibrated from actual usage data.
	 * Updated via exponential moving average each time the API reports real token counts.
	 */
	private charsPerToken = 4.0;

	constructor(context: vscode.ExtensionContext) {
		this.context = context;
		this.authManager = new AuthManager(context);
		this.globalStorageUri = context.globalStorageUri;
		this.vision = createVisionService(context);
		this.balanceCurrencyResolver = new BalanceCurrencyResolver(context, this.authManager, () =>
			this.onDidChangeLanguageModelChatInformationEmitter.fire(),
		);

		initModelsDevStorage(context.globalState);

		const cached = context.globalState.get<ModelDefinition[]>('dc-ai-copilot.cachedModels');
		if (Array.isArray(cached) && cached.length > 0) {
			this.dynamicModels = cached;
		}

		context.subscriptions.push(
			this.onDidChangeLanguageModelChatInformationEmitter,
			// Settings-based fallback API key + base URL changes.
			vscode.workspace.onDidChangeConfiguration((e) => {
				if (
					e.affectsConfiguration('dc-ai-copilot.apiKey') ||
					e.affectsConfiguration('dc-ai-copilot.baseUrl')
				) {
					this.invalidateCurrencyAndRefreshModels();
					void this.fetchModels(false);
				} else if (e.affectsConfiguration('dc-ai-copilot.visionProxy.enabledModels')) {
					this.refreshModelPicker();
				}
			}),
			// Multi-window: SecretStorage changes don't fire onDidChangeConfiguration.
			context.secrets.onDidChange((e) => {
				if (e.key === 'dc-ai-copilot.apiKey') {
					this.invalidateCurrencyAndRefreshModels();
					void this.fetchModels(false);
				}
			}),
		);

		// Initial background fetch of models
		void this.fetchModels(false);
	}

	// ---- Public commands ----

	async configureApiKey(): Promise<void> {
		const saved = await this.authManager.promptForApiKey();
		if (saved) {
			this.invalidateCurrencyAndRefreshModels();
			await this.fetchModels(true);
		}
	}

	async clearApiKey(): Promise<void> {
		await this.authManager.deleteApiKey();
		this.dynamicModels = [];
		await this.context.globalState.update('dc-ai-copilot.cachedModels', undefined);
		this.invalidateCurrencyAndRefreshModels();
		vscode.window.showInformationMessage(t('auth.removed'));
	}

	async hasApiKey(): Promise<boolean> {
		return this.authManager.hasApiKey();
	}

	/** Dynamically fetch model list from DC AI endpoint. */
	async fetchModels(showNotice = true): Promise<void> {
		if (this.isFetchingModels) {
			return;
		}
		this.isFetchingModels = true;
		try {
			const baseUrl = getBaseUrl();
			const apiKey = await this.authManager.getApiKey();
			const fetched = await fetchEndpointModels(baseUrl, apiKey);
			if (fetched.length > 0) {
				this.dynamicModels = fetched;
				await this.context.globalState.update('dc-ai-copilot.cachedModels', fetched);
				this.refreshModelPicker();
				if (showNotice) {
					vscode.window.showInformationMessage(t('model.fetchSuccess', String(fetched.length)));
				}
			} else if (showNotice) {
				vscode.window.showWarningMessage(t('model.fetchEmpty'));
			}
		} catch (error) {
			logger.warn('Failed to fetch models from endpoint:', error);
			if (showNotice) {
				vscode.window.showErrorMessage(
					t('model.fetchFailed', error instanceof Error ? error.message : String(error)),
				);
			}
		} finally {
			this.isFetchingModels = false;
		}
	}

	/** Configure which models have Vision Proxy enabled. */
	async setVisionProxyForModels(): Promise<void> {
		const currentModels = this.getActiveModels();
		const items: (vscode.QuickPickItem & { modelId: string })[] = currentModels.map((m) => ({
			label: m.name,
			description: m.id,
			picked: true,
			modelId: m.id,
		}));

		const selected = await vscode.window.showQuickPick(items, {
			canPickMany: true,
			placeHolder: t('vision.selectModelsPlaceholder'),
			title: t('vision.selectModelsTitle'),
		});

		if (selected !== undefined) {
			const config = vscode.workspace.getConfiguration('dc-ai-copilot');
			const selectedIds = selected.map((s) => s.modelId);
			await config.update(
				'visionProxy.enabledModels',
				selectedIds,
				vscode.ConfigurationTarget.Global,
			);
			this.refreshModelPicker();
			vscode.window.showInformationMessage(
				t('vision.selectModelsSaved', String(selectedIds.length)),
			);
		}
	}

	/** Force Copilot Chat to re-query model information (including configurationSchema). */
	refreshModelPicker(): void {
		this.onDidChangeLanguageModelChatInformationEmitter.fire();
	}

	private getActiveModels(): ModelDefinition[] {
		return this.dynamicModels.length > 0 ? this.dynamicModels : MODELS;
	}

	private invalidateCurrencyAndRefreshModels(): void {
		void this.balanceCurrencyResolver
			.invalidate()
			.catch((error) => logger.warn('Failed to invalidate DC AI balance currency', error))
			.finally(() => this.onDidChangeLanguageModelChatInformationEmitter.fire());
	}

	async prepareForDeactivate(): Promise<void> {
		this.isActive = false;
		this.onDidChangeLanguageModelChatInformationEmitter.fire();

		try {
			await vscode.lm.selectChatModels({ vendor: 'dc-ai' });
		} catch (error) {
			logger.warn('Failed to refresh DC AI models during deactivate', error);
		}
	}

	async setVisionModel(): Promise<void> {
		await this.vision.openConfiguration();
	}

	// ---- LanguageModelChatProvider ----

	async provideLanguageModelChatInformation(
		_options: vscode.PrepareLanguageModelChatModelOptions,
		_token: vscode.CancellationToken,
	): Promise<vscode.LanguageModelChatInformation[]> {
		if (!this.isActive) {
			return [];
		}

		const hasKey = await this.authManager.hasApiKey();
		const pricingCurrency = this.balanceCurrencyResolver.getDisplayCurrency();
		if (hasKey) {
			this.balanceCurrencyResolver.refreshInBackground();
		}
		const modelsToReport = this.getActiveModels();
		return modelsToReport.map((model) => toChatInfo(model, hasKey, pricingCurrency));
	}

	async provideLanguageModelChatResponse(
		modelInfo: vscode.LanguageModelChatInformation,
		messages: readonly vscode.LanguageModelChatRequestMessage[],
		options: vscode.ProvideLanguageModelChatResponseOptions,
		progress: vscode.Progress<vscode.LanguageModelResponsePart>,
		token: vscode.CancellationToken,
	): Promise<void> {
		const segment = resolveConversationSegment(messages);

		dumpProviderInput({
			globalStorageUri: this.globalStorageUri,
			segment,
			modelInfo,
			messages,
			requestOptions: options,
		});

		const prepared = await prepareChatRequest({
			authManager: this.authManager,
			globalStorageUri: this.globalStorageUri,
			modelInfo,
			segment,
			messages,
			options,
			token,
			cacheDiagnostics: this.cacheDiagnostics,
			getVisionDescriber: () => this.vision.get(),
			activeModels: this.getActiveModels(),
		});

		return streamChatCompletion({
			prepared,
			progress,
			token,
			initialResponseNotice: prepared.initialResponseNotice,
			getCharsPerToken: () => this.charsPerToken,
			setCharsPerToken: (charsPerToken) => {
				this.charsPerToken = charsPerToken;
			},
		});
	}

	async provideTokenCount(
		_modelInfo: vscode.LanguageModelChatInformation,
		text: string | vscode.LanguageModelChatRequestMessage,
		_token: vscode.CancellationToken,
	): Promise<number> {
		return estimateTokenCount(text, this.charsPerToken);
	}
}
