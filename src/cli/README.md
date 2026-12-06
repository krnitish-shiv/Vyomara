# cli (layer 6)

The terminal app (`pnpm dev`). `src/cli.ts` only imports `main.ts`.

- `main.ts`: arguments, interactive chat, one-shot requests.
- `terminal.ts`: one shared stdin reader (piped answers are never lost) and colours.
- `approvals.ts`: approvals in the terminal (file diffs, commands, apps, web, MCP).
- `output.ts`: plan and tool activity lines. `storage-commands.ts`: `--sessions`, `--memory`. `tasks.ts`: `--tasks`, `--traces` (recent request traces), `--trace <task-or-trace-id>` (span tree with timings from `traces.db`, then the ledger steps).
