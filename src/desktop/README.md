# desktop (layer 1, legacy)

What is left of the legacy main-process folder: the IPC contracts (`contracts.ts`), their validation, session export and UI scale.

- Imports only layers 0–1. The approvals, full control and change journal moved to `empire/governance/safety/` (R9).
- The contracts stay here (not `main/ipc/`) because the renderer and `empire/governance/safety/` both import them, and neither may import `main`.
