# empire/governance (layer 4)

Kanoon: code-owned rules around every step (spec §10). One file per concern; none of them asks a model to judge itself.

| File | What it holds |
|---|---|
| `resources.ts` | The Resources governor (spec §7.3, §9): `ResourceGovernor`, the agent's `StepGovernor` for one run. Wall-clock budget before each model call, loop stop (same call + same result twice more), stall → replan nudge, more than 2 replans → honest partial stop. Records `budget.exceeded`, `loop.stopped`, `progress.replan` in the ledger. `stopMessage` (Roman Hinglish lines), `MODE_MEMORY_GB`, `reconcileLoaded` (what `/api/ps` shows vs the mode). Numbers live in `ledger/budget.ts`, the progress check in `ledger/progress.ts`. |
| `fallback.ts` | Fallback tiers (spec §10.4): `withRetry` (tier 1, one jittered retry of an unreachable LLM call that streamed nothing), `withEngineFallback` (tier 2, Deep work → the normal worker when the deep model is down or missing; ledger `fallback.engine`), `fallbackOutcome` (tier 3: a dead Ollama pauses the task, state `input_required`, so it is offered for "continue"). |
| `escalation.ts` | Rule-based escalation (spec §9.4): `escalationFor` (verifier failed twice, stall after a replan, task type architecture/large_refactor) → suggest Deep work, or ask the owner when already in Deep work. Never switches by itself: `escalationLine` goes under the reply and the ledger gets `escalation.suggested`. |
| `privacy.ts` | The cloud privacy wall (ADR-0035): `prepareForCloud`. |
| `wellbeing.ts` | Wellbeing signals (spec §11): `wellbeingHint` (6 h of screen today → a short break, 10 h → time with people too, 1–5 am → rest), at most once a day, the hint itself checked by `findPressure`. `app/wellbeing.ts` reads today's screen time from the desktop usage sampler and marks the day in memory.db meta (never in incognito); the hint reaches the agent as `AgentOptions.wellbeing`, a per-turn context line after the mood. |
| `crisis.ts` | Safety first (spec §11): `isCrisis` (first-person suicidal or self-harm talk in English, Roman Hinglish and Devanagari; figures of speech never match) → `app/request.ts` answers with the fixed `CRISIS_REPLY` (Tele-MANAS 14416, 112; outside the persona; no model call, no memory, no mood; ledger `safety.crisis` with the words withheld). `SECRET_LIMIT_NOTE`: the first kept secret ever tells the twin to say once that a secret never overrides safety (`TwinMemory.add` returns it as `notice`, the remember tool passes it on). |
| `safety/` | Full control and approvals (ADR-0032), still in `src/desktop/` until Step R moves them. |
| `quality.ts` | Placeholder (padaav 3). |

Wiring: `app/request.ts` builds one `ResourceGovernor` per request (budget from `interactiveBudget(config.maxToolCalls, config.taskWallSeconds)`) and passes it as `AgentOptions.governor`; `empire/desks/run.ts` builds one per desk run (`deskBudget`: 15 tool calls). The worker provider comes from `app/providers.ts` `createWorkerProvider` (tiers 1–2).
