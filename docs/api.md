# CLI and configuration

| Command | Behavior |
| --- | --- |
| `clauding` | Open the current folder. |
| `clauding "<folder>"` | Open the specified folder. |
| `clauding --select-model <index\|model-id> [folder]` | Select a configured model by its 1-based index or unique model ID. |
| `clauding "<folder>" -- --version` | Forward Claude Code arguments for that folder. |
| `clauding --init` | Find a running server on this computer, choose a model, and create `~/.clauding/config.json` if absent. |
| `clauding --init <server-address> [model-id]` | Use that server. With a model ID, the config is saved even if the server is unreachable. |
| `clauding --add [server-address [model-id]]` | Append another connection, converting a single-object config to `models`. |
| `clauding /vscode [--select-model <index\|model-id>]` | Add ON/OFF controls to the installed official VS Code extension. |
| `clauding /vscode --off` | Restore the VS Code integration settings registered by Clauding. |
| `clauding --help` | Show launcher help. |
| `clauding -- --help` | Show Claude Code help. |

An initial argument without a leading hyphen is a folder. Use `./-name` (or `.\-name` on Windows) for a folder whose name starts with a hyphen. The Claude Code child process receives the remaining arguments.

Place `--select-model` before the folder and Claude Code arguments. A numeric selection is always a 1-based index. If several entries have the same model ID, use their indices. Arguments after `--` go directly to Claude Code.

| `config.json` key | Value |
| --- | --- |
| `baseUrl` | Required HTTP(S) API base URL, such as `http://127.0.0.1:1234`. A trailing `/v1` is accepted. |
| `model` | Required model ID served by that API. |
| `contextTokens` | Optional positive integer. Used for Claude Code's context estimate. |
| `authToken` | Optional bearer token. The default `lmstudio` value is suitable for an LM Studio endpoint with authentication disabled. |

Discovery reads `GET /v1/models` on ports 1234, 11434, 8000, 8080, and 18180 of `127.0.0.1` only. Embedding, speech, and reranking models are hidden. The context window is saved when the server reports it: LM Studio's loaded length, vLLM's `max_model_len`, or llama.cpp's `n_ctx`. In a terminal, `clauding` and `clauding /vscode` run the same discovery when no config exists. Scripts get an error instead.

The root object may instead contain `models`, a non-empty array of objects with the same keys above. Every entry is validated before selection. With one entry, Clauding starts it directly. Multiple entries prompt in a terminal, with Enter selecting the first entry. Non-interactive runs require `--select-model`. Invalid input, EOF, or Ctrl+C ends selection before Claude Code starts.

If `~/.clauding/mcp.json` exists, it is passed as a Claude Code `--mcp-config` file. Its top-level key is `mcpServers`.
