# saltanat

Saltanat page (code-organisation §5.3, padaav 0, grows each padaav): one place for how the empire runs. Opened from the side nav ("Saltanat") or the palette.

- `SaltanatPanel.tsx` + `saltanat.css`:
  - **Engines** (live, refreshed every 10 s): Ollama health, the work mode (Change opens Models), the memory bar (what Ollama holds against this Mac's RAM), loaded models, and each engine's circuit breaker.
  - **Settings**: links to Models, Permissions (cloud helper), Pehchaan, Yaad-khana, Introduction; the Mini window switch.
  - **Privacy**: what stays on the Mac, Incognito, cloud helper state.
- `saltanat.ts`: pure helpers (`ollamaHealth`, `memoryBar`: amber above 70%, red above 85%; `breakerText`).

Main side: `main/services/engine-status.ts` (`engineStatus`, `breakerLabel`: breaker ids become plain labels, no URLs) via `main/ipc/engines.ts` (`vyomara:engines-status`); breakers listed by `engines/breaker.ts` `breakerStates()`.

Also: **Voices** (each twin's voice from its card, and whether offline listening is ready) and **Proactive messages** (on/off, at most 1–5 a day, calendar heads-up, today's count). Later: the Models and Permissions panels folded in as sections.
