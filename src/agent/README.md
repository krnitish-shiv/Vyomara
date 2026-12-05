# agent (layer 3)

The coding-agent brain. Other modules import `index.ts` (and, for now, `prompt/system-prompt.ts` directly).

- `loop/`: `run.ts` (`runAgent`, the `runAgentTask` loop), `turn.ts` (prepare and prime), `summary.ts`, `hooks.ts`, `provider-io.ts`, `verified-actions.ts`, `types.ts`.
- `nudges/`: the reply/prompt heuristics and their nudge texts (changes, plan, language, lookup, claims, small talk).
- `prompt/system-prompt.ts`: the static system prompt and `buildTurnContext`. Keep it static per conversation (Ollama prefix cache).
- `describe-tool-call.ts`, `subagents.ts` (explorer), `context.ts`, `project-extras.ts`.
- `verifier.ts`: the clean-context verifier (spec §10.3). `collectWork` (approved changes with rebuilt diffs, checks with exit codes, from a run's session), `buildVerifierPrompt`, `parseVerdict` (tolerant; unclear → `unsure`), `runVerifier` (fresh session, read-only tools, same cached prefix). The empire decides which desks are verified.

The agent knows no desks: the app passes the delegate roster in `AgentOptions.team` (named in the system prompt and in "Handing to …" labels). Desk runs are `empire/desks/run.ts`.

May import layers 0–2. `runAgentTask` is still ~370 lines; split it inside padaav 0 with the ledger, not as a pure move.
