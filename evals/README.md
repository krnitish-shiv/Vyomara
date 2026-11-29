# evals

Real-model evaluations (need Ollama). Results go to `eval-results.json` / `eval-talk-results.json` in the repo root (gitignored).

- `agent.ts` (`pnpm eval`): coding scenarios in a temp project (locate, fix, add, rename, explain…). `--runs`, `--model`, `--only`.
- `talk.ts` (`pnpm eval:talk`): the owner's spoken Hinglish requests as voice requests (small talk, apps, weather, time). `--runs k` for pass^k, `--model`.

The spec (§12) adds suites per desk and per risk (privacy, drift, honesty) under `suites/` as they are built.
