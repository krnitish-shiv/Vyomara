/** Conversation sessions: the `sessions` and `session_messages` tables, message validation and list summaries. */
import { Buffer } from 'node:buffer';
import type { DatabaseSync } from 'node:sqlite';
import type { SessionMessage } from '../session/session.ts';
import { Session } from '../session/session.ts';
import {
  PersistenceError,
  assertUuid,
  exactKeys,
  isRecord,
  maximumSessionBytes,
  maximumSessionMessages,
} from './db.ts';

export interface StoredSessionSummary {
  readonly id: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly messageCount: number;
  /** The first thing the user asked, shortened. */
  readonly title?: string;
  /** The last final reply, shortened. */
  readonly preview?: string;
  /** The project folder the conversation worked in, if any. */
  readonly project?: string;
  readonly pinned: boolean;
}

/** Most characters in a name the owner gives a conversation. */
export const MAX_SESSION_TITLE_CHARS = 120;

/** Shorten stored text for a list: drop app notes and footers, collapse whitespace. */
export function summaryText(value: unknown, maxChars: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value
    .replace(/^\[Note from the Vyomara app:[^\]]*\]\s*/u, '')
    .replace(/\n*\s*-{3,}\s*\n+\s*\**Verified actions\**[\s\S]*$/iu, '')
    .replace(/[`*_#>]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  if (text === '') return undefined;
  return text.length > maxChars ? `${text.slice(0, maxChars - 1).trimEnd()}…` : text;
}

function validToolCalls(value: unknown): value is SessionMessage & {
  readonly role: 'assistant';
  readonly kind: 'tool-call';
} {
  return isRecord(value) &&
    value.role === 'assistant' &&
    value.kind === 'tool-call' &&
    exactKeys(value, ['role', 'kind', 'content', 'toolCalls']) &&
    typeof value.content === 'string' &&
    Array.isArray(value.toolCalls) &&
    value.toolCalls.every(call =>
      isRecord(call) &&
      exactKeys(call, ['toolId', 'arguments']) &&
      typeof call.toolId === 'string' &&
      /^[a-z][a-z0-9_.-]{0,63}$/.test(call.toolId) &&
      isRecord(call.arguments));
}

/** True for a message shape the session store accepts; anything else is refused on load and in backups. */
export function validSessionMessage(value: unknown): value is SessionMessage {
  if (!isRecord(value)) return false;
  if (value.role === 'user') {
    if (typeof value.content !== 'string') return false;
    return exactKeys(value, ['role', 'content']) ||
      (exactKeys(value, ['role', 'content', 'context']) && typeof value.context === 'string');
  }
  if (value.role === 'assistant' && value.kind === undefined) {
    return exactKeys(value, ['role', 'content']) && typeof value.content === 'string';
  }
  if (value.role === 'tool') {
    return exactKeys(value, ['role', 'toolId', 'content']) &&
      typeof value.toolId === 'string' &&
      /^[a-z][a-z0-9_.-]{0,63}$/.test(value.toolId) &&
      typeof value.content === 'string';
  }
  if (value.role === 'assistant' && value.kind === 'tool-call') {
    return validToolCalls(value);
  }
  return false;
}

export class SessionRepository {
  readonly #database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.#database = database;
  }

  getSession(id: string): Session {
    assertUuid(id);
    const exists = this.#database.prepare('SELECT id FROM sessions WHERE id = ?').get(id);
    if (!exists) throw new PersistenceError('The requested session was not found.', 'not-found');
    const size = this.#database.prepare(`
      SELECT COUNT(*) AS message_count,
             COALESCE(SUM(length(CAST(message_json AS BLOB))), 0) AS total_bytes
      FROM session_messages
      WHERE session_id = ?
    `).get(id);
    if (!isRecord(size) ||
      typeof size.message_count !== 'number' ||
      typeof size.total_bytes !== 'number' ||
      size.message_count > maximumSessionMessages ||
      size.total_bytes > maximumSessionBytes) {
      throw new PersistenceError(
        'Stored session history exceeds the supported size limit and was not loaded.',
        'invalid-data',
      );
    }
    const rows = this.#database.prepare(
      'SELECT message_json FROM session_messages WHERE session_id = ? ORDER BY ordinal',
    ).all(id);
    const messages = rows.map(row => {
      if (!isRecord(row) || typeof row.message_json !== 'string') {
        throw new PersistenceError('Stored session data is invalid and was not changed.', 'invalid-data');
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(row.message_json);
      } catch {
        throw new PersistenceError('Stored session data is invalid and was not changed.', 'invalid-data');
      }
      if (!validSessionMessage(parsed)) {
        throw new PersistenceError('Stored session data is invalid and was not changed.', 'invalid-data');
      }
      return parsed;
    });
    return new Session(id, messages);
  }

  saveSession(session: Session): void {
    assertUuid(session.id);
    const now = new Date().toISOString();
    const messages = session.messages();
    let serializedMessages: string[];
    try {
      serializedMessages = messages.map(message => JSON.stringify(message));
    } catch {
      throw new PersistenceError('Session history contains data that cannot be stored safely.', 'invalid-data');
    }
    if (
      serializedMessages.length > maximumSessionMessages ||
      serializedMessages.reduce((total, message) => total + Buffer.byteLength(message), 0) > maximumSessionBytes
    ) {
      throw new PersistenceError(
        `Session history exceeded the limit of ${maximumSessionMessages} messages or ${maximumSessionBytes} bytes. Start a new session.`,
        'invalid-data',
      );
    }
    this.#database.exec('BEGIN IMMEDIATE');
    try {
      this.#database.prepare(
        `INSERT INTO sessions (id, created_at, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at`,
      ).run(session.id, now, now);
      this.#database.prepare('DELETE FROM session_messages WHERE session_id = ?').run(session.id);
      const insert = this.#database.prepare(
        'INSERT INTO session_messages (session_id, ordinal, message_json) VALUES (?, ?, ?)',
      );
      serializedMessages.forEach((message, ordinal) => {
        insert.run(session.id, ordinal, message);
      });
      this.#database.exec('COMMIT');
    } catch {
      this.#database.exec('ROLLBACK');
      throw new PersistenceError('Session history could not be saved safely.', 'database-error');
    }
  }

  listSessions(): readonly StoredSessionSummary[] {
    return this.#database.prepare(`
      SELECT s.id, s.created_at, s.updated_at, s.project, s.pinned, s.custom_title, COUNT(m.ordinal) AS message_count,
        (SELECT substr(json_extract(f.message_json, '$.content'), 1, 600) FROM session_messages AS f
          WHERE f.session_id = s.id AND json_extract(f.message_json, '$.role') = 'user'
          ORDER BY f.ordinal LIMIT 1) AS title,
        (SELECT substr(json_extract(l.message_json, '$.content'), 1, 600) FROM session_messages AS l
          WHERE l.session_id = s.id AND json_extract(l.message_json, '$.role') = 'assistant'
            AND json_extract(l.message_json, '$.kind') IS NULL
          ORDER BY l.ordinal DESC LIMIT 1) AS preview
      FROM sessions AS s
      LEFT JOIN session_messages AS m ON m.session_id = s.id
      GROUP BY s.id
      ORDER BY s.pinned DESC, s.updated_at DESC, s.id
    `).all().map(row => {
      if (!isRecord(row) ||
        typeof row.id !== 'string' ||
        typeof row.created_at !== 'string' ||
        typeof row.updated_at !== 'string' ||
        typeof row.message_count !== 'number') {
        throw new PersistenceError('Stored session index is invalid.', 'invalid-data');
      }
      const title = typeof row.custom_title === 'string' ? row.custom_title : summaryText(row.title, 90);
      const preview = summaryText(row.preview, 140);
      return {
        id: row.id,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        messageCount: row.message_count,
        ...(title === undefined ? {} : { title }),
        ...(preview === undefined ? {} : { preview }),
        ...(typeof row.project === 'string' ? { project: row.project } : {}),
        pinned: row.pinned === 1,
      };
    });
  }

  /** Records the project a conversation works in (undefined clears it). */
  setSessionProject(id: string, project: string | undefined): void {
    assertUuid(id);
    if (project !== undefined && (project.length < 1 || project.length > 1024)) throw new PersistenceError('Project path is invalid.', 'invalid-data');
    this.#database.prepare('UPDATE sessions SET project = ? WHERE id = ?').run(project ?? null, id);
  }

  setSessionPinned(id: string, pinned: boolean): boolean {
    assertUuid(id);
    return this.#database.prepare('UPDATE sessions SET pinned = ? WHERE id = ?').run(pinned ? 1 : 0, id).changes > 0;
  }

  /** The owner's name for a conversation; an empty name goes back to the first question. */
  renameSession(id: string, title: string): boolean {
    assertUuid(id);
    const clean = title.replace(/\s+/gu, ' ').trim();
    if (clean.length > MAX_SESSION_TITLE_CHARS) throw new PersistenceError(`A conversation name has at most ${MAX_SESSION_TITLE_CHARS} characters.`, 'invalid-data');
    return this.#database.prepare('UPDATE sessions SET custom_title = ? WHERE id = ?').run(clean === '' ? null : clean, id).changes > 0;
  }

  deleteSession(id: string): boolean {
    assertUuid(id);
    return this.#database.prepare('DELETE FROM sessions WHERE id = ?').run(id).changes > 0;
  }
}
