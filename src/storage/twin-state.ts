/**
 * Each twin's living state (`twin-state.db`): the mood numbers of spec §5 with
 * a log of the events that moved them, and the evolving self of spec §3.2
 * with its changelog. Rows only; the rules (decay, caps, the weekly limit)
 * live in empire/twins. Kept apart from the main store so its backups and
 * migrations stay untouched, like tasks.db and memory.db.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { TwinId } from './memory-items.ts';

/** The stored mood of one twin (numbers stay in code and storage; the owner never sees them). */
export interface MoodRow {
  readonly twin: TwinId;
  readonly valence: number;
  readonly arousal: number;
  readonly bondUser: number;
  readonly bondTwin: number;
  /** The event behind the latest change, for the "why" line. */
  readonly causeEvent?: string;
  readonly causeNote?: string;
  readonly causeAt?: string;
  /** When the numbers were last decayed and written. */
  readonly updatedAt: string;
  /** When the owner last sent this twin a request (for "user_away_3d" / "user_returned"). */
  readonly lastSeenAt?: string;
}

/** One event that moved a twin's mood: what, when, and by how much. */
export interface MoodEventRow {
  readonly twin: TwinId;
  readonly event: string;
  readonly note?: string;
  readonly at: string;
  readonly deltaValence: number;
  readonly deltaArousal: number;
}

export type SelfChangeBy = 'owner' | 'reflection' | 'revert';

/** One entry in a twin's evolving-self changelog. */
export interface SelfChangeRow {
  readonly id: string;
  readonly twin: TwinId;
  readonly at: string;
  readonly by: SelfChangeBy;
  readonly summary: string;
  readonly before: string;
  readonly after: string;
  /** The change that undid this one, when the owner reverted it. */
  readonly revertedBy?: string;
}

/** The mood event log keeps the newest entries per twin. */
export const MAX_MOOD_EVENTS = 500;
/** The changelog keeps the newest entries per twin. */
export const MAX_SELF_CHANGES = 200;
const MAX_NOTE_CHARS = 200;
const MAX_SUMMARY_CHARS = 200;
const MAX_SELF_STORED_CHARS = 4_000;

