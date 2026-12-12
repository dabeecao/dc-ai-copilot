// Run compiled code in a disposable VS Code profile with a local, deterministic gateway.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dc-ai-host-')));
const extension = path.join(tmp, 'extension');
const user = path.join(tmp, 'profile', 'User');
try {
	fs.mkdirSync(user, { recursive: true });
	fs.mkdirSync(extension);
	for (const name of [
		'package.json',
		'package.nls.json',
		'package.nls.vi.json',
		'out',
		'resources',
	]) {
		fs.cpSync(path.join(root, name), path.join(extension, name), { recursive: true });
	}
	// Never read or change the user's keychain, even on early startup.
	fs.writeFileSync(
		path.join(extension, 'out', 'auth.js'),
		`
		exports.AuthManager = class {
			async getApiKey() { return 'host-test'; }
			async hasApiKey() { return true; }
		};
	`,
	);
	fs.writeFileSync(
		path.join(user, 'settings.json'),
		JSON.stringify({
			'dc-ai-copilot.baseUrl': 'http://127.0.0.1:1/v1',
			'dc-ai-copilot.allowPrivateBaseUrl': true,
			'dc-ai-copilot.language': 'en',
			'telemetry.telemetryLevel': 'off',
			'update.mode': 'none',
			'extensions.autoUpdate': false,
			'workbench.startupEditor': 'none',
		}),
	);
	const suite = path.join(extension, 'suite.cjs');
	fs.copyFileSync(path.join(__dirname, 'suite.cjs'), suite);
	const macCode = '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
	const env = { ...process.env };
	delete env.ELECTRON_RUN_AS_NODE;
	delete env.VSCODE_IPC_HOOK_CLI;
	delete env.NODE_OPTIONS;
	const result = spawnSync(
		process.env.VSCODE_BIN || (fs.existsSync(macCode) ? macCode : 'code'),
		[
			'--new-window',
			...(process.platform === 'darwin' ? [] : ['--wait']),
			'--skip-welcome',
			'--skip-release-notes',
			'--disable-workspace-trust',
			'--log=error',
			'--user-data-dir=' + path.join(tmp, 'profile'),
			'--extensions-dir=' + path.join(tmp, 'extensions'),
			'--extensionDevelopmentPath=' + extension,
			...(process.env.VSCODE_COPILOT_PATH
				? ['--extensionDevelopmentPath=' + process.env.VSCODE_COPILOT_PATH]
				: []),
			'--extensionTestsPath=' + suite,
		],
		{ env, stdio: 'inherit', timeout: 60000 },
	);
	if (result.error) throw result.error;
	const report = path.join(extension, 'result.json');
	if (!fs.existsSync(report))
		throw new Error('VS Code did not run the test suite (exit ' + result.status + ')');
	const summary = JSON.parse(fs.readFileSync(report, 'utf8'));
	if (!summary.vscode || summary.requests !== 4 || !summary.parts?.length) {
		throw new Error('Incomplete Extension Host report: ' + JSON.stringify(summary));
	}
	if (process.env.VSCODE_COPILOT_PATH && !summary.active)
		throw new Error('Copilot did not activate');
	console.log('DC AI host tests passed', summary);
	process.exitCode = result.status ?? 1;
} finally {
	fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
}
