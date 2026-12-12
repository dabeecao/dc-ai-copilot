import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import vscode from 'vscode';
import { API_KEY_SECRET } from '../../src/consts';
import { DcAiChatProvider } from '../../src/provider';
import { MODEL_CACHE_KEY, modelScope, readCachedModels } from '../../src/provider/modelCache';
import { configValues } from '../mocks/vscode';

const settings = 'dc-ai-copilot.baseUrl';
const initialUrl = 'https://first.example/v1';
const token = { isCancellationRequested: false } as vscode.CancellationToken;
function pending() {
	let resolve!: (response: Response) => void;
	const promise = new Promise<Response>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}
const response = (...ids: string[]) => Response.json({ data: ids.map((id) => ({ id })) });

function setup() {
	const stored = new Map<string, unknown>();
	let key = 'first-key';
	let secretChanged: (e: { key: string }) => void;
	const listeners: ((event: vscode.ConfigurationChangeEvent) => void)[] = [];
	Object.assign(vscode, {
		EventEmitter: class {
			event = vi.fn();
			fire = vi.fn();
			dispose = vi.fn();
		},
		ConfigurationTarget: { Global: 1 },
	});
	Object.assign(vscode.workspace, {
		onDidChangeConfiguration(listener: (event: vscode.ConfigurationChangeEvent) => void) {
			listeners.push(listener);
			return { dispose() {} };
		},
	});
	const context = {
		subscriptions: [],
		globalState: {
			get: (name: string) => stored.get(name),
			update: async (name: string, value: unknown) => {
				stored.set(name, value);
			},
		},
		secrets: {
			onDidChange: (listener: typeof secretChanged) => {
				secretChanged = listener;
				return { dispose() {} };
			},
			get: async () => key,
			delete: async () => {
				key = '';
			},
		},
	} as unknown as vscode.ExtensionContext;
	const provider = new DcAiChatProvider(context);
	return {
		provider,
		stored,
		changeKey(value: string) {
			key = value;
			secretChanged({ key: API_KEY_SECRET });
		},
		changeUrl(value: string) {
			configValues.set(settings, value);
			for (const fn of listeners) fn({ affectsConfiguration: (name) => name === settings });
		},
		async ids() {
			const models = await provider.provideLanguageModelChatInformation({ silent: true }, token);
			return models.map((m) => m.id);
		},
	};
}

beforeEach(() => {
	configValues.clear();
	configValues.set(settings, initialUrl);
	vscode.window.showInformationMessage = vi.fn();
});
afterEach(() => {
	vi.restoreAllMocks();
	configValues.clear();
});

it('prevents old requests overwriting model data after a gateway or key change', async () => {
	const first = pending();
	const second = pending();
	const fetch = vi
		.spyOn(globalThis, 'fetch')
		.mockReturnValueOnce(first.promise)
		.mockReturnValueOnce(second.promise)
		.mockResolvedValueOnce(response('current-model'));
	const { changeUrl, changeKey, ids, stored } = setup();
	await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
	changeUrl('https://second.example/v1');
	await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
	changeKey('new-key');
	await vi.waitFor(async () => expect(await ids()).toEqual(['current-model']));
	expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
	expect(fetch.mock.calls[1][1]?.signal?.aborted).toBe(true);
	second.resolve(response('wrong-key'));
	first.resolve(response('wrong-url'));
	await new Promise((resolve) => setImmediate(resolve));
	expect(await ids()).toEqual(['current-model']);
	expect(stored.get(MODEL_CACHE_KEY)).toMatchObject({ models: [{ id: 'current-model' }] });
	expect(JSON.stringify(stored.get(MODEL_CACHE_KEY))).not.toContain('new-key');
});

it('does not restore old models after clearing a key during refresh', async () => {
	const old = pending();
	const fetch = vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(old.promise);
	const { provider, ids, stored } = setup();
	await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
	await provider.clearApiKey();
	old.resolve(response('old-model'));
	await new Promise((resolve) => setImmediate(resolve));
	expect(await ids()).not.toContain('old-model');
	expect(stored.get(MODEL_CACHE_KEY)).toBeUndefined();
});

