# shared (layer 0, legacy)

Pure, renderer-safe helpers: text, diff, HTML, RSS, links, Hinglish matching, persona, and the shared voice logic (wake, phrases, turn-taking, clause stream, acknowledgement).

- Must not import any other module (`acknowledgement.ts → agent` is allow-listed until R2).
- Step R2 moves text helpers to `core/` and voice logic to `voice/shared/`.
