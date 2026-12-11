/**
 * The scheduler's SQLite file (`schedule.db`): one row per background job with
 * its next run, its last outcome and a lease. The lease (`running_since`) is
 * what keeps two copies of a job from ever running at once, even across two
 * processes; a lease older than its job's limit is treated as abandoned.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type JobOutcome = 'done' | 'skipped' | 'failed' | 'interrupted';

export interface JobRow {
  readonly id: string;
  /** ISO time the job is next due. */
  readonly nextRunAt: string;
  readonly lastRunAt?: string;
  readonly lastOutcome?: JobOutcome;
  /** A stable error code (never a message) when the last run failed. */
  readonly lastCode?: string;
  readonly runningSince?: string;
}

const MAX_JOB_ID = 64;
const MAX_CODE = 64;

function migrate(database: DatabaseSync): void {
  database.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS job (
      id TEXT PRIMARY KEY, next_run_at TEXT NOT NULL, last_run_at TEXT,
      last_outcome TEXT, last_code TEXT, running_since TEXT
    );
  `);
}

function rowToJob(raw: unknown): JobRow {
  const row = raw as Record<string, unknown>;
  const text = (key: string): string | undefined => (typeof row[key] === 'string' ? row[key] as string : undefined);
  return {
    id: String(row.id),
    nextRunAt: String(row.next_run_at),
    ...(text('last_run_at') ? { lastRunAt: text('last_run_at')! } : {}),
    ...(text('last_outcome') ? { lastOutcome: text('last_outcome') as JobOutcome } : {}),
    ...(text('last_code') ? { lastCode: text('last_code')! } : {}),
    ...(text('running_since') ? { runningSince: text('running_since')! } : {}),
  };
}

function checkId(id: string): void {
  if (!/^[a-z][a-z0-9-]*$/u.test(id) || id.length > MAX_JOB_ID) throw new Error('Job ids are short kebab-case names.');
}

export class ScheduleStore {
  readonly path: string;
  readonly #db: DatabaseSync;

  constructor(dataDirectory: string) {
    mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
    this.path = join(dataDirectory, 'schedule.db');
    this.#db = new DatabaseSync(this.path);
    migrate(this.#db);
  }

  get(id: string): JobRow | undefined {
    const row = this.#db.prepare('SELECT * FROM job WHERE id = ?').get(id);
    return row ? rowToJob(row) : undefined;
  }

  all(): readonly JobRow[] {
    return this.#db.prepare('SELECT * FROM job ORDER BY id').all().map(rowToJob);
  }

  /** Adds the job with its first due time; an existing row (and its persisted next run) is kept. */
  ensure(id: string, nextRunAt: string): JobRow {
    checkId(id);
    this.#db.prepare('INSERT INTO job (id, next_run_at) VALUES (?, ?) ON CONFLICT(id) DO NOTHING').run(id, nextRunAt);
    return this.get(id)!;
  }

  /**
   * Takes the lease when nobody holds it (or the holder's lease is older than
   * `staleBefore`). True only for the one caller that got it.
   */
  claim(id: string, at: string, staleBefore: string): boolean {
    const result = this.#db.prepare(`UPDATE job SET running_since = ?
      WHERE id = ? AND (running_since IS NULL OR running_since < ?)`).run(at, id, staleBefore);
    return Number(result.changes) === 1;
  }

  /** Records how a run ended, releases the lease and sets the next due time. */
  finish(id: string, outcome: JobOutcome, at: string, nextRunAt: string, code?: string): void {
    this.#db.prepare(`UPDATE job SET running_since = NULL, last_run_at = ?, last_outcome = ?, last_code = ?, next_run_at = ?
      WHERE id = ?`).run(at, outcome, code === undefined ? null : code.slice(0, MAX_CODE), nextRunAt, id);
  }

  /**
   * Drops every lease. Only for a host that knows no other runner is alive
   * (the single-instance desktop app at start: any lease is from a run that died with the last process).
   */
  releaseLeases(): void {
    this.#db.exec('UPDATE job SET running_since = NULL WHERE running_since IS NOT NULL');
  }

  close(): void {
    this.#db.close();
  }
}
