# Changelog

## 0.1.6

- Remove the Copilot CLI tool search workaround, its command, sidebar toggle and per-model settings. VS Code 1.151.0 and later handle tool search directly.
- If you enabled the workaround, turn it off before upgrading and start a new Copilot CLI session. See the README for cleanup instructions if you already upgraded.

## 0.1.5

- Add a reversible Copilot CLI `tool_search` workaround under Advanced in the sidebar and extension settings. It defaults to off and includes a command to select affected models.
- Fix Open Extension Settings in the sidebar and the model picker management command.
- Respect required tool calls in Copilot and validate the full set of tool calls before reporting it. Surface incomplete arguments and gateway errors in chat.
- Handle split UTF-8, mixed-case thinking tags, multiline SSE and cancellation during retries. Report cached token usage and calibrate token estimates per model.
- Cancel outdated model refreshes and scope the cached model list to the gateway and API key. A previous unscoped list is refreshed on first use.
- Restore saved Vision Proxy selections, avoid proxy recursion and retain image descriptions when the host replays the response metadata.
- Run with the stable VS Code provider API and use thinking parts only when available. Add an isolated Extension Host test and type-check the full test suite in CI.

## 0.1.4

### Improvements

- **Direct DC AI Gateway model metadata** — reads `supports_thinking`, `supports_tools`, `max_output_tokens`, `modalities`, `supported_endpoints`, and `pricing.cache_read` straight from DC AI Gateway's `/v1/models` response.
- **Removed `models.dev` dependency** — dropped external `https://models.dev/api.json` fetching/caching, the `dc-ai-copilot.useModelsDev` setting, and the corresponding sidebar toggle.

## 0.1.3

### Improvements

- **GitHub Releases update checker** — added `src/client/updates.ts` to query `dabeecao/dc-ai-copilot` latest releases with a 30-minute in-memory cache and strict HTTPS GitHub URL validation.
- **`DC AI: Check for Updates` command** — added `dc-ai-copilot.checkForUpdates` to the Command Palette with release/VSIX quick-action links.
- **Sidebar Control Panel Updates section** — auto-checks on open and adds an **Updates** card with current version badge, **Check for Updates**, **Open Release**, and **Download VSIX** buttons (with matching 12×12 icons) in both English and Vietnamese.

## 0.1.2

### Security

- **URL & SSRF validation** — added `validateBaseUrl` and `safeFetch` for gateway and `models.dev` requests: enforces `https` for public hosts, blocks embedded URL credentials, rejects loopback/private literals unless `dc-ai-copilot.allowPrivateBaseUrl` is enabled, and revalidates redirects hop by hop.
- **Removed legacy DeepSeek host constant** — removed stale `OFFICIAL_DC_AI_API_HOST = 'api.deepseek.com'` from `src/endpoint.ts`.

### Model capabilities & improvements

- **`models.dev` enrichment** — fetches and caches `https://models.dev/api.json` (6-hour TTL with ETag) to enrich context/output limits, vision support, and reasoning metadata (toggleable via `dc-ai-copilot.useModelsDev`).
- **Aligned per-family reasoning ladders** — synced effort ladders across DeepSeek, OpenAI, Google Gemini (per-model, including `xhigh` on `gemini-4-neon` and `gemini-4-hydrogen`), Anthropic Claude (4.6+ adaptive vs 4.0–4.5 manual budgets), xAI Grok (4.6+ `xhigh`), and Zhipu GLM.
- **Unified README** — documented all configuration flags, commands, security defaults, and cross-links across `dsh-dc-ai-api`, `dc-ai-copilot`, and `agy-dc-ai`.

## 0.1.1

### Bug fixes

- **Correct context size in the Copilot model picker** — the gateway's `context_length` (a total window) was assigned straight to `maxInputTokens`, so VS Code rendered `maxInputTokens + maxOutputTokens` and inflated every model: `1.1M` for a `1M` model, `1M` for `grok-4.7` (really 500K), and `2M` for `deepseek-v4.1-flash-uncensored` (really 1M). Because Copilot derives its prompt budget from that same sum, long conversations could overflow the real limit and the context-usage ring under-reported usage. A shared `splitContextWindow` helper now keeps the pair summing to the true window for both dynamic and built-in models.
- **Unusual output caps are clamped** — models declaring an output cap at or near the whole window (`grok-4.7`: 500000/500000, `mistral-small-latest`: 256000/262144) no longer starve the prompt budget.
- **Consistent fallback window** — unknown models now fall back to 262144 tokens, matching the `dsh-dc-ai-api` gateway plugin, instead of 128000.
- **Built-in model registry** — the 19 bundled models carried the same inflated pairs (`claude-opus-4-6` showed 328K, `deepseek-v4-flash` showed 1.3M); they now report their real windows.

### Improvements

- **Sidebar button icons** — all 12 control-panel buttons now have an icon (key, clear, save, reset, refresh, logs, dumps, vision, walkthrough, settings). Labels were moved into dedicated spans so changing the display language no longer wipes the icon.

### Notes

- Requires VS Code **1.146** or newer and Node.js **24** or newer for development.
- The packaged `.vsix` is attached to this release and also uploaded as a workflow artifact.

## 0.1.0

First public release of **DC AI for VS Code Copilot Chat**.

### Highlights

- **Native Copilot Chat provider** — DC AI models appear directly in the GitHub Copilot Chat model picker via `vscode.lm.registerLanguageModelChatProvider`.
- **Dynamic model discovery** — fetches `GET /v1/models` and filters out non-chat models (embeddings, rerankers, moderation, image/audio generation).
- **Sidebar control panel** — manage API key, base URL, model fetching, debug mode and vision proxy from the Activity Bar.
- **Vision support** — Vision Proxy (image → text description) or native base64 `image_url` passthrough for vision-capable models.
- **Thinking mode & reasoning effort** — per-model effort ladders (`minimal`/`none`/`low`/`medium`/`high`/`xhigh`/`max`), with vendor-specific request formats for DeepSeek, OpenAI, Gemini, Claude, Mistral, Grok, GLM and Qwen.
- **Agent, MCP & tool calling** — full OpenAI/DeepSeek JSON-native tool calling, compatible with Agent Mode, MCP tools and Copilot Skills, with a 128-tool safety cap.
- **Quota dashboard** — subscription limits, balance, plan and usage cost rendered from the gateway contract.
- **Secure BYOK** — API keys stored in the OS keychain via `SecretStorage`.
- **Bilingual UI** — English and Vietnamese.

### Notes

- Requires VS Code **1.146** or newer and Node.js **24** or newer for development.
- The packaged `.vsix` is attached to this release and also uploaded as a workflow artifact.
