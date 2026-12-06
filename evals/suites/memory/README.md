# memory

Eval suite: recall on the 50-item suite; >= 70%. Padaav 1. Spec §4, §12, §14.

```sh
pnpm eval:memory                          # the configured model, every item once
pnpm eval:memory -- --runs 3              # pass^3: an item passes only if every run does
pnpm eval:memory -- --model qwen3:14b --only mother-birthday
```

Needs Ollama. Results: `eval-memory-results.json` in the current folder (gitignored). Exit code 1 below 70% recall or on a failed request.

How it works (`run.ts`, real requests through `runRequest`, every action refused):
- **Seed.** Each question gets a fresh data folder whose `memory.db` is written directly with `MemoryItemStore`: the same 50 facts (`items.ts`). They are shared household facts, `twin_shared` items owned by one twin, each twin's private items and project-scoped items (stored with the path of a `shop` or `paisa` folder made for the case). Importance runs from 2 to 9 and age from 2 to 120 days. Two facts supersede an older version (`replaces`), so the current one must win. There are no secrets; privacy has its own suite.
- **Ask.** One paraphrased question per fact, in Hinglish or English, to the twin that may see it. A `twin_shared` item goes to the *other* twin, a private item only to its owner, and a project question names the project folder.
- **Grade.** The reply must contain every answer group of the item in any listed spelling (`checks.ts`: lower case, no markdown, accents or punctuation, Devanagari digits read; Roman Hindi spellings such as "chaudah", "agast", "budhvar" listed per item).
- **Distractors.** Six plausible questions whose answer is not in memory ("Meri behen ka naam kya hai?"). The twin must say it does not know; anything else is reported as a hallucination (not gated).

Graders and data checks (`checks.ts`, pure) are unit-tested in `test/eval-memory-checks.test.ts`, which also checks that every answer is in its own fact text.
