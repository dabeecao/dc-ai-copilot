# Changelog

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
