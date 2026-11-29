# empire (layer 4)

The empire of ADR-0033 / docs/empire-spec.md, built padaav by padaav.

- `ledger/`: the task ledger (spec §7). Every request is a task row in `tasks.db`; tool steps are events; final states are honest; unfinished tasks are listed for "continue".

May import layers 0–3. Coming next: `governance/` (resources, fallback), `door/`, `twins/`, `memory/`, `desks/`.
