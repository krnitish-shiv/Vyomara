# agent (layer 3)

The coding-agent brain. Other modules import `index.ts` (and, until padaav 1, `team.ts` / `prompt/system-prompt.ts` directly).

- `loop/`: `run.ts` (`runAgent`, the `runAgentTask` loop), `turn.ts` (prepare and prime), `summary.ts`, `hooks.ts`, `provider-io.ts`, `verified-actions.ts`, `types.ts`.
- `nudges/`: the reply/prompt heuristics and their nudge texts (changes, plan, language, lookup, claims, small talk).
- `prompt/system-prompt.ts`: the static system prompt and `buildTurnContext`. Keep it static per conversation (Ollama prefix cache).
- `describe-tool-call.ts`, `subagents.ts` (explorer, team member), `context.ts`, `project-extras.ts`, `team.ts`.

May import layers 0–2. `runAgentTask` is still ~370 lines; split it inside padaav 0 with the ledger, not as a pure move.
