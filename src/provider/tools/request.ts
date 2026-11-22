import vscode from 'vscode';
import { logger } from '../../logger';
import type { DcAiTool } from '../../types';
import { convertTools } from '../convert';
import { DC_AI_TOOLS_LIMIT } from './consts';

export function prepareRequestTools(
	toolCallingCapability: boolean | number | undefined,
	options: vscode.ProvideLanguageModelChatResponseOptions,
): DcAiTool[] | undefined {
	const tools = toolCallingCapability ? convertTools(options.tools) : undefined;
	if (!tools || tools.length === 0) {
		return undefined;
	}
	const toolLimit = getToolCallingLimit(toolCallingCapability);
	if (tools.length > toolLimit) {
		logger.warn(
			`Tools count (${tools.length}) exceeded limit (${toolLimit}); truncating tools list.`,
		);
		return tools.slice(0, toolLimit);
	}
	return tools;
}

function getToolCallingLimit(toolCallingCapability: boolean | number | undefined): number {
	return typeof toolCallingCapability === 'number' ? toolCallingCapability : DC_AI_TOOLS_LIMIT;
}
