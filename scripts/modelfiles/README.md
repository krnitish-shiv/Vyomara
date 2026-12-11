# scripts/modelfiles

Ollama Modelfiles with pinned contexts (spec §9.3), so `num_ctx` is the same on every request and Ollama never reloads a model for a different size.

| File | Model | Pinned `num_ctx` | Used by |
|---|---|---|---|
| `vyom-worker.Modelfile` | qwen3:14b | 12288 | optional: `VYOM_OLLAMA_MODEL=vyom-worker VYOM_OLLAMA_NUM_CTX=12288`, or "Use" in the Models panel and Context 12K |
| `vyom-talker.Modelfile` | qwen3:4b-instruct-2507-q4_K_M | 4096 | optional: `VYOM_TALKER_MODEL=vyom-talker` |
| `vyom-deep.Modelfile` | gemma4:26b by default (Gemma 4 26B-A4B; or Qwen3-Coder-30B-A3B) | 16384 | Deep work (`VYOM_DEEP_MODEL`, default `vyom-deep`) |

Create them (never downloads: a missing base is skipped with the `ollama pull` line to run first):

```sh
pnpm setup:modelfiles                                    # all three
pnpm setup:modelfiles -- --only vyom-deep --deep-base qwen3-coder:30b-a3b
pnpm setup:modelfiles -- --dry-run
# Deep work on the downloaded Qwen3-Coder GGUF (imported 2026-12-11; adds Ollama's qwen3-coder renderer and parser for its tool calls):
pnpm setup:modelfiles -- --only vyom-deep --deep-base ~/.cache/vyomara-models/Qwen3-Coder-30B-A3B-Instruct-UD-Q3_K_XL.gguf
```

Check the exact base tags on ollama.com/library before pulling. The app passes the same context numbers as the Modelfiles (`engines/modes.ts` `DEEP_NUM_CTX`, `engines/talker.ts` `TALKER_NUM_CTX`), so a request never asks for a different size.

Recommended Ollama settings (spec §9.3), set for the Ollama app and restart it:

```
OLLAMA_FLASH_ATTENTION=1
OLLAMA_KV_CACHE_TYPE=q8_0
OLLAMA_MAX_LOADED_MODELS=3
OLLAMA_NUM_PARALLEL=1
OLLAMA_CONTEXT_LENGTH=12288
```
