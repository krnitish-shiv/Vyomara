# empire (layer 4)

The empire of ADR-0033 / docs/empire-spec.md, built padaav by padaav.

- `ledger/`: the task ledger (spec §7). Every request is a task row in `tasks.db`; tool steps are events; final states are honest; unfinished tasks are listed for "continue".

- `memory/`: the twins' memory (spec §4). `secrets.ts` ("Vyom ko mat batana" → `secret_from`), `dates.ts` (aaj/kal/parso… → absolute dates, in code). Storage and the SQL access rule are in `storage/memory-items.ts`.

May import layers 0–3. Coming next: `governance/` (resources, fallback), `door/`, `twins/`, `memory/`, `desks/`.
