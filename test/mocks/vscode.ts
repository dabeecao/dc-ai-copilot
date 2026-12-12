export const env = {
	language: 'en',
};

export const window = {
	createOutputChannel: () => ({
		appendLine: () => {},
		info: () => {},
		warn: () => {},
		error: () => {},
		debug: () => {},
		show: () => {},
		dispose: () => {},
	}),
};

export enum LanguageModelChatToolMode {
	Auto = 1,
	Required = 2,
}

export enum LanguageModelChatMessageRole {
	User = 1,
	Assistant = 2,
}

export class LanguageModelChatRequestMessage {
	constructor(
		public role: LanguageModelChatMessageRole,
		public content: unknown[],
	) {}
}

export class LanguageModelTextPart {
	constructor(public value: string) {}
}

export class LanguageModelToolCallPart {
	constructor(
		public callId: string,
		public name: string,
		public input: unknown,
	) {}
}

export class LanguageModelToolResultPart {
	constructor(
		public callId: string,
		public content: unknown[],
	) {}
}

export class LanguageModelDataPart {
	constructor(
		public data: Uint8Array,
		public mimeType: string,
	) {}
}

export class ThemeIcon {
	constructor(public id: string) {}
}

export const configValues = new Map<string, unknown>();

export const workspace = {
	getConfiguration: (section?: string) => ({
		inspect: (key: string) => ({
			globalValue: configValues.get(section ? `${section}.${key}` : key),
		}),
		get: <T>(key: string, defaultValue?: T): T => {
			const fullKey = section ? `${section}.${key}` : key;
			if (configValues.has(fullKey)) {
				return configValues.get(fullKey) as T;
			}
			if (configValues.has(key)) {
				return configValues.get(key) as T;
			}
			return defaultValue as T;
		},
		update: async (key: string, value: unknown) => {
			const fullKey = section ? `${section}.${key}` : key;
			configValues.set(fullKey, value);
		},
	}),
};

export default {
	env,
	window,
	workspace,
	ThemeIcon,
	LanguageModelChatToolMode,
	LanguageModelChatMessageRole,
	LanguageModelChatRequestMessage,
	LanguageModelTextPart,
	LanguageModelToolCallPart,
	LanguageModelToolResultPart,
	LanguageModelDataPart,
};
