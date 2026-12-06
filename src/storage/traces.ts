/**
 * The trace file (`traces.db`, spec §13): one row per request and its spans
 * (door, route, model calls, tools, desks, leak checks, memory). Kept apart
 * from `tasks.db` so the ledger's schema and resume logic stay untouched; a
 * trace points at its ledger task by `task_id`.
 *
 * This file stores what it is given. Redaction (no secrets, no memory text)
 * happens before, in `empire/tracing/redact.ts`. Bounded: at most
 * `MAX_TRACES` traces, none older than `MAX_AGE_DAYS`, and the file is
 * compacted when it grows past `MAX_BYTES`.
 */
import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const MAX_TRACES = 200;
export const MAX_AGE_DAYS = 14;
export const MAX_SPANS_PER_TRACE = 200;
export const MAX_BYTES = 8 * 1024 * 1024;
const MAX_ATTRS_CHARS = 600;
const MAX_TEXT_CHARS = 120;

export type TraceAttrs = Readonly<Record<string, string | number | boolean>>;

export interface TraceSpanRecord {
  readonly id: string;
  /** Undefined for the root's direct children. */
  readonly parentId?: string;
  /** door, route, model, tool, desk, privacy, memory, note… */
  readonly kind: string;
  readonly name: string;
  /** Milliseconds after the trace started. */
  readonly startMs: number;
  /** 0 for a point event. */
  readonly durationMs: number;
  readonly status: 'ok' | 'error' | 'canceled';
  readonly attrs: TraceAttrs;
}

export interface TraceRecord {
  readonly id: string;
  readonly taskId?: string;
  readonly sessionId?: string;
  readonly twin: string;
  readonly startedAt: string;
  readonly durationMs: number;
  /** completed | failed:<code> | canceled */
  readonly outcome: string;
  /** talker | worker */
  readonly route: string;
  /** The first words of the request, or "(private)" when it looked secret. */
  readonly preview: string;
  readonly spanCount: number;
  /** Spans not kept because the per-trace cap was reached. */
  readonly dropped: number;
}

export interface StoredTrace {
  readonly trace: TraceRecord;
  readonly spans: readonly TraceSpanRecord[];
}

