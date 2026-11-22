import type vscode from 'vscode';
import { t } from '../../i18n';
import { logger } from '../../logger';
import { formatVisionProxyError } from './protocols/errors';
import { getVSCodeVisionTargetChatSessionType } from './sources/vscode/model';

export function showVisionLogs(): void {
	logger.show();
}

export function logVSCodeVisionModelSelected(model: vscode.LanguageModelChat): void {
	logger.info(
		`${t('vision.proxyUsing', model.id)} selected=${formatVSCodeVisionModelIdentity(model)}`,
	);
}

export function logVSCodeVisionModelNotFound(modelId: string): void {
	logger.warn(t('vision.notFound', modelId));
}

export function logVisionProxyUnavailable(): void {
	logger.warn(t('vision.unavailable'));
}

export function logVisionProxyDescribeFailed(error: unknown): void {
	logger.error(t('vision.proxyError'), formatVisionProxyError(error));
}

function formatVSCodeVisionModelIdentity(model: vscode.LanguageModelChat): string {
	return [
		formatLogField('id', model.id),
		formatLogField('vendor', model.vendor),
		formatLogField('name', model.name),
		formatLogField('family', model.family),
		formatLogField('version', model.version),
		formatLogField('targetChatSessionType', getVSCodeVisionTargetChatSessionType(model)),
	].join(' ');
}

function formatLogField(name: string, value: unknown): string {
	return `${name}=${formatLogValue(value)}`;
}

function formatLogValue(value: unknown): string {
	const text = asString(value);
	return text ? JSON.stringify(text) : 'n/a';
}

function asString(value: unknown): string | undefined {
	return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
