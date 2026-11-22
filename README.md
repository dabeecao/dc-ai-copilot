<h1 align="center">DC AI for VS Code Copilot Chat</h1>

<p align="center">
  <!-- marketplace-readme:remove-start -->
  <a href="https://dc-ai.dabeecao.org"><img src="https://img.shields.io/badge/DC%20AI-VS%20Code-007ACC?logo=visualstudiocode&logoColor=white&style=for-the-badge" alt="DC AI for VS Code"></a>
  <br/>
  <!-- marketplace-readme:remove-end -->
</p>



**Pick DC AI models directly from the Copilot Chat model picker with dynamic model fetching, default endpoint `https://dc-ai.dabeecao.org/v1`, and per-model Vision Proxy configuration.**

## Why DC AI for VS Code?

- **Don't replace Copilot — power it up.** Plugs directly into VS Code Copilot Chat's native model selector.
- **Default Endpoint**: Pre-configured to `https://dc-ai.dabeecao.org/v1`.
- **Dynamic Model Fetching**: Automatically fetches available models from the DC AI `/v1/models` endpoint using your API key.
- **Per-Model Vision Proxy**: Assign Vision Proxy to specific user-selected models so image attachments are transparently described and forwarded.
- **Agent mode, tool calling, instructions, MCP, skills — all inherited.** Use Copilot's full agent stack on top of DC AI models.
- **BYOK (Bring Your Own Key)**: Stored in VS Code SecretStorage (OS keychain).

## Features

### Dynamic Model Fetching
Automatically queries `https://dc-ai.dabeecao.org/v1/models` to register available DC AI models. Use the **DC AI: Fetch / Refresh Models** command or setting link to update the model list at any time.

### Per-Model Vision Proxy
Assign Vision Proxy to specifically selected models (`dc-ai-copilot.visionProxy.enabledModels`). Images attached to chat requests for selected models are processed through the Vision Proxy to generate text descriptions before reaching the model. Configure directly in the **DC AI: Configure Vision Proxy** panel or via **DC AI: Assign Vision Proxy to Models**.

### Thinking Mode & Reasoning Support
Supports model-specific reasoning effort levels (`minimal`, `none`, `low`, `medium`, `high`, `xhigh`, `max`) where supported. Lower effort generally prioritizes speed; higher effort prioritizes reasoning quality. Claude 4.6+ uses adaptive thinking with `output_config.effort`, while older Claude 4/4.5 models use bounded manual thinking budgets.

### Inherits Every Copilot Capability
- **Agent mode** — multi-step autonomous coding
- **Tool calling** — workspace edits, terminal execution, search, Git
- **Instructions & skills** — works seamlessly with `.instructions.md`, `AGENTS.md`, and custom skills

## Getting Started

1. Run **DC AI: Set API Key** from the Command Palette (`Cmd+Shift+P` / `Ctrl+Shift+P`).
2. Paste your DC AI API key/token.
3. Run **DC AI: Fetch / Refresh Models** (or open Copilot Chat model picker to automatically load models).
4. (Optional) Run **DC AI: Configure Vision Proxy** to set up vision models and select which models use Vision Proxy.

## Configuration

| Setting | Default | Description |
|---|---|---|
| `dc-ai-copilot.baseUrl` | `https://dc-ai.dabeecao.org/v1` | DC AI API base URL. |
| `dc-ai-copilot.visionProxy.enabledModels` | `[]` *(none)* | List of model IDs that route image attachments through Vision Proxy; unlisted models use native image input. Use `*` for all models. |
| `dc-ai-copilot.visionModel` | *(auto)* | Vision model used by the Vision Proxy when auto-detection is unavailable. Managed via **Configure Vision Proxy**. |
| `dc-ai-copilot.maxTokens` | `0` | Max output tokens per request (`0` = no limit). |
| `dc-ai-copilot.modelIdOverrides` | `{}` | Map of VS Code model ID → API model ID sent to the endpoint (e.g. for third-party API proxies). |
| `dc-ai-copilot.debugMode` | `minimal` | Diagnostic log level (`minimal`, `metadata`, `verbose`). |
| `dc-ai-copilot.language` | `auto` | Extension display language (`auto`, `en`, `vi`). |

> **Note:** The extension is the standalone **DC AI** provider (`dc-ai-copilot`). Legacy `deepseek-copilot.*` settings and commands are no longer read or registered. If you previously used the old **DeepSeek Copilot** extension, migrate your settings and API key (stored in VS Code's keychain via SecretStorage) to the `dc-ai-copilot.*` namespace.

## Commands

- `DC AI: Set API Key` (`dc-ai-copilot.setApiKey`)
- `DC AI: Clear API Key` (`dc-ai-copilot.clearApiKey`)
- `DC AI: Fetch / Refresh Models` (`dc-ai-copilot.fetchModels`)
- `DC AI: Configure Vision Proxy` (`dc-ai-copilot.setVisionModel`)
- `DC AI: Assign Vision Proxy to Models` (`dc-ai-copilot.setVisionProxyForModels`)
- `DC AI: Open Settings` (`dc-ai-copilot.openSettings`)

## License

MIT
