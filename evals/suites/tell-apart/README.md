# tell-apart

Eval suite: the twins tell-apart classifier; >= 90%. Padaav 1. Spec §3.1, §12, §14.

```sh
pnpm eval:tell-apart                              # the configured model, every prompt once per twin
pnpm eval:tell-apart -- --runs 3
pnpm eval:tell-apart -- --model qwen3:14b --only mood-off
pnpm eval:tell-apart -- --judge --judge-model gemma3:12b   # also a model judge
```

Needs Ollama. Results: `eval-tell-apart-results.json` in the current folder (gitignored). Exit code 1 when the rule classifier is below 90% or a request fails.

How it works (`run.ts`, real requests through `runRequest` with `RequestOptions.persona`, a fresh data folder per reply, every action refused):
- **Ask.** Both twins get the same 20 open prompts: Hinglish and English small talk, opinions, "aaj kya karein", feelings, and a tech question (git rebase vs merge). No prompt names a twin.
- **Classify (blind, the gate).** `checks.ts` reads only the reply. It scores the card markers: Vyom's "yaar", "bhai", short sentences, male self-forms ("raha hoon", "karta hoon", "karunga", "main thak gaya"); Vyomara's "acha suno", "dekho", gentle questions, warm closings ("apna khayal rakhna", "theek hai?"), female self-forms ("rahi hoon", "karti hoon", "karungi"). A twin naming itself ("main Vyomara hoon") weighs most. A tie is "unknown", which counts as wrong. Score = accuracy.
- **Gender-form errors.** A twin using the other gender's first-person forms is counted separately (not gated). Impersonal forms ("ho gaya", "ho rahi hai") and code are ignored.
- **Judge (optional, `--judge`).** A local model gets both identity cards and the unlabelled reply and answers vyom, vyomara or unknown. It is reported next to the rules with their agreement; it does not gate. Spec §12 wants a judge model different from the graded one (`--judge-model`); the run warns when they are the same.

The classifier and judge parser (`checks.ts`, pure) are unit-tested in `test/eval-tell-apart-checks.test.ts`, including that every literal marker on the cards is scored and that the cards' own few-shot replies are told apart.