function migrate(database: DatabaseSync): void {
  database.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS trace (
      id TEXT PRIMARY KEY, task_id TEXT, session_id TEXT, twin TEXT NOT NULL,
      started_at TEXT NOT NULL, duration_ms INTEGER NOT NULL, outcome TEXT NOT NULL,
      route TEXT NOT NULL, preview TEXT NOT NULL, span_count INTEGER NOT NULL, dropped INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS span (
      trace_id TEXT NOT NULL, id TEXT NOT NULL, parent_id TEXT, kind TEXT NOT NULL, name TEXT NOT NULL,
      start_ms INTEGER NOT NULL, duration_ms INTEGER NOT NULL, status TEXT NOT NULL, attrs TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS span_trace ON span (trace_id, start_ms);
    CREATE INDEX IF NOT EXISTS trace_started ON trace (started_at);
    CREATE INDEX IF NOT EXISTS trace_task ON trace (task_id);
  `);
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0);

function attrsJson(attrs: TraceAttrs): string {
  const json = JSON.stringify(attrs);
  return json.length <= MAX_ATTRS_CHARS ? json : JSON.stringify({ truncated: true });
}

function parseAttrs(value: unknown): TraceAttrs {
  try {
    const parsed = JSON.parse(text(value)) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const out: Record<string, string | number | boolean> = {};
    for (const [key, item] of Object.entries(parsed)) {
      if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') out[key] = item;
    }
    return out;
  } catch {
    return {};
  }
}

function rowToTrace(row: Record<string, unknown>): TraceRecord {
  return {
    id: text(row.id),
    ...(typeof row.task_id === 'string' ? { taskId: row.task_id } : {}),
    ...(typeof row.session_id === 'string' ? { sessionId: row.session_id } : {}),
    twin: text(row.twin),
    startedAt: text(row.started_at),
    durationMs: count(row.duration_ms),
    outcome: text(row.outcome),
    route: text(row.route),
    preview: text(row.preview),
    spanCount: count(row.span_count),
    dropped: count(row.dropped),
  };
}

function rowToSpan(row: Record<string, unknown>): TraceSpanRecord {
  const status = text(row.status);
  return {
    id: text(row.id),
    ...(typeof row.parent_id === 'string' ? { parentId: row.parent_id } : {}),
    kind: text(row.kind),
    name: text(row.name),
    startMs: count(row.start_ms),
    durationMs: count(row.duration_ms),
    status: status === 'error' || status === 'canceled' ? status : 'ok',
    attrs: parseAttrs(row.attrs),
  };
}

export class TraceStore {
  readonly path: string;
  readonly #db: DatabaseSync;

  constructor(dataDirectory: string) {
    mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
    this.path = join(dataDirectory, 'traces.db');
    this.#db = new DatabaseSync(this.path);
    try { chmodSync(this.path, 0o600); } catch { /* best effort */ }
    migrate(this.#db);
  }

  /** Saves a finished trace and its spans in one transaction, then applies retention. */
  save(trace: TraceRecord, spans: readonly TraceSpanRecord[], now: Date = new Date()): void {
    const kept = spans.slice(0, MAX_SPANS_PER_TRACE);
    const dropped = trace.dropped + spans.length - kept.length;
    this.#db.exec('BEGIN');
    try {
      this.#db.prepare(`INSERT OR REPLACE INTO trace
        (id, task_id, session_id, twin, started_at, duration_ms, outcome, route, preview, span_count, dropped)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        trace.id, trace.taskId ?? null, trace.sessionId ?? null, trace.twin.slice(0, 20), trace.startedAt,
        Math.round(trace.durationMs), trace.outcome.slice(0, 60), trace.route.slice(0, 20),
        trace.preview.slice(0, MAX_TEXT_CHARS), kept.length, dropped,
      );
      this.#db.prepare('DELETE FROM span WHERE trace_id = ?').run(trace.id);
      const insert = this.#db.prepare(`INSERT INTO span
        (trace_id, id, parent_id, kind, name, start_ms, duration_ms, status, attrs) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const span of kept) {
        insert.run(
          trace.id, span.id, span.parentId ?? null, span.kind.slice(0, 40), span.name.slice(0, MAX_TEXT_CHARS),
          Math.round(span.startMs), Math.round(span.durationMs), span.status, attrsJson(span.attrs),
        );
      }
      this.#db.exec('COMMIT');
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
    this.prune(now);
  }

  /** Adds a span to a saved trace (work that finishes after the reply, such as the memory write). */
  append(traceId: string, span: TraceSpanRecord): boolean {
    const row = this.#db.prepare('SELECT span_count FROM trace WHERE id = ?').get(traceId) as Record<string, unknown> | undefined;
    if (!row) return false;
    if (count(row.span_count) >= MAX_SPANS_PER_TRACE) {
      this.#db.prepare('UPDATE trace SET dropped = dropped + 1 WHERE id = ?').run(traceId);
      return false;
    }
    this.#db.prepare(`INSERT INTO span
      (trace_id, id, parent_id, kind, name, start_ms, duration_ms, status, attrs) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      traceId, span.id, span.parentId ?? null, span.kind.slice(0, 40), span.name.slice(0, MAX_TEXT_CHARS),
      Math.round(span.startMs), Math.round(span.durationMs), span.status, attrsJson(span.attrs),
    );
    this.#db.prepare('UPDATE trace SET span_count = span_count + 1 WHERE id = ?').run(traceId);
    return true;
  }

  recent(limit = 50): readonly TraceRecord[] {
    const bounded = Math.max(1, Math.min(MAX_TRACES, Math.floor(limit)));
    return this.#db.prepare('SELECT * FROM trace ORDER BY started_at DESC LIMIT ?').all(bounded)
      .map(row => rowToTrace(row as Record<string, unknown>));
  }

  /** One trace by its id or its ledger task id. */
  get(id: string): StoredTrace | undefined {
    const row = this.#db.prepare('SELECT * FROM trace WHERE id = ? OR task_id = ? ORDER BY started_at DESC LIMIT 1')
      .get(id, id) as Record<string, unknown> | undefined;
    if (!row) return undefined;
    const trace = rowToTrace(row);
    const spans = this.#db.prepare('SELECT * FROM span WHERE trace_id = ? ORDER BY start_ms, rowid')
      .all(trace.id).map(span => rowToSpan(span as Record<string, unknown>));
    return { trace, spans };
  }

  /** Retention: newest `MAX_TRACES`, none older than `MAX_AGE_DAYS`, file under `MAX_BYTES`. */
  prune(now: Date = new Date()): void {
    const cutoff = new Date(now.getTime() - MAX_AGE_DAYS * 86_400_000).toISOString();
    this.#db.prepare(`DELETE FROM trace WHERE started_at < ? OR id NOT IN
      (SELECT id FROM trace ORDER BY started_at DESC LIMIT ?)`).run(cutoff, MAX_TRACES);
    this.#db.exec('DELETE FROM span WHERE trace_id NOT IN (SELECT id FROM trace)');
    if (this.sizeBytes() > MAX_BYTES) {
      const total = count((this.#db.prepare('SELECT COUNT(*) AS n FROM trace').get() as Record<string, unknown>).n);
      this.#db.prepare('DELETE FROM trace WHERE id NOT IN (SELECT id FROM trace ORDER BY started_at DESC LIMIT ?)')
        .run(Math.floor(total / 2));
      this.#db.exec('DELETE FROM span WHERE trace_id NOT IN (SELECT id FROM trace)');
      this.#db.exec('VACUUM');
    }
  }

  sizeBytes(): number {
    const pages = this.#db.prepare('PRAGMA page_count').get() as Record<string, unknown>;
    const size = this.#db.prepare('PRAGMA page_size').get() as Record<string, unknown>;
    return count(pages.page_count) * count(size.page_size);
  }

  close(): void {
    this.#db.close();
  }
}
