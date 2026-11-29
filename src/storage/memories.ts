/** The legacy `memories` table (plain notes), plus deleting all sessions and memories together. */
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { PersistenceError, assertUuid, isRecord, maximumMemoryChars } from './db.ts';

export interface StoredMemorySummary {
  readonly id: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export class MemoryRepository {
  readonly #database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.#database = database;
  }

  saveMemory(content: string): string {
    if (content.trim() === '' || content.length > maximumMemoryChars) {
      throw new PersistenceError(
        `Memory must contain between 1 and ${maximumMemoryChars} characters.`,
        'invalid-data',
      );
    }
    const id = randomUUID();
    const now = new Date().toISOString();
    this.#database.prepare(
      'INSERT INTO memories (id, content, created_at, updated_at) VALUES (?, ?, ?, ?)',
    ).run(id, content, now, now);
    return id;
  }

  listMemories(): readonly StoredMemorySummary[] {
    return this.#database.prepare(
      'SELECT id, created_at, updated_at FROM memories ORDER BY created_at DESC, id',
    ).all().map(row => {
      if (!isRecord(row) ||
        typeof row.id !== 'string' ||
        typeof row.created_at !== 'string' ||
        typeof row.updated_at !== 'string') {
        throw new PersistenceError('Stored memory index is invalid.', 'invalid-data');
      }
      return { id: row.id, createdAt: row.created_at, updatedAt: row.updated_at };
    });
  }

  getMemory(id: string): string {
    assertUuid(id);
    const row = this.#database.prepare('SELECT content FROM memories WHERE id = ?').get(id);
    if (!isRecord(row) || typeof row.content !== 'string') {
      throw new PersistenceError('The requested memory was not found.', 'not-found');
    }
    return row.content;
  }

  deleteMemory(id: string): boolean {
    assertUuid(id);
    return this.#database.prepare('DELETE FROM memories WHERE id = ?').run(id).changes > 0;
  }

  /** Spans both tables in one transaction, so it lives with the memories rather than the sessions. */
  deleteAllSessionsAndMemories(): { readonly sessionsDeleted: number; readonly memoriesDeleted: number } {
    this.#database.exec('BEGIN IMMEDIATE');
    try {
      const sessionsDeleted = Number(this.#database.prepare('DELETE FROM sessions').run().changes);
      const memoriesDeleted = Number(this.#database.prepare('DELETE FROM memories').run().changes);
      if (!Number.isSafeInteger(sessionsDeleted) || !Number.isSafeInteger(memoriesDeleted)) {
        throw new Error('Deleted record count exceeds the supported range.');
      }
      this.#database.exec('COMMIT');
      return { sessionsDeleted, memoriesDeleted };
    } catch {
      this.#database.exec('ROLLBACK');
      throw new PersistenceError(
        'Local conversations and memories could not be deleted safely.',
        'database-error',
      );
    }
  }
}
