# main/ipc

One file per feature registers its `ipcMain` handlers (`register<Feature>Ipc`). `main/index.ts` only calls them. Step R6 moves the remaining handlers here.

- `chat.ts`: the chat request (`vyomara:chat-send`, `vyomara:chat-cancel`): one at a time, its file and action approvals (`ChatRequests` holds the running one), live speech for voice requests, the answering twin becoming active.
- `tasks.ts`: unfinished tasks from the ledger (list, dismiss).
- `farmaan-line.ts`: the farmaan line of ADR-0040 (`vyomara:farmaan-line`, `farmaan-queue`, `farmaan-cancel`; changes pushed as `vyomara:farmaan-line-changed`). `chat-send` in `main/index.ts` starts only the head (`queuedTaskId`).
- `skills.ts`: the owner-taught skills for Yaad-khana → Hunar (`vyomara:skills-list`, `skill-delete`; saving is only through the approved `learn_skill`).
- `traces.ts`: the trace viewer (spec §13): recent request traces and one span tree (`vyomara:traces-list`, `vyomara:trace-get`; main window only).
- `sessions.ts`: saved conversations (list, open, export, delete).
- `memory.ts`: saved memories of both twins (list, forget one, forget everything learned since local midnight, export every item to a new JSON file via a save dialog; never overwrites).

Handlers get a `MainContext` (`../context.ts`) instead of reading globals; safe error text comes from `../errors.ts`.
- `assistant.ts`: choose the twin, edit characters (uses `services/assistant-state.ts`).
- `identity.ts`: identity cards for the Pehchaan panel (get, preview, save, reset; uses `services/identity-store.ts`). Save and reset wait while a request runs.
- `twin-state.ts`: each twin's mood in words with its cause (`mood-get`, never numbers) and the evolving self with its changelog (`self-get`, `self-save`, `self-revert`; uses `app/twin-state.ts`). Save and revert wait while a request runs.
- `permissions.ts`: list, grant, revoke, full control.
- `cloud-helper.ts`: the cloud helper switch (get, set; set waits while a request runs and re-primes the model after a flip).
- `onboarding.ts`: the first-run introduction (done?, finish). `speaking.ts` also takes an optional twin so onboarding can speak in both voices.
- `engines.ts`: `vyomara:engines-status` (read-only engine status for Saltanat).
- `proactive.ts`: proactive message settings (get, set). Messages reach the window as `vyomara:proactive`.
- `work-mode.ts`: the work mode switch (`vyomara:mode-get`, `vyomara:mode-set`; set waits while a request runs, refuses a missing model, then saves and re-primes).
- `models.ts`: Models panel (status, list, settings, select, pull, delete, start Ollama).
- `pip.ts`: Mini Vyom on/off, state from the main window, commands from the mini window.
- `approvals.ts`: file-change and action approvals, VS Code diff, undo, opening clicked links.
- `speaking.ts`: say a line, stop, live reply done, playback results.
- `hearing.ts`: speech setup status, model select/download, listening, dictation, transcribe.
