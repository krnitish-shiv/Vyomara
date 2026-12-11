# coding

Eval suite: coding scenarios in a temp project (locate, fix, add, rename, explain…). Gate: pass^3 must not drop below the last recorded results (spec §14 phase 1: "coding pass^3 is no worse than before"). Spec §12, §14.

```sh
pnpm eval                         # every scenario once
pnpm eval -- --runs 3             # pass^3
pnpm eval -- --model qwen3:14b --only <scenario>
```

The runner lives in `evals/agent.ts` (it predates the suites folder). Needs Ollama. Results: `eval-results.json` in the current folder (gitignored); compare with the previous file before calling an agent, prompt or tool change done.
