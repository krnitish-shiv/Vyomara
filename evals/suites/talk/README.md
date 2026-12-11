# talk

Eval suite: the owner's spoken Hinglish requests (small talk, apps, weather, time) sent as voice requests. Padaav 0 gate: pass^3 ≥ 95%. Spec §12, §14.

```sh
pnpm eval:talk                    # every prompt once
pnpm eval:talk -- --runs 3        # pass^3: a prompt passes only if all three runs do
pnpm eval:talk -- --model qwen3:14b
```

The runner lives in `evals/talk.ts` (it predates the suites folder). Needs Ollama. Results: `eval-talk-results.json` in the current folder (gitignored), with `firstTextSeconds` and `totalSeconds` per run, so the same file also shows the "first words under 1.2 s warm" target for small talk.
