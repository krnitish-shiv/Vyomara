# engines (layer 1)

The models Vyomara runs on.

- `llm/`: the `ModelProvider` port (`provider.ts`), the Ollama engine (`ollama/client.ts`, `wire.ts`, `stream.ts`), the OpenAI-compatible cloud engine (`openai-compat.ts`, used only by the opt-in cloud helper of ADR-0035: bounded bodies, key only in the header, 429 → `quota`, 5xx/`upstream_capacity` → `unavailable` so the breaker trips; its errors use `ProviderError(code, 'cloud')`, so they say "cloud model", not "Ollama") and a placeholder. Import only `llm/index.ts`.
- `stt/`: speech-to-text (whisper server, local whisper, the Hinglish model).
- `tts/`: text-to-speech (macOS `say`, natural voices: Maya, Kokoro).

May import layers 0–1. `llm` still imports the `ModelToolDefinition` type from `tools` (allow-listed until that type moves to `core`).
Padaav 0 adds `talker.ts`, `modes.ts`, `breaker.ts`.
