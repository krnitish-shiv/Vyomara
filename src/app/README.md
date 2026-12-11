# app (layer 5)

The request service shared by the CLI and the desktop. Other modules import only `application.ts` (re-exports).

- `request.ts`: `runRequest` (talker or worker, tools, ledger, saved history) and `primeModel`.
- `talker.ts`: ADR-0034 small-talk route. `providers.ts`: worker (with breaker) and talker engines; `createWorkerProvider` adds the spec §10.4 tiers (retry once; Deep work → normal worker).
- `modes.ts`: the mode switch (spec §9.2): `switchMode` (unload, one load, ledger task "Mode: …" with `mode.switched` / `mode.switch_failed`), `modeSwitchError`.
- Per request `request.ts` applies `withMode`, builds a `ResourceGovernor` (spec §7.3) for the agent, counts verifier failures for escalation (§9.4), and finishes the ledger as `paused` (resumable) after a governor stop or a dead Ollama.
- `knowledge.ts`: the knowledge index (spec §4.3), off unless `VYOM_EMBEDDINGS=on`: `queryVector` (the request's embedding, 800 ms at most, behind its own breaker; any failure means FTS-only retrieval) `indexMemories` (one batch of unembedded items, run by the `knowledge-index` job every 15 idle minutes), and `semanticLeaks` (spec §4.2 embedding similarity: after the string check passes, up to 8 reply sentences against the vectors of items kept from the twin, cosine ≥ 0.86 counts as a leak; `request.ts` then deflects like a string hit).
- `create-tools.ts`: the tool executor for a request. `ledger.ts`: task rows, unfinished tasks, close; `submitTask` / `cancelSubmittedTask` and `openLedger({ taskId })` for queued farmaans.
- `farmaan-line.ts`: `FarmaanLine`, the bounded FIFO of farmaans waiting behind the running one (ADR-0040, ≤ 5, `submitted` ledger rows; only the head starts; cancel never touches the running request).
- `skills.ts`: `createSkillsPort`, the port behind `learn_skill` / `open_skill` for the answering twin (taught skills in `<data dir>/skills`, built-in desk skills read-only).
- `twin-ask.ts`: the quiet ask between the twins.
- `twin-state.ts`: the evolving self and mood line for a turn (`turnTwinState`), the mood event after a reply (`requestMoodEvents`), and `addMoodEvent`, the one entry point for other jobs (diary, reflection) to move a twin's mood.
- `tracing.ts`: request traces (spec §13): `startTrace` (one per request, written to `traces.db` on finish), `recentTraces`, `readTrace`, `noteTraceLater` (the memory write's late span). `request.ts` wraps the worker and talker engines (`traceProvider`), the memory view (`traceMemory`), tool activity, ledger notes (`TaskLedger.observe`), desks, the explorer and `ask_twin` in it.
- `background-jobs.ts`: the scheduler's jobs (`nightly-life`: reflection, diary, fiction; `reflection-threshold`; `weekly-forget`; `weekly-drift`). Model steps only with `VYOM_NIGHTLY_MODEL=on` (`AppConfig.nightlyModel`); off by default.
- `sessions.ts`: saved conversations. `model-settings.ts`: model choices saved in the app.

May import everything below it (`empire`, `agent`, `tools`, `engines`, `storage`, …).
