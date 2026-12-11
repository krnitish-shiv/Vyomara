/**
 * The task ledger's SQLite file (`tasks.db`, spec §7.1): one row per task and
 * an append-only event log that doubles as the trace. Kept apart from the main
 * store so its backups and migrations stay untouched.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type LedgerTaskState =
  | 'submitted'
  | 'planning'
  | 'working'
  | 'input_required'
  | 'verifying'
  | 'completed'
  | 'failed'
  | 'canceled';

export const FINAL_TASK_STATES: ReadonlySet<LedgerTaskState> = new Set(['completed', 'failed', 'canceled']);

export interface LedgerSpent {
  readonly toolCalls: number;
  readonly wallSeconds: number;
}

export interface LedgerTask {
  readonly id: string;
  readonly twin: string;
  readonly request: string;
  readonly sessionId: string | undefined;
  readonly createdAt: string;
  readonly state: LedgerTaskState;
  readonly spent: LedgerSpent;
}

export interface LedgerEvent {
  readonly taskId: string;
  readonly stepId: string;
  readonly at: string;
  readonly kind: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

const MAX_REQUEST_CHARS = 2_000;
const MAX_PAYLOAD_CHARS = 4_000;

function migrate(database: DatabaseSync): void {
  database.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS task (
      id TEXT PRIMARY KEY, twin TEXT NOT NULL, request TEXT NOT NULL, session_id TEXT,
      created_at TEXT NOT NULL, state TEXT NOT NULL,
      facts_given TEXT, facts_to_lookup TEXT, facts_to_derive TEXT, guesses TEXT,
      plan TEXT, replans INTEGER NOT NULL DEFAULT 0, stall_count INTEGER NOT NULL DEFAULT 0,
      budget TEXT, spent TEXT NOT NULL DEFAULT '{"toolCalls":0,"wallSeconds":0}'
    );
    CREATE TABLE IF NOT EXISTS step_event (
      task_id TEXT NOT NULL, step_id TEXT NOT NULL, at TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS step_event_task ON step_event (task_id, at);
    CREATE INDEX IF NOT EXISTS task_state ON task (state, created_at);
  `);
}

function parseSpent(text: unknown): LedgerSpent {
  try {
    const value = JSON.parse(String(text)) as Partial<LedgerSpent>;
    return { toolCalls: Number(value.toolCalls) || 0, wallSeconds: Number(value.wallSeconds) || 0 };
  } catch {
    return { toolCalls: 0, wallSeconds: 0 };
  }
}

function rowToTask(row: Record<string, unknown>): LedgerTask {
  return {
    id: String(row.id),
    twin: String(row.twin),
    request: String(row.request),
    sessionId: typeof row.session_id === 'string' ? row.session_id : undefined,
    createdAt: String(row.created_at),
    state: String(row.state) as LedgerTaskState,
    spent: parseSpent(row.spent),
  };
}

export class LedgerStore {
  readonly path: string;
  readonly #db: DatabaseSync;

  constructor(dataDirectory: string) {
    mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
    this.path = join(dataDirectory, 'tasks.db');
    this.#db = new DatabaseSync(this.path);
    migrate(this.#db);
  }

  createTask(task: { id: string; twin: string; request: string; sessionId?: string; at: string }): void {
    this.#db.prepare('INSERT INTO task (id, twin, request, session_id, created_at, state) VALUES (?, ?, ?, ?, ?, ?)')
      .run(task.id, task.twin, task.request.slice(0, MAX_REQUEST_CHARS), task.sessionId ?? null, task.at, 'submitted');
  }

  /**
   * A queued task starts (ADR-0040): `submitted` → `working`, with the twin who
   * answers and its conversation. False when it is no longer submitted (canceled).
   */
  claim(id: string, task: { twin: string; sessionId?: string }): boolean {
    const result = this.#db.prepare("UPDATE task SET state = 'working', twin = ?, session_id = COALESCE(?, session_id) WHERE id = ? AND state = 'submitted'")
      .run(task.twin, task.sessionId ?? null, id);
    return Number(result.changes) === 1;
  }

  /** Cancels a task only while it waits (`submitted`); a running task is never touched. */
  cancelSubmitted(id: string): boolean {
    const result = this.#db.prepare("UPDATE task SET state = 'canceled' WHERE id = ? AND state = 'submitted'").run(id);
    return Number(result.changes) === 1;
  }

  setState(id: string, state: LedgerTaskState): void {
    this.#db.prepare('UPDATE task SET state = ? WHERE id = ?').run(state, id);
  }

  setSpent(id: string, spent: LedgerSpent): void {
    this.#db.prepare('UPDATE task SET spent = ? WHERE id = ?').run(JSON.stringify(spent), id);
  }

  /** Spec §7.1 progress columns: how often the task replanned and its stall count at the end. */
  setProgress(id: string, progress: { readonly replans: number; readonly stallCount: number }): void {
    this.#db.prepare('UPDATE task SET replans = ?, stall_count = ? WHERE id = ?').run(progress.replans, progress.stallCount, id);
  }

  /** Spec §7.1 `budget` column: the limits the task ran under (JSON). */
  setBudget(id: string, budget: Readonly<Record<string, number>>): void {
    this.#db.prepare('UPDATE task SET budget = ? WHERE id = ?').run(JSON.stringify(budget), id);
  }

  addEvent(event: LedgerEvent): void {
    const payload = JSON.stringify(event.payload).slice(0, MAX_PAYLOAD_CHARS);
    this.#db.prepare('INSERT INTO step_event (task_id, step_id, at, kind, payload) VALUES (?, ?, ?, ?, ?)')
      .run(event.taskId, event.stepId, event.at, event.kind, payload);
  }

  getTask(id: string): LedgerTask | undefined {
    const row = this.#db.prepare('SELECT * FROM task WHERE id = ?').get(id);
    return row ? rowToTask(row as Record<string, unknown>) : undefined;
  }

  /** Tasks that never reached a final state (crash, quit, lost model): candidates for "continue". */
  unfinished(limit = 20): readonly LedgerTask[] {
    return this.#db.prepare(
      "SELECT * FROM task WHERE state NOT IN ('completed', 'failed', 'canceled') ORDER BY created_at DESC LIMIT ?",
    ).all(limit).map((row) => rowToTask(row as Record<string, unknown>));
  }

  recent(limit = 20): readonly LedgerTask[] {
    return this.#db.prepare('SELECT * FROM task ORDER BY created_at DESC LIMIT ?')
      .all(limit).map((row) => rowToTask(row as Record<string, unknown>));
  }

  events(taskId: string): readonly LedgerEvent[] {
    return this.#db.prepare('SELECT * FROM step_event WHERE task_id = ? ORDER BY rowid').all(taskId).map((raw) => {
      const row = raw as Record<string, unknown>;
      let payload: Record<string, unknown> = {};
      try {
        payload = JSON.parse(String(row.payload)) as Record<string, unknown>;
      } catch {
        payload = { truncated: true };
      }
      return { taskId: String(row.task_id), stepId: String(row.step_id), at: String(row.at), kind: String(row.kind), payload };
    });
  }

  close(): void {
    this.#db.close();
  }
}