function migrate(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS mood_state (
      twin TEXT PRIMARY KEY, valence REAL NOT NULL, arousal REAL NOT NULL,
      bond_user REAL NOT NULL, bond_twin REAL NOT NULL,
      cause_event TEXT, cause_note TEXT, cause_at TEXT,
      updated_at TEXT NOT NULL, last_seen_at TEXT
    );
    CREATE TABLE IF NOT EXISTS mood_event (
      twin TEXT NOT NULL, event TEXT NOT NULL, note TEXT, at TEXT NOT NULL,
      delta_valence REAL NOT NULL, delta_arousal REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS mood_event_twin ON mood_event (twin, at);
    CREATE TABLE IF NOT EXISTS self_state (twin TEXT PRIMARY KEY, text TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS self_change (
      id TEXT PRIMARY KEY, twin TEXT NOT NULL, at TEXT NOT NULL, by TEXT NOT NULL,
      summary TEXT NOT NULL, before TEXT NOT NULL, after TEXT NOT NULL, reverted_by TEXT
    );
    CREATE INDEX IF NOT EXISTS self_change_twin ON self_change (twin, at);
  `);
}

const optional = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);
const finite = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

export class TwinStateStore {
  readonly path: string;
  readonly #db: DatabaseSync;

  constructor(dataDirectory: string) {
    mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
    this.path = join(dataDirectory, 'twin-state.db');
    this.#db = new DatabaseSync(this.path);
    migrate(this.#db);
  }

  mood(twin: TwinId): MoodRow | undefined {
    const raw = this.#db.prepare('SELECT * FROM mood_state WHERE twin = ?').get(twin) as Record<string, unknown> | undefined;
    if (!raw) return undefined;
    const causeEvent = optional(raw.cause_event);
    const causeNote = optional(raw.cause_note);
    const causeAt = optional(raw.cause_at);
    const lastSeenAt = optional(raw.last_seen_at);
    return {
      twin,
      valence: finite(raw.valence, 0),
      arousal: finite(raw.arousal, 0),
      bondUser: finite(raw.bond_user, 0.5),
      bondTwin: finite(raw.bond_twin, 0.8),
      ...(causeEvent ? { causeEvent } : {}),
      ...(causeNote ? { causeNote } : {}),
      ...(causeAt ? { causeAt } : {}),
      updatedAt: String(raw.updated_at),
      ...(lastSeenAt ? { lastSeenAt } : {}),
    };
  }

  saveMood(row: MoodRow): void {
    this.#db.prepare(`INSERT INTO mood_state (twin, valence, arousal, bond_user, bond_twin, cause_event, cause_note, cause_at, updated_at, last_seen_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (twin) DO UPDATE SET valence = excluded.valence, arousal = excluded.arousal,
        bond_user = excluded.bond_user, bond_twin = excluded.bond_twin, cause_event = excluded.cause_event,
        cause_note = excluded.cause_note, cause_at = excluded.cause_at, updated_at = excluded.updated_at,
        last_seen_at = excluded.last_seen_at`)
      .run(row.twin, row.valence, row.arousal, row.bondUser, row.bondTwin, row.causeEvent ?? null,
        row.causeNote?.slice(0, MAX_NOTE_CHARS) ?? null, row.causeAt ?? null, row.updatedAt, row.lastSeenAt ?? null);
  }

  /** Appends to the event log and keeps only the newest MAX_MOOD_EVENTS for that twin. */
  addMoodEvent(row: MoodEventRow): void {
    this.#db.prepare('INSERT INTO mood_event (twin, event, note, at, delta_valence, delta_arousal) VALUES (?, ?, ?, ?, ?, ?)')
      .run(row.twin, row.event, row.note?.slice(0, MAX_NOTE_CHARS) ?? null, row.at, row.deltaValence, row.deltaArousal);
    this.#db.prepare(`DELETE FROM mood_event WHERE twin = ? AND rowid NOT IN
      (SELECT rowid FROM mood_event WHERE twin = ? ORDER BY rowid DESC LIMIT ?)`).run(row.twin, row.twin, MAX_MOOD_EVENTS);
  }

  /** Newest first. */
  moodEvents(twin: TwinId, limit = 20): readonly MoodEventRow[] {
    return this.#db.prepare('SELECT * FROM mood_event WHERE twin = ? ORDER BY rowid DESC LIMIT ?').all(twin, limit).map(raw => {
      const row = raw as Record<string, unknown>;
      const note = optional(row.note);
      return {
        twin,
        event: String(row.event),
        ...(note ? { note } : {}),
        at: String(row.at),
        deltaValence: finite(row.delta_valence, 0),
        deltaArousal: finite(row.delta_arousal, 0),
      };
    });
  }

  selfText(twin: TwinId): string | undefined {
    const raw = this.#db.prepare('SELECT text FROM self_state WHERE twin = ?').get(twin) as { text?: unknown } | undefined;
    return typeof raw?.text === 'string' ? raw.text : undefined;
  }

  /** Writes the new self text and its changelog entry together; returns the entry. */
  changeSelf(change: Omit<SelfChangeRow, 'id' | 'revertedBy'>, reverts?: string): SelfChangeRow {
    const id = randomUUID();
    const entry: SelfChangeRow = {
      ...change,
      id,
      summary: change.summary.slice(0, MAX_SUMMARY_CHARS),
      before: change.before.slice(0, MAX_SELF_STORED_CHARS),
      after: change.after.slice(0, MAX_SELF_STORED_CHARS),
    };
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      this.#db.prepare(`INSERT INTO self_state (twin, text, updated_at) VALUES (?, ?, ?)
        ON CONFLICT (twin) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at`).run(entry.twin, entry.after, entry.at);
      this.#db.prepare('INSERT INTO self_change (id, twin, at, by, summary, before, after) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id, entry.twin, entry.at, entry.by, entry.summary, entry.before, entry.after);
      if (reverts) this.#db.prepare('UPDATE self_change SET reverted_by = ? WHERE id = ? AND twin = ?').run(id, reverts, entry.twin);
      this.#db.prepare(`DELETE FROM self_change WHERE twin = ? AND id NOT IN
        (SELECT id FROM self_change WHERE twin = ? ORDER BY at DESC, rowid DESC LIMIT ?)`).run(entry.twin, entry.twin, MAX_SELF_CHANGES);
      this.#db.exec('COMMIT');
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
    return entry;
  }

  /** Newest first. */
  selfChanges(twin: TwinId, limit = 50): readonly SelfChangeRow[] {
    return this.#db.prepare('SELECT * FROM self_change WHERE twin = ? ORDER BY at DESC, rowid DESC LIMIT ?').all(twin, limit).map(raw => {
      const row = raw as Record<string, unknown>;
      const revertedBy = optional(row.reverted_by);
      return {
        id: String(row.id),
        twin,
        at: String(row.at),
        by: String(row.by) as SelfChangeBy,
        summary: String(row.summary),
        before: String(row.before),
        after: String(row.after),
        ...(revertedBy ? { revertedBy } : {}),
      };
    });
  }

  selfChange(twin: TwinId, id: string): SelfChangeRow | undefined {
    return this.selfChanges(twin, MAX_SELF_CHANGES).find(change => change.id === id);
  }

  close(): void {
    this.#db.close();
  }
}
