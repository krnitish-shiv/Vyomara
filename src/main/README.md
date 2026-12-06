# main (layer 6)

The Electron main process: windows, PiP, IPC handlers, voice and speech wiring, approvals, settings, warm-up and MCP.

- May import: anything except `renderer`.
- Step R6 splits `index.ts` into `state.ts`, `windows/`, `ipc/*` and `services/`; `index.ts` keeps only boot.
