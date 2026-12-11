# twin-stage

The twins as point-cloud holograms (code-organisation §5.3; the Stonic-style hologram of roadmap milestone 6), Vyom blue and Vyomara violet.

- `HologramBust.tsx` + `hologram.css`: one twin as a point-cloud bust on a 2D canvas (head, neck, shoulders; long hair for Vyomara), with a slow sway, a scan band and livelier points while speaking. Idle frames are capped (about 15 a second, 30 while speaking) so the model keeps the GPU; reduced motion draws one still frame.
- `TwinsHero.tsx`: `TwinsHero`, the welcome stage (both twins around the voice orb, with their titles; clicking one picks it), and `TopbarTwins`, the same twins small beside the header orb in a conversation.
- `usePersona.ts`: choosing the twin (quietly when called by name, with a greeting when chosen) and the launch greeting.
- `stage-state.ts`: pure helpers. `litTwin` is the door feedback: the twin called by name in the sent request, the live voice turn or the draft being typed lights at once, before any reply (uses `voice/shared/addressee.ts`, the same rule `empire/door` uses). `activityOf` maps app state to the lit twin's state.
