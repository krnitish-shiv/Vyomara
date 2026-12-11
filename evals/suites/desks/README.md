# desks

Desk suites (spec §12, §14: each desk ≥ 80%): `cases.ts` holds 20 tasks for each of the ten desks, `checks.ts` grades a run (handed to the right desk, a fitting tool ran, the reply says what it must and none of what it must not), `run.ts` runs them through the twin with every approval rejected, so nothing is really added, sent or changed. `pnpm eval:desks` (`--desk <id>`, `--only <case>`, `--model`). Unit test: `test/eval-desk-checks.test.ts` (each case can be met with that desk's tools).
