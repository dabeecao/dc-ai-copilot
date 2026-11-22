import { MAX_DIAGNOSTIC_FIELD_LENGTH } from '../../../client/consts';
import { getNetworkErrorCauseInfo, getNetworkErrorCode } from '../../../client/error/network';
import { safeStringify } from '../../../json';

export type VisionProxyErrorCode =
	| 'missing-configuration'
	| 'timeout'
	| 'cancelled'
	| 'empty-response'
	| 'unsupported-response'
	| 'network';

/**
 * Error produced by the Vision Proxy (image description) pipeline.
 */
export class VisionProxyError extends Error {
	constructor(
		readonly code: VisionProxyErrorCode,
		message: string,
		readonly status?: number,
		readonly cause?: unknown,
		readonly diagnosticMessage: string = joinDiagnosticParts(
			status !== undefined ? `kind=http` : `kind=vision`,
			status === undefined ? `code=${code}` : undefined,
			status !== undefined ? `status=${status}` : undefined,
			cause ? `cause=${formatDiagnosticValue(cause)}` : undefined,
		),
	) {
		super(message);
		this.name = 'VisionProxyError';
	}
}

export function formatVisionProxyError(error: unknown): string {
	if (error instanceof VisionProxyError) {
		return error.stack ? `${error.diagnosticMessage}\n${error.stack}` : error.diagnosticMessage;
	}
	if (error instanceof Error) {
		const message = joinDiagnosticParts(
			`kind=unknown`,
			`message=${safeDiagnosticString(error.message)}`,
			error.cause !== undefined ? `cause=${formatDiagnosticCause(error.cause)}` : undefined,
		);
		return error.stack ? `${message}\n${error.stack}` : message;
	}
	return joinDiagnosticParts(`kind=unknown`, `value=${formatDiagnosticValue(error)}`);
}

export function getVisionProxyErrorDisplayCode(error: unknown): string {
	if (error instanceof VisionProxyError) {
		if (error.status !== undefined) {
			return String(error.status);
		}

		const causeInfo =
			error.cause instanceof Error && !(error.cause instanceof VisionProxyError)
				? getNetworkErrorCauseInfo(error.cause)
				: undefined;
		return getNetworkErrorCode(causeInfo) ?? getFallbackVisionProxyErrorCode(error.code);
	}

	if (error instanceof Error) {
		return getNetworkErrorCode(getNetworkErrorCauseInfo(error)) ?? 'UNKNOWN';
	}

	return 'UNKNOWN';
}

export function formatVisionProxyDisplayMessage(errorCode: string, errorMessage: string): string {
	const normalizedErrorCode = normalizeVisionProxyDisplayCode(errorCode);
	return `[${normalizedErrorCode}] ${stripTrailingErrorCode(errorMessage, normalizedErrorCode)}`;
}

export function formatVisionProxyErrorCode(code: VisionProxyErrorCode): string {
	return code.toUpperCase().replaceAll('-', '_');
}

export function isVisionProxyError(error: unknown): error is VisionProxyError {
	return error instanceof VisionProxyError;
}

function formatDiagnosticCause(cause: unknown): string {
	if (cause instanceof Error) {
		return (
			getNetworkErrorCauseInfo(cause)?.value ??
			formatDiagnosticValue({
				name: cause.name,
				message: cause.message,
				...Object.fromEntries(Object.entries(cause)),
			})
		);
	}
	return formatDiagnosticValue(cause);
}

function formatDiagnosticValue(value: unknown): string {
	try {
		return truncateSingleLine(safeStringify(value));
	} catch {
		return safeDiagnosticString(String(value));
	}
}

function safeDiagnosticString(value: string): string {
	return safeStringify(truncateSingleLine(value));
}

function truncateSingleLine(value: string): string {
	const singleLine = value.replace(/\s+/gu, ' ').trim();
	return singleLine.length > MAX_DIAGNOSTIC_FIELD_LENGTH
		? `${singleLine.slice(0, MAX_DIAGNOSTIC_FIELD_LENGTH)}...`
		: singleLine;
}

function getFallbackVisionProxyErrorCode(code: VisionProxyErrorCode): string {
	return code === 'network' || code === 'timeout'
		? code === 'timeout'
			? 'TIMEOUT'
			: 'UNKNOWN'
		: formatVisionProxyErrorCode(code);
}

function normalizeVisionProxyDisplayCode(errorCode: string): string {
	return errorCode.replace(/[\r\n[\]]/gu, '').trim() || 'UNKNOWN';
}

function stripTrailingErrorCode(errorMessage: string, errorCode: string): string {
	const escapedErrorCode = escapeRegExp(errorCode);
	return errorMessage.replace(new RegExp(`\\s*\\(${escapedErrorCode}\\)([。.]?)$`, 'u'), '$1');
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function joinDiagnosticParts(...parts: (string | undefined)[]): string {
	return parts.filter(Boolean).join(' ');
}
