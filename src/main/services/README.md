# main/services

Main-process state and services with one owner each (Step R6 replaces module-level globals with these).

- `assistant-state.ts`: `AssistantState`, which twin answers and each twin's character (`assistant.json`).
- `identity-store.ts`: `IdentityStore`, the owner's edited identity cards (`twins/<id>.json`): validated save with a clear reason on rejection, reset, render preview. Name, voice and honesty rails always come from the default card.
- `permissions.ts`: `PermissionsService`, standing grants and full control (`permissions.json`).
- `cloud-helper.ts`: `CloudHelperService`, the owner's cloud helper switch (ADR-0035, `cloud.json`, off by default), the helper a desktop request may use (`activeHelper`), and today's allowance from `GET /limits` (injected fetch, 5-minute cache, quiet on failure; the key is never saved or shown).
- `onboarding.ts`: `OnboardingStore`, whether the first-run introduction was finished (`onboarding.json`, mode 600; unreadable means show it again).
- `engine-status.ts`: `engineStatus` for the Saltanat page (Ollama up/down, loaded models vs RAM, breakers with plain labels; never URLs or keys).
- `proactive.ts`: `ProactiveService`, the only way a twin speaks first (spec §11): the gate of `empire/governance/proactive.ts`, `proactive.json` (600), delivery as a notification and a chat message, calendar heads-up every 5 min when the owner turned it on.
- `work-mode.ts`: `WorkModeService`, the owner's work mode (`mode.json`, 600; normal by default, `VYOM_MODE` before the first switch) and the Models panel view (`DesktopWorkMode`). `desktopConfigFor` in `main/index.ts` sets `mode` on every request config.
- `models.ts`: worker status and an Ollama client for it (`providerStatus`, `ollamaProvider`).
- `speaking.ts`: `Speaking`, the voice engine, playback in the window, one speaker at a time, live replies, self-echo guard.
- `scheduler.ts`: `BackgroundScheduler`, the background jobs of `app/background-jobs.ts` on `empire/scheduler` (`<data>/schedule.db`); busy hook (request, listening, dictation, live speech), idle time and battery from `powerMonitor`, a tick each minute and on wake; `interrupt()` when a request starts.
- `desktop-tools.ts`: `DesktopTools`, the connectors behind a desktop request's tools (shell, MCP, Chrome, Mac controls, Calendar, Mail, the image queue, screen time) and `options()`, the tool options requests and priming share.
- `hearing.ts`: `Hearing`, the whisper model and server, listening, dictation, the speech-model choice (`voice-preferences.json`).
