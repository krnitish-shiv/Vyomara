# agent (layer 3)

The coding-agent loop (`runAgent`, `runAgentTask`), the system prompt and per-turn context, history fitting, project extras and the inner team.

- May import: layers 0–2 (`shared`, `types`, `config`, `session`, `storage`, `providers`, `tasks`, `tools`).
- Step R5 splits `agent.ts` into `loop/`, `nudges/`, `prompt/` and `describe-tool-call.ts`. See docs/code-organisation.md.
