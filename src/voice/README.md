# voice (layer 2)

Conversation-by-voice logic. `shared/` is pure and renderer-safe: wake words and twin addressing (`wake.ts`), the phrase detector, turn-taking, the clause stream for speaking while generating, and spoken acknowledgements.

- May import: layers 0–1. The renderer may import `voice/shared/` only.
- `speech-queue.ts` (ordered speaking) and `self-echo.ts` (ignore our own voice) are main-process only.
