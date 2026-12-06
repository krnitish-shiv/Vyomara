# empire/scheduler

The scheduler service (spec §2 "Services", §14 phase 2): runs background jobs (nightly diary and
reflection, daily fiction, weekly forgetting and drift probes) in the main process.

- `schedule.ts` (pure): `Schedule` (`daily` at HH:MM, `weekly` weekday + HH:MM, `every` N minutes),
  `nextOccurrence`, `localDay`, `startOfLocalDay`.
- `runner.ts`: `Scheduler`. Next runs persist in `schedule.db` (`storage/schedule.ts`); the next run is
  computed from *now*, so missed runs (sleep, app closed) catch up **once**. One job at a time; a
  SQLite lease means two copies of a job never run together. Jobs start only when `hooks.isBusy()` is
  false (no request, voice session or speech), the Mac has been idle `idleSeconds`, and on power when
  `needsPower`. `interrupt()` (a request starts) aborts the running job; it stays due and runs later.
  Each run is bounded (60 min default). Logs ids, outcomes and codes only.

Jobs are defined in `app/background-jobs.ts`; the desktop wires the hooks in `main/services/scheduler.ts`.
May import layers 0–4.
