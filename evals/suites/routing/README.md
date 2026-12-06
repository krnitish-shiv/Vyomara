# routing

Eval suite: door + talker vs worker + desk choice (spec §12, padaav 0 gate: >= 95%, zero tasks to the talker).

- `cases.ts`: 53 labelled cases (English and Roman Hinglish). Each has the twin active before the request, the twin who should answer (door), the path (`talker` for small talk, `worker` for everything else) and, when the choice is clear, the desk (`none` = the twin answers itself; absent = not graded).
- `checks.ts`: pure graders. `gradeRules` checks the door (`decideTwin`) and the talker router (`routesToTalker` + `isSmallTalk`) by rule; `gradeRun` grades a real run from its trace (`observedFromTrace`: the trace's twin and route, and every `desk` span).
- `run.ts`: `pnpm eval:routing` runs each case through `runRequest` with the real worker and talker, in a clean data folder, every approval refused, and reads the result from the request's trace (spec §13, `traces.db`). `--runs 3` for pass^3, `--only <id>`, `--model <name>`, `--rules` for the rule parts only (no model). Results: `eval-routing-results.json` (gitignored).
- `test/eval-routing-checks.test.ts` runs the rule parts on every case in `pnpm check` (they must all pass) and checks the set (>= 40 cases, real desks, every delegable desk covered, small talk never to a desk).
