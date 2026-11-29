# storage (layer 1)

SQLite store (sessions, memory, audit, settings, usage, backups) and fact memory.

- May import: layers 0–1.
- Step R8 splits `sqlite-store.ts` into `db.ts` plus one repository per table group.
