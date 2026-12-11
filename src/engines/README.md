# engines (layer 1)

The models Vyomara runs on.

- `llm/`: the `ModelProvider` port (`provider.ts`), the Ollama engine (`ollama/client.ts`, `models.ts` for list/show/pull/delete, `wire.ts`, `stream.ts`), the OpenAI-compatible cloud engine (`openai-compat.ts`, used only by the opt-in cloud helper of ADR-0035: bounded bodies, key only in the header, 429 → `quota`, 5xx/`upstream_capacity` → `unavailable` so the breaker trips; its errors use `ProviderError(code, 'cloud')`, so they say "cloud model", not "Ollama") and a placeholder. Import only `llm/index.ts`.
- `stt/`: speech-to-text (whisper server, local whisper, the Hinglish model).
- `tts/`: text-to-speech (macOS `say`, natural voices: Maya, Kokoro).

May import layers 0–1. `llm` takes the `ModelToolDefinition` type from `core/contracts/tool.ts`.
- `breaker.ts`: circuit breakers per engine (`withBreaker`, `breakerFor`, `breakerStates` for the Saltanat page).
- `image.ts`: the image engine (spec §9.2 "Image job"): `MfluxImageEngine` and `ExclusiveImageJobs` (one at a time, memory freed before, restored after). Off unless `VYOM_IMAGE_ENGINE=mflux`.
- `embed.ts`: the embedder (spec §9.1): `OllamaEmbedder` (`/api/embed`, `keep_alive` 2m, cut to 512 dimensions and L2-normalised), `normalize`, `cosine`. Model `config.embedModel` (default `qwen3-embedding:0.6b`).
- `talker.ts`: the fast talker (ADR-0034).
- `modes.ts`: work modes (spec §9.2): `normal` (Voice + work, today's worker and context, plus the talker) and `deep` (Deep work: `config.deepModel`, default `vyom-deep`, pinned `DEEP_NUM_CTX` 16384, no talker). `withMode(config)` is the one place a config becomes the mode's config (requests, priming, warm-up, quit). `switchModels` unloads what the new mode does not use and loads exactly one worker; a missing model refuses the switch.
- `residency.ts`: what Ollama has loaded (`/api/ps`).

Modelfiles with pinned contexts live in `scripts/modelfiles/` (`pnpm setup:modelfiles`).
