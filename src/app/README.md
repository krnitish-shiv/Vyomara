# app (layer 5)

The request service shared by the CLI and the desktop: `runRequest`, provider and tool creation, sessions, model settings.

- May import: everything below it (`agent`, `tools`, `storage`, `providers`, `desktop`, …).
- Step R8 splits `application.ts` into `request.ts`, `sessions.ts`, `model-settings.ts`, `create-tools.ts`.
