# Internals

On Windows, the launcher searches PATH for `claude.exe`, then resolves the official global npm package behind a `claude.cmd` shim. It invokes the binary or Node entry point directly so shell metacharacters in paths and arguments stay literal. On macOS and Linux it launches `claude` through PATH.

Endpoint, authentication, and context overrides are confined to the child environment. The launcher drops inherited Anthropic API keys, custom auth headers, and cloud-provider selectors when building that environment. The optional MCP file is handed to Claude Code for parsing and startup.

Claude Code requests other models through aliases, for example when a subagent asks for `haiku`. `lib/environment.js` points every alias variable at the selected model so these requests stay on the configured server.

`normalizeSystem` moves system messages that precede the first turn into the system prompt. Later ones become `<system-reminder>` text in the adjacent user turn, after any tool results. Their position does not change between requests, which lets the server reuse its prompt cache. Moving them all to the front, as version 0.5.0 did in the offline packages, changed the start of the prompt with every new reminder. See the [measurement](../tests/reports/2026-12-22-easy-setup.md).

The relay keeps the configured token and forwards it unchanged. It requires a bearer header, which stops web pages from using the port. `CLAUDING_RELAY_URL` lets a session started inside another Clauding session ignore the inherited address.

Endpoint conflicts are checked before child creation. Shutdown handlers stay installed until the child exits and are removed along with the escalation timer on either exit or a spawn error.
