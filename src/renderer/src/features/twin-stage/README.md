# twin-stage

Twin stage (code-organisation §5.3, padaav 1): both twins side by side, Vyom blue and Vyomara violet, each with an AI badge and its state (Ready, Listening, Thinking, Speaking). The answering twin is lit, the other dimmed; while the lit twin speaks its caption shows under the stage. Clicking a twin makes it active.

- `TwinStage.tsx` + `twin-stage.css`: the component (placed by `ui/App.tsx` at the top of the conversation).
- `usePersona.ts`: choosing the twin (quietly when called by name, with a greeting when chosen) and the launch greeting.
- `stage-state.ts`: pure helpers. `litTwin` is the door feedback: the twin called by name in the sent request, the live voice turn or the draft being typed lights at once, before any reply (uses `voice/shared/addressee.ts`, the same rule `empire/door` uses). `activityOf` maps app state to the lit twin's state; the other twin is always idle (it never speaks unprompted, spec §8).

The lit twin's mood line (`features/mood/MoodLine`) shows under the stage when it is not speaking (padaav 2). Later: the hologram (roadmap milestone 6).
