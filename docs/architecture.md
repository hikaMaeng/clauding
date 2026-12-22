# Architecture

The npm `bin` entry invokes Node.js. The launcher reads and validates the user's single config or model list, selects one model and a working directory, and starts Claude Code as a child process with the same terminal. It passes the model and optional MCP config as arguments, and the connection and credentials as environment variables.

Claude Code connects to a relay that the launcher opens on a random `127.0.0.1` port and closes when Claude Code exits. The relay (`lib/gateway.js`) forwards requests to the configured server and rewrites one thing: system messages placed after the first turn. Qwen chat templates reject those. The offline packages use the same file in a strict mode that accepts only LAN targets, the configured model, and the Messages paths.

Claude Code loads its own user and project settings. The model responds through the configured Messages API. Any MCP server is launched or connected by Claude Code using that server's own configuration.
