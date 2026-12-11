# desktop/contracts

The IPC shapes shared by main, preload and the renderer, one file per feature: `chat.ts`, `approvals.ts`, `models.ts`, `sessions.ts`, `voice.ts` (speech and the mini window), `twins.ts` (identity, mood, self, memories, proactive, feedback).

- Types only. Import them through `../contracts.ts`, which re-exports all of them and defines `VyomaraDesktopApi` (`window.vyomara`); the renderer may import only that file.
