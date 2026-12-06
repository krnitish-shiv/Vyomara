# mood

The mood line under the active twin (spec §5, §11; code-organisation §5.3).

- `MoodLine.tsx`: a few Roman-Hinglish words and the cause ("khush · abhi ek kaam theek se ho gaya"), never numbers. Loads `window.vyomara.getMood(twin)` when the twin changes and after each request. Rendered by `App.tsx` in the side navigation's `moodSlot`, under the twin picker; hidden on narrow windows where the side navigation is a row of icons.
- `mood.css`: its styles.

The numbers, decay and event table live in `src/empire/twins/mood.ts` and `dil.ts`; the IPC is `src/main/ipc/twin-state.ts` (`vyomara:mood-get`).
