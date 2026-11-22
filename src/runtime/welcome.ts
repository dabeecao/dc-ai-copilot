import vscode from 'vscode';
import { WALKTHROUGH_ID, WELCOME_SHOWN_KEY } from '../consts';

export async function showWelcomeIfNeeded(context: vscode.ExtensionContext): Promise<void> {
	if (context.globalState.get<boolean>(WELCOME_SHOWN_KEY)) {
		return;
	}

	// Always surface the walkthrough on first run so new users see the setup
	// steps, even when an API key is already configured.
	try {
		await vscode.commands.executeCommand('workbench.action.openWalkthrough', WALKTHROUGH_ID, false);
		// Only mark as shown once the walkthrough actually opened successfully.
		await context.globalState.update(WELCOME_SHOWN_KEY, true);
	} catch {
		// Leave the flag unset so the walkthrough can be retried on next activation.
	}
}
