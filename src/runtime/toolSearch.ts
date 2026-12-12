import vscode from 'vscode';
import { t } from '../i18n';

// The Copilot CLI BYOK bridge rejects the Responses tool_search item before it
// can invoke provideLanguageModelChatResponse. Filter the VS Code tool by its
// client name when the Agent Host constructs a session, before that conversion.
const setting = 'chat.agentHost.copilot.modelCapabilityOverrides';

type Overrides = Record<string, unknown>;

function record(value: unknown): Overrides {
	if (value === undefined) return {};
	if (value && typeof value === 'object' && !Array.isArray(value)) return value as Overrides;
	throw new Error(t('toolSearch.invalid'));
}

export function withToolSearchExcluded(current: unknown, ids: readonly string[]): Overrides {
	const overrides = record(current);
	const next = { ...overrides };
	for (const id of ids) {
		const key = 'dc-ai/' + id;
		const entry = record(overrides[key]);
		// Agent Host falls back to "*" per property. Keep those exclusions when
		// adding a model-specific list so no previously disabled tools reappear.
		const excluded = entry.excludedTools ?? record(overrides['*']).excludedTools ?? [];
		if (!Array.isArray(excluded) || !excluded.every((tool) => typeof tool === 'string')) {
			throw new Error(t('toolSearch.invalid'));
		}
		if (
			excluded.some((tool) =>
				[
					'*',
					'custom:*',
					'toolSearch',
					'custom:toolSearch',
					'tool_search_tool',
					'custom:tool_search_tool',
				].includes(tool),
			)
		)
			continue;
		next[key] = { ...entry, excludedTools: [...excluded, 'custom:toolSearch'] };
	}
	return next;
}

export const workaround = 'dc-ai-copilot.advanced.toolSearchWorkaround';
const selection = 'dc-ai-copilot.advanced.toolSearchModels';
const stateKey = 'dc-ai-copilot.toolSearchChanges';
type Changes = Record<string, { inherited?: string[]; created: boolean }>;

export function reconcileToolSearch(current: unknown, previous: Changes, ids: readonly string[]) {
	const original = record(current);
	const restored = { ...original };
	for (const [key, change] of Object.entries(previous)) {
		const entry = record(original[key]);
		const tools = entry.excludedTools;
		if (!Array.isArray(tools) || !tools.includes('custom:toolSearch')) continue;
		const remaining = tools.filter((tool) => tool !== 'custom:toolSearch');
		const updated = { ...entry };
		// Restore wildcard inheritance unless the user has edited the list.
		if (change.inherited && JSON.stringify(remaining) === JSON.stringify(change.inherited)) {
			delete updated.excludedTools;
		} else updated.excludedTools = remaining;
		if (change.created && !Object.keys(updated).length) delete restored[key];
		else restored[key] = updated;
	}
	const next = withToolSearchExcluded(restored, ids);
	const changes: Changes = {};
	for (const key of Object.keys(next)) {
		if (next[key] === restored[key]) continue;
		const entry = record(restored[key]);
		changes[key] = { created: !Object.hasOwn(restored, key) };
		if (entry.excludedTools === undefined) {
			changes[key].inherited = (record(restored['*']).excludedTools ?? []) as string[];
		}
	}
	return { next, changes };
}

export function registerToolSearch(
	context: vscode.ExtensionContext,
	getIds: () => string[],
	modelsChanged: vscode.Event<void>,
) {
	let queue = Promise.resolve();
	async function sync(notify: boolean) {
		const config = vscode.workspace.getConfiguration();
		const enabled = config.get<boolean>(workaround, false);
		const previous = context.globalState.get<Changes>(stateKey) ?? {};
		if (!enabled && !Object.keys(previous).length) return;
		const original = config.inspect<Overrides>(setting);
		if (!original) throw new Error(t('toolSearch.unsupported'));
		const selected = config.get<string[]>(selection, []);
		const ids = enabled ? (selected.length ? selected : getIds()) : [];
		const { next, changes } = reconcileToolSearch(original.globalValue, previous, ids);
		if (JSON.stringify(next) !== JSON.stringify(original.globalValue ?? {})) {
			await config.update(
				setting,
				Object.keys(next).length ? next : undefined,
				vscode.ConfigurationTarget.Global,
			);
		}
		if (JSON.stringify(previous) !== JSON.stringify(changes)) {
			await context.globalState.update(stateKey, Object.keys(changes).length ? changes : undefined);
		}
		if (notify) void vscode.window.showInformationMessage(t('toolSearch.done'));
	}
	function refresh(notify = false) {
		queue = queue
			.then(() => sync(notify))
			.catch((error) => {
				void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
			});
	}
	context.subscriptions.push(
		vscode.workspace.onDidChangeConfiguration((event) => {
			if (event.affectsConfiguration(workaround) || event.affectsConfiguration(selection))
				refresh(true);
		}),
		modelsChanged(() => refresh()),
	);
	refresh();
}

export async function fixToolSearch(): Promise<void> {
	try {
		const models = await vscode.lm.selectChatModels({ vendor: 'dc-ai' });
		if (!models.length) {
			void vscode.window.showWarningMessage(t('model.fetchEmpty'));
			return;
		}
		const config = vscode.workspace.getConfiguration();
		const saved = config.get<string[]>(selection, []);
		const selected = await vscode.window.showQuickPick(
			models.map((model) => ({
				label: model.name,
				description: 'dc-ai/' + model.id,
				id: model.id,
				picked: saved.includes(model.id),
			})),
			{ canPickMany: true, title: t('toolSearch.title'), placeHolder: t('toolSearch.prompt') },
		);
		if (!selected?.length) return;
		await config.update(
			selection,
			selected.map((item) => item.id),
			vscode.ConfigurationTarget.Global,
		);
		await config.update(workaround, true, vscode.ConfigurationTarget.Global);
	} catch (error) {
		void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
	}
}
