# main (layer 6)

The Electron main process: windows, PiP, IPC handlers, voice and speech wiring, approvals, settings, warm-up and MCP.

- May import: anything except `renderer`.
- `index.ts` keeps boot, warm-up and quit; the chat request is `ipc/chat.ts`, the tool connectors `services/desktop-tools.ts`, the rest `windows/`, `ipc/*` and `services/`.
