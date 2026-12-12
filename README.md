<h1 align="center">DC AI for VS Code Copilot Chat</h1>

<p align="center">
  <!-- marketplace-readme:remove-start -->
  <a href="https://dc-ai.dabeecao.org"><img src="https://img.shields.io/badge/DC%20AI-VS%20Code-007ACC?logo=visualstudiocode&logoColor=white&style=for-the-badge" alt="DC AI for VS Code"></a>
  <br/>
  <!-- marketplace-readme:remove-end -->
</p>

Integrates the **[DC AI Gateway](https://dc-ai.dabeecao.org)** (`https://dc-ai.dabeecao.org/v1`) directly into **VS Code GitHub Copilot Chat** as a native `LanguageModelChatProvider`. Fetches available models dynamically with gateway-supplied capabilities, modalities, pricing, and limits, derives per-family reasoning ladders, routes images through a per-model Vision Proxy when needed, and provides a Quota & Billing sidebar Control Panel.

---

## Why DC AI for VS Code?

- **Don't replace Copilot — power it up.** Plugs directly into VS Code Copilot Chat's native model selector.
- **Default Gateway**: Pre-configured to `https://dc-ai.dabeecao.org/v1` with URL & SSRF validation.
- **Dynamic Model Fetching**: Fetches `/v1/models` with your API key and reads context/output limits, modalities, tool support, pricing, and thinking flags directly from DC AI Gateway.
- **Per-Model Vision Proxy**: Assign Vision Proxy to specific user-selected models so image attachments are transparently described and forwarded.
- **Agent mode, tool calling, instructions, MCP, skills — all inherited.** Use Copilot's full agent stack on top of DC AI models.
- **BYOK (Bring Your Own Key)**: Stored in VS Code `SecretStorage` (OS keychain).

---

## Features

### Dynamic Model Fetching
Automatically queries `/v1/models` on the DC AI Gateway to register chat models (filtering out embedding, TTS, and standalone image models via IDs, `supported_endpoints`, and `modalities.output`) and maps token limits, vision support, tool calling, pricing, and reasoning support directly from the gateway response. Use **DC AI: Fetch / Refresh Models** or the **DC AI Control Panel** to refresh at any time.

### Wire Protocol (`openai-completions`)
The extension maps the [VS Code Language Model Chat Provider API](https://code.visualstudio.com/api/extension-guides/ai/language-model-chat-provider) to OpenAI Chat Completions (`/v1/chat/completions`). It forwards Copilot's automatic and required tool modes, validates tool arguments before reporting calls, and streams text and token usage. Thinking blocks are only sent when the host exposes a dedicated thinking part. Hosts without that feature still receive the final answer.

> Need `openai-responses`, `anthropic-messages`, or `google-generative-ai`? See **[dsh-dc-ai-api](https://github.com/dabeecao/dsh-dc-ai-api)** (DeepSeek Harness) or **[agy-dc-ai](https://github.com/dabeecao/agy-dc-ai)** (Google Antigravity).

### Per-Family Reasoning Ladders
Each model receives the vendor-documented thinking ladder and wire parameters:

| Family | Levels | Notes |
| --- | --- | --- |
| DeepSeek | `none` / `low` / `high` / `max` | Uses `thinking: {type}` and `reasoning_effort` |
| OpenAI (GPT, o-series) | `low` / `medium` / `high` / `xhigh` / `max` | Vendor reasoning effort scale |
| Google Gemini | per model: `low` / `medium` / `high`, plus `minimal` on Flash/Flash-Lite, `xhigh` on `gemini-4-neon` & `gemini-4-hydrogen`, `low` / `high` on `gemini-3-pro-preview` | Matches Google's per-model thinking guide |
| Anthropic Claude | `low` / `medium` / `high` / `xhigh` / `max` (`xhigh` on 4.7 / 5 / 5.5+; 4.6 stops at `max`) | 4.6+ uses adaptive thinking + `output_config.effort`; 4.0–4.5 uses bounded manual `budget_tokens` |
| xAI Grok | `low` / `medium` / `high` / `xhigh` (`xhigh` on 4.6+; 4.5 stops at `high`) | — |
| Zhipu GLM | `low` / `high` / `max` | — |
| Qwen & other reasoning models | single thinking toggle | — |

`none` (disabling thinking) is only exposed where the vendor documents an explicit disable switch.

### Per-Model Vision Proxy
Assign Vision Proxy to specific models (`dc-ai-copilot.visionProxy.enabledModels`). Images attached to chat requests for selected models are described via a vision-capable model (`dc-ai-copilot.visionModel`, or auto-detected) before reaching text-only models. Configure in **DC AI: Configure Vision Proxy** or **DC AI: Assign Vision Proxy to Models**.

### Quota & Billing Control Panel
Open **DC AI Settings** in the VS Code Activity Bar to view the **DC AI Control Panel** (bilingual EN/VI):
- Current window quota with live reset countdown, daily quota & usage rate, spendable balance, and recent window cost history (`/v1/dashboard/billing/subscription`, `/v1/usage`).
- Missing values render as `—` rather than fabricated zeros.
- Inline toggles for API key status, base URL, private URL opt-in, Vision Proxy, language, and GitHub Releases update checks.

### Security & URL Validation
- **Keychain storage:** API keys are saved in VS Code `SecretStorage`, never in workspace settings files, and masked in logs.
- **URL & SSRF guard:** `dc-ai-copilot.baseUrl` is validated before requests — `http(s)` only, no embedded credentials, `https` required for public hosts, loopback/private addresses blocked unless `dc-ai-copilot.allowPrivateBaseUrl` is enabled, and redirects revalidated hop by hop.

### Copilot integration

Available features depend on the VS Code host, Copilot setup and model capabilities.
- **Agent mode** — multi-step autonomous coding
- **Tool calling** — workspace edits, terminal execution, search, Git
- **Instructions & skills** — works seamlessly with `.instructions.md`, `AGENTS.md`, and custom skills

---

## Getting Started

1. Open **DC AI Control Panel** from the Activity Bar, or run **DC AI: Set API Key** (`Cmd+Shift+P` / `Ctrl+Shift+P`).
2. Paste your DC AI API key.
3. Run **DC AI: Fetch / Refresh Models** (or open the Copilot Chat model picker to load models automatically).
4. (Optional) Run **DC AI: Configure Vision Proxy** to select a vision model and assign Vision Proxy to text-only models.

---

## Configuration

| Setting | Default | Description |
| --- | --- | --- |
| `dc-ai-copilot.baseUrl` | `https://dc-ai.dabeecao.org/v1` | DC AI Gateway base URL. Must use `https` for public hosts. |
| `dc-ai-copilot.allowPrivateBaseUrl` | `false` | Allow loopback or private network gateway addresses (only enable if self-hosting). |
| `dc-ai-copilot.visionProxy.enabledModels` | `[]` *(none)* | Model IDs that route image attachments through Vision Proxy; unlisted models use native image input. Use `*` for all models. |
| `dc-ai-copilot.visionModel` | *(auto)* | Vision model used by the Vision Proxy when auto-detection is unavailable. |
| `dc-ai-copilot.maxTokens` | `0` | Max output tokens per request (`0` = provider default). |
| `dc-ai-copilot.modelIdOverrides` | `{}` | Map of VS Code model ID → API model ID sent to the endpoint. |
| `dc-ai-copilot.debugMode` | `minimal` | Diagnostic log level (`minimal`, `metadata`, `verbose`). |
| `dc-ai-copilot.language` | `auto` | Extension display language (`auto`, `en`, `vi`). |

> **Note:** Legacy `deepseek-copilot.*` settings and commands are no longer read or registered. If migrating from an older extension, re-save your settings and API key under `dc-ai-copilot.*`.

---

## Commands

- `DC AI: Open Sidebar Control Panel` (`dc-ai-copilot.focusSettingsView`)
- `DC AI: Set API Key` (`dc-ai-copilot.setApiKey`)
- `DC AI: Get API Key` (`dc-ai-copilot.getApiKey`)
- `DC AI: Clear API Key` (`dc-ai-copilot.clearApiKey`)
- `DC AI: Fix Copilot CLI tool_search Error` (`dc-ai-copilot.fixToolSearch`)
- `DC AI: Fetch / Refresh Models` (`dc-ai-copilot.fetchModels`)
- `DC AI: Configure Vision Proxy` (`dc-ai-copilot.setVisionModel`)
- `DC AI: Assign Vision Proxy to Models` (`dc-ai-copilot.setVisionProxyForModels`)
- `DC AI: Open Settings` (`dc-ai-copilot.openSettings`)
- `DC AI: Show Logs` (`dc-ai-copilot.showLogs`)
- `DC AI: Open Request Dumps Folder` (`dc-ai-copilot.openRequestDumpsFolder`)
- `DC AI: Check for Updates` (`dc-ai-copilot.checkForUpdates`)

---

## Copilot CLI reports `Unsupported tools[0] type 'tool_search'`

In VS Code 1.150, Copilot CLI can send a native tool search item that the Agent Host BYOK bridge rejects before DC AI receives the request. See [VS Code issue #353331](https://github.com/microsoft/vscode/issues/353331).

Open the DC AI Control Panel and turn on **Advanced → Copilot CLI tool_search workaround**. Start a new Copilot CLI session. The switch is off by default. **Open Extension Settings** opens the VS Code settings for this extension.

- `dc-ai-copilot.advanced.toolSearchWorkaround` temporarily excludes Search Tools in Copilot CLI. Sending other tools up front may use more context and reach tool-count limits.
- `dc-ai-copilot.advanced.toolSearchModels` selects DC AI model IDs without the vendor prefix. An empty list applies the workaround to all DC AI models. To select models and enable the workaround in one step, run **DC AI: Fix Copilot CLI tool_search Error**.
- After an upstream fix, turn off the switch and start a new session. Turn it off before uninstalling DC AI as well. The extension removes its own exclusions from `chat.agentHost.copilot.modelCapabilityOverrides` and preserves pre-existing entries. To undo pre-existing exclusions, remove `custom:toolSearch` from the affected model's `excludedTools` manually.
- If VS Code lacks per-model overrides, uncheck **Search Tools** in **Configure Tools** and start a new session.

## Development

```bash
npm run compile   # clean & build TypeScript
npm run typecheck # check the extension and tests
npm test          # run Vitest unit tests
npm run test:host # run an isolated VS Code Extension Host test
npm run lint      # run oxlint
npm run package   # build marketplace README & VSIX package
```

The host test uses a temporary profile, a local HTTP server and a fake API key. It checks model discovery, token counting, image input, a tool round trip, usage and two expected failure cases. Set `VSCODE_BIN` to the VS Code executable if needed. Set `VSCODE_COPILOT_PATH` to a local Copilot Chat extension directory to load it alongside DC AI and verify activation. The test uses `vscode.lm` and does not depend on a signed-in chat session.

---

## DC AI Plugins

All official plugins for the **[DC AI Gateway](https://dc-ai.dabeecao.org)** read model capabilities directly from the gateway's `/v1/models` catalog and share the same per-family reasoning ladders, quota & billing dashboard, and URL/SSRF validation defaults:

| Plugin | Client | Wire protocols | Highlights |
| --- | --- | --- | --- |
| **[dsh-dc-ai-api](https://github.com/dabeecao/dsh-dc-ai-api)** | DeepSeek Harness (DSH) | `openai-responses`, `openai-completions`, `anthropic-messages`, `google-generative-ai` | Native provider route, offline catalog snapshot, bilingual settings UI, GitHub update check |
| **dc-ai-copilot** *(this repo)* | VS Code Copilot Chat | `openai-completions` *(native Copilot Chat)* | Native Copilot model picker, per-model Vision Proxy, sidebar Control Panel, VS Code SecretStorage |
| **[agy-dc-ai](https://github.com/dabeecao/agy-dc-ai)** | Google Antigravity (App 2.0 / IDE / CLI) | `openai-responses`, `openai-completions`, `anthropic-messages`, `google-generative-ai` | Local loopback gateway (`127.0.0.1:24190`), DC AI Studio sidecar, read-only MCP server, Vision auto-route |

---

## License

[MIT](https://github.com/dabeecao/dc-ai-copilot/blob/main/LICENSE) © 2026 [dabeecao](https://github.com/dabeecao)
