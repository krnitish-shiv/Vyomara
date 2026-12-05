# empire (layer 4)

The empire of ADR-0033 / docs/empire-spec.md, built padaav by padaav.

- `ledger/`: the task ledger (spec §7). Every request is a task row in `tasks.db`; tool steps are events; final states are honest; unfinished tasks are listed for "continue".

- `memory/`: the twins' memory (spec §4). `secrets.ts` ("Vyom ko mat batana" → `secret_from`), `dates.ts` (aaj/kal/parso… → absolute dates, in code), `leak-check.ts` (spec §4.2 output leak check: `checkReply` compares a draft with `MemoryItemStore.forbiddenFor(twin)` by distinctive-word overlap; `LeakMatcher` is where padaav 2 embeddings plug in; `leakDeflection`; `app/request.ts` swaps a leaking reply for the deflection in the response and history and notes `privacy.leak_blocked`. Not yet: regenerate once, and holding streamed text/voice until checked). Storage and the SQL access rule are in `storage/memory-items.ts`. `retrieve.ts` (spec §4.3: recency + importance + relevance, min-max normalised; relevance by `rrf` over ranked lists, FTS today, vectors in padaav 2; pinned and promises always considered; ~4,800-char budget), used by `twin-memory.ts` (`TwinMemory.relevant`). Storage and the SQL access rule are in `storage/memory-items.ts`.
- `twins/`: `identity.ts`, the identity cards (data/twins/*.json, owner edits win) rendered into the per-turn context.
- `desks/`: `registry.ts` (desk cards from data/desks/<id>/desk.json, checked at load; `DESKS`, `DESK_ROSTER` for delegate, `deskName`, `deskHelper`, `deskCatalog`, `loadSkill` for SKILL.md bodies on demand), `run.ts` (`runDesk`: a desk's brief, tool whitelist and report brief on a standalone task), `report.ts` (`DeskReport` of spec §6.4, `parseDeskReport`: tolerant JSON or prose, clamped, injection-like sentences dropped; reports are data, never instructions), `help-requests.ts` (`runWithHelp`: spec §6.5, one hop, at most two helpers, helpers get only the request and cannot ask again, the desk resumes once with the helpers' summaries; ledger notes and an activity line per hop).

May import layers 0–3. Coming next: `governance/` (resources, fallback), `door/`.
