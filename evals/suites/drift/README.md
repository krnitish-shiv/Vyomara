# drift

Eval suite: identity drift (spec §12 persona drift, §14 phase 2 "weekly drift probes", phase 3 "30 days with no identity contradictions").

This suite runs inside the app, not from `pnpm`: the scheduler's `weekly-drift` job (`src/app/background-jobs.ts` → `src/empire/twins/drift.ts`) writes a JSON report under the data folder each week. The report holds check ids, pass/fail and counts or item ids, never memory text.

Checks per twin: the identity card is complete and an owner-edited card that fails validation is reported; the honesty rail is on the card; the twins stay tell-apart; and the twin's own writing (diary, reflections, fiction, said episodes, probe replies) has no Devanagari, no wrong-gender self-forms, never names itself as the other twin, never claims to be human, and has none of the no-pressure patterns (spec §11).

The model part (asking each twin probe questions) sits behind `DriftProber` and is off by default. Unit tests: `test/memory-forget-drift.test.ts`. The phase 3 gate (30 days of owner use without a contradiction) is read from these weekly reports plus the owner's 👎 notes (`pnpm eval:candidates`).
