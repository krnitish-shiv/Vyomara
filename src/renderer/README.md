# renderer

The React UI of the main window and the PiP window.

- May import only `core`, `voice/shared` and the IPC contracts (`desktop/contracts.ts`); never Node or main-process code.
- `src/app/` holds the one reducer store and refs, `src/features/*` the features and their hooks, `src/styles/` the CSS, `src/ui/` the shell (`App.tsx` places the features).
