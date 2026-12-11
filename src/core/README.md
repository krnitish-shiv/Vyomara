# core (layer 0)

Pure helpers with no Node APIs, safe for the renderer: `text/` (bounds, diff, text replace, HTML text, RSS, links, `vetted-stream` for check-before-speak), `hinglish/` (fuzzy matching, Devanagari for TTS), `persona.ts`, and `contracts/` (tool failure, schema, connector ports, approvals, diagnostic events that lower layers share).

- Must not import any other module.
