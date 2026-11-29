# empire (layer 4)

The empire of ADR-0033 / docs/empire-spec.md, built padaav by padaav.

- `ledger/`: the task ledger (spec §7). Every request is a task row in `tasks.db`; tool steps are events; final states are honest; unfinished tasks are listed for "continue".

- `memory/`: the twins' memory (spec §4). `secrets.ts` ("Vyom ko mat batana" → `secret_from`), `dates.ts` (aaj/kal/parso… → absolute dates, in code). Storage and the SQL access rule are in `storage/memory-items.ts`.
- `twins/`: `identity.ts`, the identity cards (data/twins/*.json, owner edits win) rendered into the per-turn context.
- `desks/`: `registry.ts` (desk cards from data/desks/<id>/desk.json, checked at load; `DESKS`, `DESK_ROSTER` for delegate, `deskName`, `deskHelper`, `deskCatalog`, `loadSkill` for SKILL.md bodies on demand), `run.ts` (`runDesk`: a desk's brief and tool whitelist on a standalone task).

May import layers 0–3. Coming next: `governance/` (resources, fallback), `door/`, the desk report and help-request protocol (spec §6.4–6.5).
