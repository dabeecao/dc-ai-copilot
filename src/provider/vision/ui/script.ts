export function getVisionProxyPanelScript(initialState: string, initialStrings: string): string {
	return `
		const vscode = acquireVsCodeApi();
		const initialState = ${initialState};
		const strings = ${initialStrings};
		const summary = document.getElementById('summary');
		const summaryTitle = document.getElementById('summaryTitle');
		const summaryDetail = document.getElementById('summaryDetail');
		const form = document.getElementById('form');
		const lmModelKey = document.getElementById('lmModelKey');
		const lmModelCost = document.getElementById('lmModelCost');
		const status = document.getElementById('status');
		const saveButton = document.getElementById('save');
		const enabledVisionModelsList = document.getElementById('enabledVisionModelsList');
		const fetchModelsButton = document.getElementById('fetchModels');
		const selectAllVisionBtn = document.getElementById('selectAllVision');
		const deselectAllVisionBtn = document.getElementById('deselectAllVision');

		let currentState = initialState;
		const AUTO_VISION_MODEL_KEY = 'auto';

		function applyState(state) {
			currentState = state;
			renderSummary(state);
			renderLmModels(state.lmModels || [], state.selectedLmModelKey);
			renderEnabledVisionModels(state.activeModels || [], state.enabledVisionModels || []);
			setStatus(lmModelKey.value ? strings.statusVscodeLmSelected : '', false);
		}

		function renderEnabledVisionModels(activeModels, enabledModels) {
			if (!enabledVisionModelsList) return;
			enabledVisionModelsList.textContent = '';
			const isAll = enabledModels.includes('*');

			for (const model of activeModels) {
				const isChecked = isAll || enabledModels.includes(model.id);

				const card = document.createElement('label');
				card.className = 'checkbox-card' + (isChecked ? ' checked' : '');

				const cb = document.createElement('input');
				cb.type = 'checkbox';
				cb.value = model.id;
				cb.checked = isChecked;
				cb.name = 'enabledVisionModel';

				cb.addEventListener('change', () => {
					card.classList.toggle('checked', cb.checked);
				});

				const infoContainer = document.createElement('div');
				infoContainer.className = 'model-info-container';

				const titleRow = document.createElement('div');
				titleRow.style.display = 'flex';
				titleRow.style.alignItems = 'center';
				titleRow.style.gap = '6px';

				const title = document.createElement('div');
				title.className = 'model-card-title';
				title.textContent = model.name || model.id;
				titleRow.appendChild(title);

				if (model.hasVision === false) {
					const badge = document.createElement('span');
					badge.className = 'model-badge model-badge-no-vision';
					badge.textContent = strings.modelBadgeNoVision;
					titleRow.appendChild(badge);
				}

				infoContainer.appendChild(titleRow);

				const idLabel = document.createElement('div');
				idLabel.className = 'model-card-id';
				idLabel.textContent = model.id;

				infoContainer.appendChild(idLabel);

				card.appendChild(cb);
				card.appendChild(infoContainer);
				enabledVisionModelsList.appendChild(card);
			}
		}

		if (selectAllVisionBtn) {
			selectAllVisionBtn.addEventListener('click', () => {
				if (!enabledVisionModelsList) return;
				const cbs = enabledVisionModelsList.querySelectorAll('input[name="enabledVisionModel"]');
				cbs.forEach((cb) => {
					cb.checked = true;
					cb.closest('.checkbox-card')?.classList.add('checked');
				});
			});
		}

		if (deselectAllVisionBtn) {
			deselectAllVisionBtn.addEventListener('click', () => {
				if (!enabledVisionModelsList) return;
				const cbs = enabledVisionModelsList.querySelectorAll('input[name="enabledVisionModel"]');
				cbs.forEach((cb) => {
					cb.checked = false;
					cb.closest('.checkbox-card')?.classList.remove('checked');
				});
			});
		}

		function getSelectedEnabledVisionModels() {
			if (!enabledVisionModelsList) return [];
			const cbs = Array.from(enabledVisionModelsList.querySelectorAll('input[name="enabledVisionModel"]:checked'));
			if (currentState.enabledVisionModels?.includes('*') && cbs.length === currentState.activeModels.length) return ['*'];
			return cbs.map((cb) => cb.value);
		}

		function findAutoPreferredModel(models) {
			const auto = models.find((model) => model.id === 'auto' || model.id === 'Auto');
			if (auto) return auto;
			const copilot = models.find((model) => model.vendor === 'copilot');
			if (copilot) return copilot;
			return models[0];
		}

		function renderSummary(state) {
			if (state.selectedLmModelKey === AUTO_VISION_MODEL_KEY) {
				const model = findAutoPreferredModel(state.lmModels || []);
				if (model) {
					summary.classList.add('success');
					summary.classList.remove('warning');
					summary.classList.remove('error');
					summaryTitle.textContent = strings.summaryVscodeLmTitle;
					summaryDetail.textContent = formatString(strings.summaryVscodeLmDetail, model.id, model.vendor);
					return;
				}
			}
			const model = (state.lmModels || []).find((item) => item.key === state.selectedLmModelKey);
			if (!model) {
				summary.classList.remove('success');
				summary.classList.remove('warning');
				summary.classList.add('error');
				summaryTitle.textContent = strings.summaryNoVSCodeVisionTitle;
				summaryDetail.textContent = strings.summaryNoVSCodeVisionDetail;
				return;
			}
			summary.classList.add('success');
			summary.classList.remove('warning');
			summary.classList.remove('error');
			summaryTitle.textContent = strings.summaryVscodeLmTitle;
			summaryDetail.textContent = formatString(strings.summaryVscodeLmDetail, model.id, model.vendor);
		}

		function formatString(template, ...args) {
			return template.replace(/\\{(\\d+)\\}/g, (match, index) => {
				return Object.prototype.hasOwnProperty.call(args, index) ? String(args[index]) : match;
			});
		}

		function renderLmModels(models, selectedKey) {
			lmModelKey.textContent = '';
			for (const model of models) {
				const option = document.createElement('option');
				option.value = model.key;
				option.textContent = model.label || model.id;
				option.title = [model.description || model.vendor || '', model.costDescription || '']
					.filter(Boolean)
					.join(' · ');
				if (model.key === selectedKey || (selectedKey === AUTO_VISION_MODEL_KEY && model.id === 'auto')) {
					option.selected = true;
				}
				lmModelKey.appendChild(option);
			}
			if (!lmModelKey.value && models[0]) {
				lmModelKey.value = models[0].key;
			}
			updateLanguageModelCost();
		}

		function updateLanguageModelCost() {
			const model = (currentState.lmModels || []).find((item) => item.key === lmModelKey.value);
			const costDescription = model ? model.costDescription || '' : '';
			lmModelCost.textContent = costDescription;
			lmModelCost.hidden = !costDescription;
		}

		function collectPayload() {
			return {
				lmModelKey: lmModelKey.value,
				enabledVisionModels: getSelectedEnabledVisionModels(),
			};
		}

		function post(type, value) {
			try {
				vscode.postMessage({ type, value });
			} catch (error) {
				setStatus(error instanceof Error ? error.message : String(error), true);
			}
		}

		function postConfig(type) {
			try {
				post(type, collectPayload());
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				setStatus(message, true);
			}
		}

		function setStatus(message, isError, isSuccess) {
			status.textContent = '';
			if (message) {
				status.appendChild(document.createTextNode(message));
			}
			status.classList.toggle('error', Boolean(isError));
			status.classList.toggle('success', Boolean(isSuccess));
		}

		form.addEventListener('submit', (event) => {
			event.preventDefault();
			postConfig('saveConfig');
		});
		lmModelKey.addEventListener('change', () => {
			updateLanguageModelCost();
			setStatus(lmModelKey.value ? strings.statusVscodeLmSelected : '', false);
		});
		if (fetchModelsButton) {
			fetchModelsButton.addEventListener('click', () => {
				post('fetchModels');
			});
		}
		window.addEventListener('message', (event) => {
			const message = event.data;
			if (message.type === 'state') {
				applyState(message.value);
			} else if (message.type === 'status') {
				setStatus(
					message.value.message,
					message.value.error,
					message.value.success,
				);
			}
		});

		applyState(initialState);
	`;
}
