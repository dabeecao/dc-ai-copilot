export { DcAiClient } from './core';
export {
	fetchEndpointModels,
	isChatModel,
	isThinkingModel,
	isVisionModel,
	formatModelDisplayName,
} from './models';
export { initModelsDevStorage, fetchModelsDevCatalog, lookupModelsDevSpec } from './modelsDev';
export type { ModelsDevSpec, ModelsDevStorage } from './modelsDev';
export {
	checkForUpdate,
	compareVersions,
	GITHUB_LATEST_RELEASE_URL,
	GITHUB_RELEASES_PAGE_URL,
	normalizeVersion,
	resetUpdateCheckCache,
} from './updates';
export type { CheckForUpdateOptions, UpdateCheckResult } from './updates';
export {
	createHttpError,
	createUserFacingError,
	DcAiRequestError,
	normalizeRequestError,
	setErrorActionUrl,
} from './error';
export type { DcAiRequestErrorKind, ErrorActionUrls } from './types';
