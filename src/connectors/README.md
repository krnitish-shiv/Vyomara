# connectors (layer 1)

How Vyomara reaches the outside world: `mac/` (app launcher, system control, usage sampler, `planner.ts` for Calendar and Reminders, `mail.ts` for Mail.app inbox, reading, and drafts; nothing here sends mail), `chrome.ts` (browser automation), `vscode/` (diff view), `mcp/` (MCP server client), `web/` (HTTP client with private-host blocking), `shell/` (command runner).

- May import layers 0–1. Today they still take port types and `ToolFailure` from `tools` (allow-listed); those move to a lower layer before R9.
