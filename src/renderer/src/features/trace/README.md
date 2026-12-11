# trace (renderer feature)

The trace viewer of spec §13, shown inside the activity drawer (the Bahi-khata drawer of docs/code-organisation.md §5.3).

- `TraceViewer.tsx` + `trace.css`: recent requests (time, twin, talker or worker route, total time, outcome, a safe preview) and, for the one you open, its span tree: door, route, model calls (model, first-token and total time, prompt-prefix hash in the tooltip), tools, desks and help requests, leak checks, memory retrieval and writes.
- `trace-view.ts`: pure helpers (headline, outcome label, the short detail line and tooltip per span). Tests: `test/trace-view.test.ts`.
- Data: `window.vyomara.listTraces()` / `getTrace(id)` (IPC `vyomara:traces-list`, `vyomara:trace-get` in `src/main/ipc/traces.ts`, main window only). Nesting uses `core/trace-tree.ts`, shared with the CLI's `--trace`.
- Traces are written by `src/empire/tracing/` (`traces.db`); they never hold prompts, replies, tool arguments or memory text.

May import: `core`, `desktop/contracts.ts`.
