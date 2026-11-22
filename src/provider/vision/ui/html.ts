import { randomBytes } from 'crypto';
import vscode from 'vscode';
import { t } from '../../../i18n';
import type { VisionLanguageModelOption } from '../types';
import { getVisionProxyPanelScript } from './script';
import { getVisionProxyPanelStyle } from './style';

export interface VisionProxyPanelState {
	lmModels: VisionLanguageModelOption[];
	selectedLmModelKey?: string;
	enabledVisionModels?: string[];
	activeModels?: Array<{ id: string; name: string; hasVision?: boolean }>;
}

export function getVisionProxyPanelHtml(
	webview: vscode.Webview,
	state: VisionProxyPanelState,
): string {
	const nonce = createNonce();
	const htmlLang = vscode.env.language.toLowerCase().startsWith('vi') ? 'vi' : 'en';
	const strings = getVisionProxyPanelStrings();
	const initialState = escapeScriptJson(state);
	const initialStrings = escapeScriptJson(strings);
	const csp = [
		"default-src 'none'",
		`style-src 'nonce-${nonce}'`,
		`script-src 'nonce-${nonce}'`,
		`img-src ${webview.cspSource} data:`,
	].join('; ');

	return `<!DOCTYPE html>
<html lang="${htmlLang}">
<head>
	<meta charset="UTF-8">
	<meta http-equiv="Content-Security-Policy" content="${csp}">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<title>${escapeHtml(strings.title)}</title>
	<style nonce="${nonce}">${getVisionProxyPanelStyle()}</style>
</head>
<body>
	<main>
		<h1>${escapeHtml(strings.title)}</h1>
		<p class="intro">${escapeHtml(strings.description)}</p>
		<div id="summary" class="summary">
			<div class="summary-dot"></div>
			<div>
				<div id="summaryTitle" class="summary-title"></div>
				<div id="summaryDetail" class="summary-detail"></div>
			</div>
		</div>
		<form id="form">
			<fieldset>
				<div class="field">
					<label for="lmModelKey">${escapeHtml(strings.fieldVisionModel)}</label>
					<select id="lmModelKey"></select>
					<div id="lmModelCost" class="hint" hidden></div>
				</div>
				<div class="field">
					<div class="checkbox-group-toolbar">
						<label>${escapeHtml(strings.fieldEnabledVisionModels)}</label>
						<div class="checkbox-group-actions">
							<button id="selectAllVision" type="button" class="btn-xs">Select All</button>
							<button id="deselectAllVision" type="button" class="btn-xs">Deselect All</button>
						</div>
					</div>
					<div class="hint">${escapeHtml(strings.hintEnabledVisionModels)}</div>
					<div id="enabledVisionModelsList" class="checkbox-group"></div>
				</div>
			</fieldset>
			<div class="actions">
				<button id="save" type="submit">${escapeHtml(strings.actionSave)}</button>
				<button id="fetchModels" class="secondary" type="button">${escapeHtml(strings.actionFetchModels)}</button>
			</div>
			<div id="status" class="status" aria-live="polite"></div>
		</form>
	</main>
	<script nonce="${nonce}">${getVisionProxyPanelScript(initialState, initialStrings)}</script>
</body>
</html>`;
}

function createNonce(): string {
	return randomBytes(16).toString('base64');
}

function escapeScriptJson(value: unknown): string {
	return JSON.stringify(value)
		.replaceAll('<', '\\u003c')
		.replaceAll('\u2028', '\\u2028')
		.replaceAll('\u2029', '\\u2029');
}

function escapeHtml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#39;');
}

function getVisionProxyPanelStrings() {
	return {
		title: t('vision.panel.title'),
		description: t('vision.panel.description'),
		fieldVisionModel: t('vision.panel.field.visionModel'),
		fieldEnabledVisionModels: t('vision.panel.field.enabledVisionModels'),
		hintEnabledVisionModels: t('vision.panel.hint.enabledVisionModels'),
		statusVscodeLmSelected: t('vision.panel.status.vscodeLmSelected'),
		summaryNoVSCodeVisionTitle: t('vision.panel.summary.noVSCodeVision.title'),
		summaryNoVSCodeVisionDetail: t('vision.panel.summary.noVSCodeVision.detail'),
		summaryVscodeLmTitle: t('vision.panel.summary.vscodeLm.title'),
		summaryVscodeLmDetail: t('vision.panel.summary.vscodeLm.detail'),
		modelBadgeNoVision: t('vision.panel.badge.noVision'),
		actionSave: t('vision.panel.action.save'),
		actionFetchModels: t('vision.panel.action.fetchModels'),
		errorRequired: t('vision.panel.error.required'),
	};
}
