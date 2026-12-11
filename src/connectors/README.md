# connectors (layer 1)

How Vyomara reaches the outside world: `mac/` (app launcher, system control, usage sampler, `planner.ts` for Calendar and Reminders, `mail.ts` for Mail.app inbox, reading, and drafts; nothing here sends mail; `messages.ts` for WhatsApp/Slack drafts opened by deep link, never sent; `maps.ts` for Apple Maps; `shortcuts.ts` for the `shortcuts` command; `process.ts`, the argv-only runner they share; `document-text.ts` for PDF text through PDFKit/JXA and Word/RTF/ODT through `textutil`, for the file knowledge index), `chrome.ts` (browser automation), `vscode/` (diff view), `mcp/` (MCP server client), `web/` (HTTP client with private-host blocking), `shell/` (command runner).

- May import layers 0–1. Today they still take port types and `ToolFailure` from `tools` (allow-listed); those move to a lower layer before R9.
