# Changelog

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
