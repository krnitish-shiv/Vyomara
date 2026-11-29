# renderer

The React UI of the main window and the PiP window.

- May import only `core` (today `shared`) and the IPC contracts; never Node or main-process code. Today's imports of `desktop` and `diagnostics` are allow-listed.
- Step R7 splits `ui/App.tsx` into `app/` + `features/*` with one reducer store, and the CSS into `styles/`.