it('isolates cached models by gateway and key and ignores legacy lists', () => {
	const scope = modelScope(initialUrl, 'key');
	const models = [{ id: 'm' }];
	const state = { get: () => ({ scope, models }) } as unknown as vscode.Memento;
	expect(readCachedModels(state, modelScope(initialUrl + '/', 'key'))).toEqual(models);
	expect(readCachedModels(state, modelScope(initialUrl, 'other'))).toEqual([]);
	expect(readCachedModels(state, modelScope('https://other.example', 'key'))).toEqual([]);
	expect(readCachedModels({ get: () => models } as unknown as vscode.Memento, scope)).toEqual([]);
});

it.each(['a', '*', undefined])('uses the saved Vision Proxy selection (%s)', async (selected) => {
	configValues.set('dc-ai-copilot.visionProxy.enabledModels', selected ? [selected] : []);
	vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response('a', 'b'));
	const { provider, ids } = setup();
	await vi.waitFor(async () => expect(await ids()).toEqual(['a', 'b']));
	const picker = vi.fn().mockResolvedValue(undefined);
	vscode.window.showQuickPick = picker;
	await provider.setVisionProxyForModels();
	expect(picker.mock.calls[0][0].map((item: vscode.QuickPickItem) => item.picked)).toEqual([
		!!selected,
		selected === '*',
	]);
});

it('honors already cancelled Copilot requests without touching chat transport', async () => {
	const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response('a'));
	const { provider, ids } = setup();
	await vi.waitFor(async () => expect(await ids()).toEqual(['a']));
	await provider.provideLanguageModelChatResponse(
		{ id: 'a' } as vscode.LanguageModelChatInformation,
		[],
		{ toolMode: vscode.LanguageModelChatToolMode.Auto },
		{ report: vi.fn() },
		{ isCancellationRequested: true } as vscode.CancellationToken,
	);
	expect(fetch).toHaveBeenCalledOnce();
});

it('maps Copilot Required and Auto modes and returns typed tool parts', async () => {
	const fetch = vi
		.spyOn(globalThis, 'fetch')
		.mockResolvedValueOnce(response('tool-model'))
		.mockImplementation(
			async () =>
				new Response(
					'data: {"choices":[{"delta":{"tool_calls":[{"id":"abc","index":0,"function":{"name":"lookup","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}\n\ndata: [DONE]\n\n',
				),
		);
	const { provider, ids } = setup();
	await vi.waitFor(async () => expect(await ids()).toEqual(['tool-model']));
	const [model] = await provider.provideLanguageModelChatInformation({ silent: true }, token);
	const tools = [{ name: 'lookup', description: 'test' }];
	const progress = { report: vi.fn() };
	const cancellable = { ...token, onCancellationRequested: () => ({ dispose() {} }) };
	for (const toolMode of [
		vscode.LanguageModelChatToolMode.Required,
		vscode.LanguageModelChatToolMode.Auto,
	]) {
		await provider.provideLanguageModelChatResponse(
			model,
			[],
			{ toolMode, tools },
			progress,
			cancellable,
		);
	}
	expect(
		fetch.mock.calls.slice(1).map(([, init]) => JSON.parse(String(init?.body)).tool_choice),
	).toEqual(['required', 'auto']);
	expect(progress.report).toHaveBeenCalledTimes(2);
	expect(progress.report.mock.calls[0][0]).toEqual(
		new vscode.LanguageModelToolCallPart('abc', 'lookup', {}),
	);
	await expect(
		provider.provideLanguageModelChatResponse(
			model,
			[],
			{ toolMode: vscode.LanguageModelChatToolMode.Required },
			progress,
			cancellable,
		),
	).rejects.toThrow(/required a tool/);
	expect(fetch).toHaveBeenCalledTimes(3);
});
