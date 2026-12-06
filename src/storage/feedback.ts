/**
 * Reply feedback (code-organisation §5.3): 👍/👎 plus an optional note on a
 * reply, in its own SQLite file (`feedback.db`). Every 👎 is an eval
 * candidate: `candidates()` lists them with the request and the reply so they
 * can be turned into eval cases. It stays in the data folder like the
 * conversations it comes from; text that looks like a secret is never kept.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { looksSecret } from './memory-store.ts';

export type FeedbackRating = 'up' | 'down';

export interface NewFeedback {
  readonly rating: FeedbackRating;
  /** The reply's id in the window (one rating per reply: a new one replaces it). */
  readonly replyId: string;
  readonly sessionId?: string;
  readonly twin?: string;
  readonly note?: string;
  /** What the owner asked. */
  readonly prompt?: string;
  readonly reply?: string;
}

export interface Feedback extends NewFeedback {
  readonly id: string;
  readonly at: string;
}

export const MAX_NOTE_CHARS = 1_000;
const MAX_TEXT_CHARS = 8_000;

/** Kept text: trimmed, capped, and dropped entirely when it looks like a password or key. */
function keep(text: string | undefined, max: number): string | undefined {
  const clean = text?.trim();
  if (!clean || looksSecret(clean)) return undefined;
  return clean.slice(0, max);
}

export class FeedbackStore {
  readonly path: string;
  readonly #db: DatabaseSync;
  readonly #now: () => Date;

  constructor(dataDirectory: string, now: () => Date = () => new Date()) {
    mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
    this.path = join(dataDirectory, 'feedback.db');
    this.#db = new DatabaseSync(this.path);
    this.#now = now;
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS feedback (
        id TEXT PRIMARY KEY, at TEXT NOT NULL, rating TEXT NOT NULL, reply_id TEXT NOT NULL UNIQUE,
        session_id TEXT, twin TEXT, note TEXT, prompt TEXT, reply TEXT
      );
      CREATE INDEX IF NOT EXISTS feedback_rating ON feedback (rating, at);
    `);
  }

  /** Saves a rating; rating the same reply again replaces the earlier one. */
  record(input: NewFeedback): Feedback {
    if (input.rating !== 'up' && input.rating !== 'down') throw new Error('Rate a reply up or down.');
    if (input.replyId.trim() === '') throw new Error('Choose a reply to rate.');
    const note = keep(input.note, MAX_NOTE_CHARS);
    const prompt = keep(input.prompt, MAX_TEXT_CHARS);
    const reply = keep(input.reply, MAX_TEXT_CHARS);
    const id = randomUUID();
    const at = this.#now().toISOString();
    this.#db.prepare(`INSERT INTO feedback (id, at, rating, reply_id, session_id, twin, note, prompt, reply)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(reply_id) DO UPDATE SET id = excluded.id, at = excluded.at, rating = excluded.rating,
        session_id = excluded.session_id, twin = excluded.twin, note = excluded.note, prompt = excluded.prompt, reply = excluded.reply`)
      .run(id, at, input.rating, input.replyId, input.sessionId ?? null, input.twin ?? null, note ?? null, prompt ?? null, reply ?? null);
    return {
      id, at, rating: input.rating, replyId: input.replyId,
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      ...(input.twin ? { twin: input.twin } : {}),
      ...(note ? { note } : {}), ...(prompt ? { prompt } : {}), ...(reply ? { reply } : {}),
    };
  }

  /** Every 👎, newest first: the eval candidates. */
  candidates(limit = 500): readonly Feedback[] {
    return this.#db.prepare("SELECT * FROM feedback WHERE rating = 'down' ORDER BY at DESC LIMIT ?").all(limit).map(raw => {
      const row = raw as Record<string, unknown>;
      const optional = (value: unknown) => (typeof value === 'string' ? value : undefined);
      const sessionId = optional(row.session_id);
      const twin = optional(row.twin);
      const note = optional(row.note);
      const prompt = optional(row.prompt);
      const reply = optional(row.reply);
      return {
        id: String(row.id), at: String(row.at), rating: 'down' as const, replyId: String(row.reply_id),
        ...(sessionId ? { sessionId } : {}), ...(twin ? { twin } : {}), ...(note ? { note } : {}),
        ...(prompt ? { prompt } : {}), ...(reply ? { reply } : {}),
      };
    });
  }

  close(): void {
    this.#db.close();
  }
}
