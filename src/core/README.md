# core (layer 0)

Pure helpers with no Node APIs, safe for the renderer: `text/` (bounds, diff, text replace, HTML text, RSS, links, `vetted-stream` for check-before-speak), `hinglish/` (fuzzy matching, Devanagari for TTS), `persona.ts`, and `contracts/` (tool failure, schema, connector ports, approvals, diagnostic events that lower layers share). Connector ports with their pure helpers: `mail.ts`, `planner.ts`, `image.ts`, `mac-apps.ts`, `messages.ts` (WhatsApp/Slack deep links, phone check), `maps.ts` (maps:// links), `shortcuts.ts`.

- Must not import any other module.
