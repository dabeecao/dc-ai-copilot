const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const vscode = require('vscode');

const id = 'dc-host-test';
const requests = [];
const png =
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function gateway(req, res) {
	if (req.url === '/v1/models') {
		res.setHeader('Content-Type', 'application/json');
		res.end(
			JSON.stringify({
				data: [
					{ id, supports_tools: true, modalities: { input: ['text', 'image'], output: ['text'] } },
				],
			}),
		);
		return;
	}
	if (req.url !== '/v1/chat/completions' || req.headers.authorization !== 'Bearer host-test') {
		res.writeHead(400).end();
		return;
	}
	let body = '';
	for await (const chunk of req) body += chunk;
	requests.push(JSON.parse(body));
	res.writeHead(200, { 'Content-Type': 'text/event-stream' });
	const send = (delta, finish_reason = null) =>
		res.write('data:' + JSON.stringify({ choices: [{ delta, finish_reason }] }) + '\n\n');
	if (requests.length === 1) {
		send({
			tool_calls: [{ index: 0, id: 'call_1', function: { name: 'lookup', arguments: '{"q":' } }],
		});
		send({ tool_calls: [{ index: 0, function: { arguments: '"test"}' } }] }, 'tool_calls');
	} else if (requests.length === 3) {
		send({
			tool_calls: [{ index: 0, id: 'truncated', function: { name: 'lookup', arguments: '{"q":' } }],
		});
		res.end();
		return;
	} else if (requests.length === 4) {
		res.end('data: {"error":{"message":"mock gateway failure"}}\n\n');
		return;
	} else {
		send({ reasoning_content: 'reasoning' });
		send({ content: 'Xin ' });
		send({ content: 'chào' }, 'stop');
		res.write(
			'data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":3,"total_tokens":15,"prompt_tokens_details":{"cached_tokens":4}}}\n\n',
		);
	}
	res.end('data: [DONE]\n\n');
}

exports.run = async function run() {
	const extension = vscode.extensions.getExtension('dabeecao.dc-ai-copilot');
	assert.ok(extension);
	const report = path.join(extension.extensionPath, 'result.json');
	const server = http.createServer(gateway);
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	try {
		await vscode.workspace
			.getConfiguration('dc-ai-copilot')
			.update(
				'baseUrl',
				'http://127.0.0.1:' + server.address().port + '/v1',
				vscode.ConfigurationTarget.Global,
			);
		await extension.activate();
		await vscode.commands.executeCommand('dc-ai-copilot.fetchModels');
		let model;
		for (let i = 0; i < 50 && !model; i++) {
			[model] = await vscode.lm.selectChatModels({ vendor: 'dc-ai', id });
			if (!model) await delay(100);
		}
		assert.ok(model, 'VS Code did not expose the gateway model');
		assert.ok((await model.countTokens('test')) > 0);
		const messages = [
			vscode.LanguageModelChatMessage.User([
				new vscode.LanguageModelTextPart('lookup'),
				vscode.LanguageModelDataPart.image(Buffer.from(png, 'base64'), 'image/png'),
			]),
		];
		const tools = [
			{
				name: 'lookup',
				description: 'Test lookup',
				inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
			},
		];
		const first = await model.sendRequest(messages, {
			tools,
			toolMode: vscode.LanguageModelChatToolMode.Required,
		});
		const parts = await Array.fromAsync(first.stream);
		const call = parts.find((part) => part instanceof vscode.LanguageModelToolCallPart);
		assert.equal(requests[0].tool_choice, 'required');
		assert.match(
			requests[0].messages.at(-1).content[1].image_url.url,
			/^data:image\/[a-z]+;base64,.+/u,
		);
		assert.equal(call?.name, 'lookup');
		assert.equal(call.callId, 'call_1');
		assert.deepEqual(call.input, { q: 'test' });
		messages.push(
			vscode.LanguageModelChatMessage.Assistant([call]),
			vscode.LanguageModelChatMessage.User([
				new vscode.LanguageModelToolResultPart(call.callId, [
					new vscode.LanguageModelTextPart('result'),
				]),
			]),
		);
		const second = await model.sendRequest(messages, { tools });
		const reply = await Array.fromAsync(second.stream);
		assert.equal(requests[1].tool_choice, 'auto');
		assert.equal(requests[1].messages.at(-1).tool_call_id, call.callId);
		assert.equal(requests[1].messages.at(-1).content, 'result');
		assert.equal(
			reply
				.filter((p) => p instanceof vscode.LanguageModelTextPart)
				.map((p) => p.value)
				.join(''),
			'Xin chào',
		);
		const usage = reply.find((part) => part.mimeType === 'usage');
		assert.equal(
			JSON.parse(new TextDecoder().decode(usage.data)).prompt_tokens_details.cached_tokens,
			4,
		);
		if (typeof vscode.LanguageModelThinkingPart === 'function') {
			assert.ok(reply.some((part) => part instanceof vscode.LanguageModelThinkingPart));
		}
		for (const expected of [/tool call/i, /mock gateway failure/i]) {
			const received = [];
			await assert.rejects(async () => {
				const response = await model.sendRequest(
					[vscode.LanguageModelChatMessage.User('error case')],
					{ tools },
				);
				for await (const part of response.stream) received.push(part);
			}, expected);
			assert.ok(!received.some((part) => part instanceof vscode.LanguageModelToolCallPart));
		}
		const key = 'chat.agentHost.copilot.modelCapabilityOverrides';
		const supportsOverrides = Boolean(vscode.workspace.getConfiguration().inspect(key));
		assert.ok((await vscode.commands.getCommands()).includes('dc-ai-copilot.fixToolSearch'));
		await vscode.commands.executeCommand('dc-ai-copilot.openSettings');
		if (supportsOverrides) {
			const flag = 'dc-ai-copilot.advanced.toolSearchWorkaround';
			const config = () => vscode.workspace.getConfiguration();
			assert.equal(config().get(flag), false);
			const read = () => config().get(key)?.['dc-ai/' + id]?.excludedTools;
			for (const enabled of [true, false]) {
				await config().update(flag, enabled, vscode.ConfigurationTarget.Global);
				for (let i = 0; i < 60 && Boolean(read()) !== enabled; i++) await delay(50);
				assert.deepEqual(read(), enabled ? ['custom:toolSearch'] : undefined);
				assert.equal(config().get(key)?.['*'], undefined);
			}
		}
		const copilot = vscode.extensions.getExtension('github.copilot-chat');
		fs.writeFileSync(
			report,
			JSON.stringify({
				vscode: vscode.version,
				copilot: copilot?.packageJSON.version,
				active: copilot?.isActive,
				requests: requests.length,
				supportsOverrides,
				parts: reply.map((p) => p.mimeType || p.constructor.name),
			}),
		);
	} catch (error) {
		fs.writeFileSync(
			report,
			JSON.stringify({
				error: error?.stack || require('node:util').inspect(error),
				requests: requests.length,
			}),
		);
		throw error;
	} finally {
		server.close();
		server.closeAllConnections();
	}
};
