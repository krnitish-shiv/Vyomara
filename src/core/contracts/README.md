# core/contracts (layer 0)

Types and tiny pure rules that lower layers share with the tools, so `connectors`, `engines`, `desktop` and the renderer never import `tools` or `diagnostics` (Step R9).

- `tool.ts`: `ToolFailure` (+ codes), `ToolArgumentSchema`, `ModelToolDefinition`.
- `actions.ts`: shell command, app launcher and browser ports (`CommandRunnerPort`, `BackgroundCommandPort`, `LauncherPort`, `BrowserPort`, `AppControlAction`).
- `approval.ts`: `ActionProposal`, `ApprovalDecision`, `ActionApprovalPort`.
- `system.ts`: the Mac `SystemControlPort`.
- `web.ts`: `WebClientPort` and `isPrivateHost`.
- `diagnostics.ts`: `DiagnosticEvent`.

`tools/*` and `diagnostics/logger.ts` re-export these, so existing imports keep working. Imports nothing outside `core`.
