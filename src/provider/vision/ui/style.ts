export function getVisionProxyPanelStyle(): string {
	return `
		:root {
			color-scheme: light dark;
		}
		body {
			margin: 0;
			padding: 24px;
			color: var(--vscode-foreground);
			background: var(--vscode-editor-background);
			font-family: var(--vscode-font-family);
			font-size: var(--vscode-font-size);
		}
		main {
			max-width: 760px;
		}
		h1 {
			margin: 0 0 12px;
			font-size: 20px;
			font-weight: 600;
		}
		.intro {
			margin: 0 0 16px;
			max-width: 680px;
			color: var(--vscode-descriptionForeground);
			line-height: 1.5;
		}
		.summary {
			display: flex;
			align-items: flex-start;
			gap: 8px;
			margin: 0 0 20px;
			padding: 8px 10px;
			border: 1px solid var(--vscode-panel-border, var(--vscode-input-border, transparent));
			border-radius: 2px;
			background: var(--vscode-editorWidget-background, var(--vscode-sideBar-background));
		}
		.summary-dot {
			flex: 0 0 auto;
			width: 8px;
			height: 8px;
			margin-top: 5px;
			border-radius: 50%;
			background: var(--vscode-descriptionForeground);
		}
		.summary-title {
			font-weight: 600;
		}
		.summary-detail {
			margin-top: 2px;
			color: var(--vscode-descriptionForeground);
			font-size: 12px;
			line-height: 1.45;
		}
		.summary.success .summary-dot {
			background: var(--vscode-testing-iconPassed, #73c991);
		}
		.summary.warning .summary-dot {
			background: var(--vscode-testing-iconQueued, #cca700);
		}
		.summary.error .summary-dot {
			background: var(--vscode-testing-iconFailed, var(--vscode-errorForeground));
		}
		form {
			display: grid;
			gap: 16px;
		}
		fieldset {
			margin: 0;
			padding: 0;
			border: 0;
			display: grid;
			gap: 12px;
		}
		.field {
			display: grid;
			gap: 6px;
		}
		.checkbox-group-toolbar {
			display: flex;
			align-items: center;
			justify-content: space-between;
			margin-bottom: 6px;
		}
		.checkbox-group-actions {
			display: flex;
			gap: 8px;
		}
		.btn-xs {
			padding: 2px 8px;
			font-size: 11px;
			border-radius: 4px;
			background: var(--vscode-button-secondaryBackground);
			color: var(--vscode-button-secondaryForeground);
			border: 1px solid var(--vscode-button-border, transparent);
			cursor: pointer;
		}
		.btn-xs:hover {
			background: var(--vscode-button-secondaryHoverBackground);
		}
		.checkbox-group {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
			gap: 8px;
			padding: 10px;
			background: var(--vscode-editorWidget-background, var(--vscode-sideBar-background));
			border: 1px solid var(--vscode-input-border, rgba(127, 127, 127, 0.2));
			border-radius: 6px;
			max-height: 260px;
			overflow-y: auto;
		}
		.checkbox-card {
			display: flex;
			align-items: center;
			gap: 10px;
			padding: 8px 12px;
			background: var(--vscode-input-background);
			border: 1px solid var(--vscode-widget-border, rgba(127, 127, 127, 0.2));
			border-radius: 6px;
			cursor: pointer;
			transition: all 0.15s ease;
			user-select: none;
		}
		.checkbox-card:hover {
			border-color: var(--vscode-focusBorder);
			background: var(--vscode-list-hoverBackground);
		}
		.checkbox-card.checked {
			border-color: var(--vscode-focusBorder);
			background: var(--vscode-list-activeSelectionBackground, rgba(0, 120, 212, 0.1));
		}
		.checkbox-card input[type="checkbox"] {
			width: 15px;
			height: 15px;
			margin: 0;
			cursor: pointer;
			accent-color: var(--vscode-focusBorder);
		}
		.model-info-container {
			display: flex;
			flex-direction: column;
			gap: 2px;
			min-width: 0;
			flex: 1;
		}
		.model-card-title {
			font-weight: 600;
			font-size: 12px;
			color: var(--vscode-foreground);
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
		}
		.model-card-id {
			font-size: 10px;
			font-family: var(--vscode-editor-font-family, monospace);
			color: var(--vscode-descriptionForeground);
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
		}
		.model-badge {
			flex: 0 0 auto;
			font-size: 9px;
			font-weight: 600;
			line-height: 1;
			padding: 2px 5px;
			border-radius: 3px;
			text-transform: uppercase;
			letter-spacing: 0.03em;
			white-space: nowrap;
		}
		.model-badge-no-vision {
			color: var(--vscode-descriptionForeground);
			background: var(--vscode-badge-background, rgba(127, 127, 127, 0.18));
			border: 1px solid var(--vscode-widget-border, rgba(127, 127, 127, 0.25));
		}
		.section {
			display: grid;
			gap: 12px;
		}
		[hidden] {
			display: none !important;
		}
		label {
			font-weight: 600;
		}
		.field-label {
			font-weight: 600;
		}
		input,
		select {
			box-sizing: border-box;
			width: 100%;
			color: var(--vscode-input-foreground);
			background: var(--vscode-input-background);
			border: 1px solid var(--vscode-input-border, transparent);
			border-radius: 2px;
			padding: 6px 8px;
			font-family: var(--vscode-font-family);
			font-size: var(--vscode-font-size);
		}
		input:focus,
		select:focus,
		button:focus {
			outline: 1px solid var(--vscode-focusBorder);
			outline-offset: 1px;
		}
		.hint {
			color: var(--vscode-descriptionForeground);
			font-size: 12px;
			line-height: 1.45;
		}
		.hint-link {
			display: inline;
			margin: 0;
			padding: 0;
			border: 0;
			color: var(--vscode-textLink-foreground);
			background: transparent;
			font: inherit;
			text-decoration: underline;
			cursor: pointer;
		}
		.hint-link:hover {
			color: var(--vscode-textLink-activeForeground);
			background: transparent;
		}
		.actions {
			display: flex;
			flex-wrap: wrap;
			gap: 8px;
			padding-top: 4px;
		}
		button {
			color: var(--vscode-button-foreground);
			background: var(--vscode-button-background);
			border: 1px solid var(--vscode-button-border, transparent);
			border-radius: 2px;
			padding: 6px 12px;
			font-family: var(--vscode-font-family);
			font-size: var(--vscode-font-size);
			cursor: pointer;
		}
		button.secondary {
			color: var(--vscode-button-secondaryForeground);
			background: var(--vscode-button-secondaryBackground);
		}
		button:hover {
			background: var(--vscode-button-hoverBackground);
		}
		button.secondary:hover {
			background: var(--vscode-button-secondaryHoverBackground);
		}
		.status {
			min-height: 18px;
			color: var(--vscode-descriptionForeground);
		}
		.status.error {
			color: var(--vscode-errorForeground);
		}
		.status.success {
			color: var(--vscode-testing-iconPassed, #73c991);
		}
		.status-link {
			display: inline;
			margin: 0;
			padding: 0;
			border: 0;
			color: var(--vscode-textLink-foreground);
			background: transparent;
			font: inherit;
			text-decoration: underline;
			cursor: pointer;
		}
		.status-link:hover {
			color: var(--vscode-textLink-activeForeground);
		}
		@media (max-width: 640px) {
			body {
				padding: 16px;
			}
		}
	`;
}
