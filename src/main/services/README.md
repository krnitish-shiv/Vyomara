# main/services

Main-process state and services with one owner each (Step R6 replaces module-level globals with these).

- `assistant-state.ts`: `AssistantState`, which twin answers and each twin's character (`assistant.json`).
- `permissions.ts`: `PermissionsService`, standing grants and full control (`permissions.json`).
- `models.ts`: worker status and an Ollama client for it (`providerStatus`, `ollamaProvider`).
- `speaking.ts`: `Speaking`, the voice engine, playback in the window, one speaker at a time, live replies, self-echo guard.
- `hearing.ts`: `Hearing`, the whisper model and server, listening, dictation, the speech-model choice (`voice-preferences.json`).
