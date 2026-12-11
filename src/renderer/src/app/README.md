# renderer app

The main window's shared state (Step R7), used by `ui/App.tsx` and the feature hooks.

- `store.ts`: one reducer store (`useAppStore`) for the whole window. Every field keeps a `useState`-style setter (`setMessages`, `setPersonaState`, ...) that takes a value or an updater.
- `refs.ts`: `useAppRefs`, the DOM refs, voice objects (`VoiceCapture`, `SpeechPlayer`, `TurnCollector`) and handler refs that listeners registered once at mount call.
- `types.ts`: `AppCore` (state, setters, refs, actions) passed to every feature hook, and `AppActions`, the functions one hook defines and another calls. Each hook assigns its actions to `app.actions` during render, so a handler always calls the current render's function.
- `desktop-events.ts`: `useDesktopEvents`, the listeners registered once at mount (activity, approvals, plan, tool steps, speech recognition, mini-window commands) and the first status reads.

Feature hooks live with their feature: `navigation/usePanels`, `chat/useChat`, `voice/useVoice`, `twin-stage/usePersona`, `approvals/useApprovals`, `history/useHistory`, `pip/usePipBridge`, `palette/usePaletteCommands`, `ledger/useFarmaanLine` (the farmaan line of ADR-0040: `state.farmaanLine`, `queueFarmaan`, starts the head when idle).
