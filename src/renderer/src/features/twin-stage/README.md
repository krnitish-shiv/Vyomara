# twin-stage

The twins' portraits (code-organisation §5.3; roadmap milestone 6), Vyom blue and Vyomara violet.

- `TwinPortrait.tsx` + `portrait.css`: a twin's artwork from `ui/assets/twins/` (`vyom.png`, `vyomara.png`; prompts in `docs/twin-portraits.md`), black blended away so the figure floats, a slow breathing drift, a glow in the twin's colour, brighter and livelier while speaking, dimmed when the other twin is active. No artwork: nothing is shown.
- `TwinsHero.tsx` + `twins.css`: `TwinsHero`, the twins in the empty space above the welcome intro (out of flow, so nothing else moves; sized to the room by `heroBustSize` in `stage-state.ts`, re-measured as the card moves, hidden when cramped or without artwork; clicking one picks it), and `TopbarTwins`, the same twins small beside the header orb in a conversation.
- `usePersona.ts`: choosing the twin (quietly when called by name, with a greeting when chosen) and the launch greeting.
- `stage-state.ts`: pure helpers. `litTwin` is the door feedback: the twin called by name in the sent request, the live voice turn or the draft being typed lights at once, before any reply (uses `voice/shared/addressee.ts`, the same rule `empire/door` uses). `activityOf` maps app state to the lit twin's state. `heroBustSize` sizes the welcome twins to the room above the intro.
