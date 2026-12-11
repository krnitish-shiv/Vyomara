# storage (layer 1)

SQLite store (sessions, memory, audit, settings, usage, backups) and fact memory.

- May import: layers 0–1.

## The main store (`vyomara.sqlite`)

Callers use only `SqliteStore` from `sqlite-store.ts`; the other files are its parts.

| File | What it holds |
|---|---|
| `sqlite-store.ts` | `SqliteStore`: thin facade. Opens the database, checks it is not closed, and hands each call to a repository. Re-exports `PersistenceError`, `defaultDataDirectory`, `summaryText` and the summary types. |
| `db.ts` | Safe directory and file checks, open and pragmas, `migrate` (user_version 1→3), `PersistenceError`, shared limits, `isRecord`, `exactKeys`, `assertUuid`. |
| `sessions.ts` | `sessions` + `session_messages`: load, save, list, delete; `validSessionMessage`, `summaryText`. |
| `settings.ts` | `app_settings` + `filesystem_roots`. |
| `usage.ts` | `app_usage` (screen time). |
| `memories.ts` | The legacy `memories` table, and deleting all sessions and memories together. |
| `audit.ts` | `audit_events`, capped at the newest 10,000. |
| `backups.ts` | Export (VACUUM INTO), inspect (version, schema, integrity, every row), restore with a safety backup. |

## Other stores

| File | What it holds |
|---|---|
| `memory-items.ts` | The twins' memory (`memory.db`) with privacy enforced in SQL; the knowledge index lives in its `memory_vec` table (`setVector`, `unembedded`, `nearest`: the access rule runs in SQL before any vector is compared; forget and edit drop the vector). |
| `memory-store.ts` | Fact memory, `relevant()` and `looksSecret`. |
| `ledger.ts` | The task ledger (`tasks.db`). |
| `feedback.ts` | Reply feedback (`feedback.db`): 👍/👎 + note per reply; `candidates()` lists every 👎 for evals. Secret-looking text is never kept. |
| `twin-state.ts` | Each twin's mood numbers and event log, and the evolving self with its changelog (`twin-state.db`). |
| `traces.ts` | Request traces (`traces.db`, spec §13): `trace` + `span` tables; newest 200 traces, 14 days, 200 spans each, compacted past 8 MB. Stores what it is given; redaction is in `empire/tracing/redact.ts`. |
| `schedule.ts` | The scheduler's jobs (`schedule.db`): next run, last outcome and code, a lease so a job never runs twice at once. |
