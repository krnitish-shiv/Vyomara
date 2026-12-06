# ADR-0038: Knowledge index and exclusive heavy engines (spec §4.3, §9)

- **Status:** Accepted; both off by default
- **Date:** 2026-12-06

## Context

Full-text search misses memories phrased differently from the request ("train" vs "railway"). Embeddings fix that but need a model (Qwen3-Embedding 0.6B, ~0.8 GB). Images need far more (6–12 GB). On a 24 GB Mac the worker, talker, STT and TTS already use most of the memory, so extra engines must be on demand and must never stall a reply.

## Decision

1. **Knowledge index, off until pulled.** `VYOM_EMBEDDINGS=on` (`VYOM_EMBED_MODEL`, default `qwen3-embedding:0.6b`). Vectors (512-d, unit length) live in `memory.db` (`memory_vec`); a scheduler job embeds new items in idle time; forget and edit drop the vector. A request's embedding gets at most 800 ms and its own breaker; anything slower or failing means FTS-only retrieval for that turn. The vector list joins FTS through RRF without changing the scoring. **The SQL access rule runs before any vector comparison**, so similarity can never reach the other twin's vault. Brute-force cosine in JS for now; sqlite-vec can replace `nearest` later.
2. **Images as an exclusive job.** `VYOM_IMAGE_ENGINE=mflux` (`pip install mflux`) registers `make_image`; without it there is no image tool and the twins say they cannot make pictures. Each picture is approved, runs one at a time, and frees memory first (the talker is unloaded and warmed again after).
3. **Deep work is text-only** (spec §9.2): no live speech, no spoken lines, so the deep model keeps the memory.

## Consequences

- Retrieval quality improves only after the owner pulls the embedder; the first turn after idle often runs FTS-only while the embedder loads.
- `mflux` is a heavy Python install; the picture quality and speed are unmeasured.
