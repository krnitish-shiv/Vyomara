# twin-stage

The twins as point-cloud holograms (code-organisation §5.3; the Stonic-style hologram of roadmap milestone 6), Vyom blue and Vyomara violet.

- `hologram-geometry.ts`: the busts as point clouds, pure and deterministic: a signed-distance sculpt (head with jaw, chin, cheekbones, brow, soft eye sockets, nose, lips, ears; neck, trapezius, shoulders, chest), short hair for Vyom, falling wavy strands for Vyomara, and dust. Built once per twin in ~6 ms slices (`cloudFor`) so the window never stalls. Test: `test/hologram-geometry.test.ts`.
- `HologramBust.tsx` + `hologram.css`: WebGL in three additive passes (soft haze, fine lit points with a key light and rim light, hair strands as lines), a slow sway, and a brighter, stirring cloud while speaking. Frames are capped (about 15 a second dimmed, 25 active, 30 speaking) so the model keeps the GPU; reduced motion draws one still frame.
- `TwinsHero.tsx`: `TwinsHero`, the twins in the empty space above the welcome intro (out of flow, so nothing else moves; sized to the room by `heroBustSize` in `stage-state.ts`, hidden when cramped; clicking one picks it), and `TopbarTwins`, the same twins small beside the header orb in a conversation.
- `usePersona.ts`: choosing the twin (quietly when called by name, with a greeting when chosen) and the launch greeting.
- `stage-state.ts`: pure helpers. `litTwin` is the door feedback: the twin called by name in the sent request, the live voice turn or the draft being typed lights at once, before any reply (uses `voice/shared/addressee.ts`, the same rule `empire/door` uses). `activityOf` maps app state to the lit twin's state.
