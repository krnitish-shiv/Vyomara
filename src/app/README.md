# app (layer 5)

The request service shared by the CLI and the desktop. Other modules import only `application.ts` (re-exports).

- `request.ts`: `runRequest` (talker or worker, tools, ledger, saved history) and `primeModel`.
- `talker.ts`: ADR-0034 small-talk route. `providers.ts`: worker (with breaker) and talker engines.
- `create-tools.ts`: the tool executor for a request. `ledger.ts`: task rows, unfinished tasks, close.
- `twin-ask.ts`: the quiet ask between the twins.
- `sessions.ts`: saved conversations. `model-settings.ts`: model choices saved in the app.

May import everything below it (`empire`, `agent`, `tools`, `engines`, `storage`, …).
