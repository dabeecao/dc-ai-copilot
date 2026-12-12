import { expect, it, vi } from 'vitest';
import vscode from 'vscode';
import { configValues } from './mocks/vscode';
import {
	reconcileToolSearch,
	fixToolSearch,
	withToolSearchExcluded,
} from '../src/runtime/toolSearch';

it('adds only the selected DC AI exclusions and keeps model and wildcard options', () => {
	const initial = {
		'*': { excludedTools: ['mcp:example'] },
		'dc-ai/gpt-6.3-astra': { reasoningEffort: 'high' },
		'dc-ai/vendor/a': { excludedTools: ['terminal'] },
		'other/gpt-6.3-astra': { family: 'other' },
	};
	const ids = ['gpt-6.3-astra', 'vendor/a'];
	const updated = withToolSearchExcluded(initial, ids);
	expect(updated).toEqual({
		...initial,
		'dc-ai/gpt-6.3-astra': {
			reasoningEffort: 'high',
			excludedTools: ['mcp:example', 'custom:toolSearch'],
		},
		'dc-ai/vendor/a': { excludedTools: ['terminal', 'custom:toolSearch'] },
	});
	expect(withToolSearchExcluded(updated, ids)).toEqual(updated);
	expect(initial['dc-ai/vendor/a'].excludedTools).toEqual(['terminal']);
});

it('leaves broad exclusions and other models untouched', () => {
	const global = { '*': { excludedTools: ['custom:*'] } };
	expect(withToolSearchExcluded(global, ['m'])).toEqual(global);
	expect(withToolSearchExcluded(undefined, ['m'])).toEqual({
		'dc-ai/m': { excludedTools: ['custom:toolSearch'] },
	});
});

it('does not overwrite malformed overrides', () => {
	expect(() => withToolSearchExcluded({ 'dc-ai/m': { excludedTools: 'bad' } }, ['m'])).toThrow();
});

it('makes no changes when the model picker is cancelled', async () => {
	Object.assign(vscode, { lm: { selectChatModels: async () => [{ name: 'Test', id: 'm' }] } });
	const picker = vi.fn().mockResolvedValue(undefined);
	vscode.window.showQuickPick = picker;
	configValues.clear();
	await fixToolSearch();
	expect(picker).toHaveBeenCalledOnce();
	expect(configValues.size).toBe(0);
});

it('restores inherited and explicit exclusions without removing manual entries', () => {
	const initial = {
		'*': { excludedTools: ['mcp:a'] },
		'dc-ai/a': { family: 'original' },
		'dc-ai/b': { excludedTools: [] },
		'dc-ai/manual': { excludedTools: ['custom:toolSearch'] },
	};
	const enabled = reconcileToolSearch(initial, {}, ['a', 'b', 'c', 'manual']);
	expect(reconcileToolSearch(enabled.next, enabled.changes, [])).toEqual({
		next: initial,
		changes: {},
	});
});

it('keeps manual edits made while the workaround is active', () => {
	const enabled = reconcileToolSearch(undefined, {}, ['a']);
	const changed = { 'dc-ai/a': { excludedTools: ['custom:toolSearch', 'manual'], family: 'test' } };
	expect(reconcileToolSearch(changed, enabled.changes, []).next).toEqual({
		'dc-ai/a': { excludedTools: ['manual'], family: 'test' },
	});
});
