/**
 * The file knowledge index (spec §4.3): chunks of the owner's files from the
 * folders they approved, in `<data>/knowledge.db` with an FTS5 index and,
 * when embeddings are on, one unit vector per chunk and embedder model.
 * Each file row keeps the size and modification time it was indexed at, so a
 * run re-reads only what changed. Text here came from files: it is data.
 */
import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ftsQuery } from './memory-items.ts';

/** `ok`: chunks stored; `empty`: no text; `skipped`: unreadable, too big, or binary (not retried until it changes). */
export type FileIndexStatus = 'ok' | 'empty' | 'skipped';

export interface IndexedFile {
  readonly path: string;
  readonly size: number;
  readonly mtimeMs: number;
  readonly status: FileIndexStatus;
  readonly chunks: number;
}

export interface FileChunk {
  readonly id: number;
  readonly path: string;
  /** 0-based position of the chunk in its file. */
  readonly ordinal: number;
  readonly text: string;
}

export interface FileIndexStats {
  readonly files: number;
  readonly chunks: number;
  readonly embedded: number;
}

function migrate(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 2000;
    CREATE TABLE IF NOT EXISTS file_doc (
      path TEXT PRIMARY KEY NOT NULL,
      size INTEGER NOT NULL, mtime_ms REAL NOT NULL,
      status TEXT NOT NULL, chunks INTEGER NOT NULL, truncated INTEGER NOT NULL DEFAULT 0,
      indexed_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS file_chunk (
      id INTEGER PRIMARY KEY, path TEXT NOT NULL, ordinal INTEGER NOT NULL, text TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS file_chunk_path ON file_chunk (path);
    CREATE VIRTUAL TABLE IF NOT EXISTS file_chunk_fts USING fts5(text);
    CREATE TABLE IF NOT EXISTS file_vec (
      chunk_id INTEGER NOT NULL, model TEXT NOT NULL, vector BLOB NOT NULL, PRIMARY KEY (chunk_id, model)
    );
  `);
}

const toVector = (bytes: Uint8Array): Float32Array =>
  new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

function rowToChunk(raw: unknown): FileChunk {
  const row = raw as Record<string, unknown>;
  return { id: Number(row.id), path: String(row.path), ordinal: Number(row.ordinal), text: String(row.text) };
}

export class FileIndexStore {
  readonly path: string;
  readonly #db: DatabaseSync;
  readonly #now: () => Date;

  constructor(dataDirectory: string, now: () => Date = () => new Date()) {
    mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
    this.path = join(dataDirectory, 'knowledge.db');
    this.#db = new DatabaseSync(this.path);
    // Chunks are the owner's file contents: owner-only, like the other stores.
    chmodSync(this.path, 0o600);
    this.#now = now;
    migrate(this.#db);
  }

  close(): void {
    this.#db.close();
  }

  /** Every indexed file, by path. */
  files(): ReadonlyMap<string, IndexedFile> {
    const rows = this.#db.prepare('SELECT path, size, mtime_ms, status, chunks FROM file_doc').all() as Record<string, unknown>[];
    return new Map(rows.map(row => [String(row.path), {
      path: String(row.path), size: Number(row.size), mtimeMs: Number(row.mtime_ms),
      status: String(row.status) as FileIndexStatus, chunks: Number(row.chunks),
    }]));
  }

  stats(): FileIndexStats {
    const one = (sql: string): number => Number((this.#db.prepare(sql).get() as { n?: number } | undefined)?.n ?? 0);
    return {
      files: one('SELECT count(*) AS n FROM file_doc'),
      chunks: one('SELECT count(*) AS n FROM file_chunk'),
      embedded: one('SELECT count(DISTINCT chunk_id) AS n FROM file_vec'),
    };
  }

  /** Replaces a file's chunks (and drops their vectors) in one transaction. */
  replace(file: Omit<IndexedFile, 'chunks'>, chunks: readonly string[], truncated: boolean): void {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      this.#drop(file.path);
      this.#db.prepare(`INSERT INTO file_doc (path, size, mtime_ms, status, chunks, truncated, indexed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
        file.path, file.size, file.mtimeMs, file.status, chunks.length, truncated ? 1 : 0, this.#now().toISOString(),
      );
      const insert = this.#db.prepare('INSERT INTO file_chunk (path, ordinal, text) VALUES (?, ?, ?)');
      const insertFts = this.#db.prepare('INSERT INTO file_chunk_fts (rowid, text) VALUES (?, ?)');
      chunks.forEach((text, ordinal) => {
        const id = Number(insert.run(file.path, ordinal, text).lastInsertRowid);
        insertFts.run(id, text);
      });
      this.#db.exec('COMMIT');
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  /** Forgets files (deleted, moved out of an approved folder, or the folder was removed). */
  remove(paths: readonly string[]): void {
    if (paths.length === 0) return;
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      for (const path of paths) this.#drop(path);
      this.#db.exec('COMMIT');
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  #drop(path: string): void {
    const ids = (this.#db.prepare('SELECT id FROM file_chunk WHERE path = ?').all(path) as { id: number }[]).map(row => row.id);
    const dropFts = this.#db.prepare('DELETE FROM file_chunk_fts WHERE rowid = ?');
    const dropVec = this.#db.prepare('DELETE FROM file_vec WHERE chunk_id = ?');
    for (const id of ids) {
      dropFts.run(id);
      dropVec.run(id);
    }
    this.#db.prepare('DELETE FROM file_chunk WHERE path = ?').run(path);
    this.#db.prepare('DELETE FROM file_doc WHERE path = ?').run(path);
  }

  /** Full-text hits, best first. */
  search(text: string, limit: number): readonly FileChunk[] {
    const query = ftsQuery(text);
    if (!query) return [];
    return this.#db.prepare(`SELECT file_chunk.id, file_chunk.path, file_chunk.ordinal, file_chunk.text
      FROM file_chunk_fts JOIN file_chunk ON file_chunk.id = file_chunk_fts.rowid
      WHERE file_chunk_fts MATCH ? ORDER BY bm25(file_chunk_fts) LIMIT ?`).all(query, limit).map(rowToChunk);
  }

  /** Chunks by id (missing ones are left out), in the order asked. */
  chunks(ids: readonly number[]): readonly FileChunk[] {
    const select = this.#db.prepare('SELECT id, path, ordinal, text FROM file_chunk WHERE id = ?');
    return ids.flatMap(id => {
      const row = select.get(id);
      return row ? [rowToChunk(row)] : [];
    });
  }

  /** Chunks with no vector yet for `model`, in file order (the index job embeds these). */
  unembedded(model: string, limit: number): readonly FileChunk[] {
    return this.#db.prepare(`SELECT id, path, ordinal, text FROM file_chunk
      WHERE NOT EXISTS (SELECT 1 FROM file_vec WHERE file_vec.chunk_id = file_chunk.id AND file_vec.model = ?)
      ORDER BY id ASC LIMIT ?`).all(model, limit).map(rowToChunk);
  }

  setVector(chunkId: number, model: string, vector: Float32Array): void {
    this.#db.prepare(`INSERT INTO file_vec (chunk_id, model, vector) VALUES (?, ?, ?)
      ON CONFLICT(chunk_id, model) DO UPDATE SET vector = excluded.vector`)
      .run(chunkId, model, new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength));
  }

  /** The `limit` chunk ids closest to `query` (unit vectors, cosine), best first. Brute force; the chunk cap keeps it small. */
  nearest(model: string, query: Float32Array, limit: number): readonly number[] {
    const best: { id: number; score: number }[] = [];
    for (const raw of this.#db.prepare('SELECT chunk_id, vector FROM file_vec WHERE model = ?').iterate(model)) {
      const row = raw as { chunk_id: number; vector: Uint8Array };
      const vector = toVector(row.vector);
      let score = 0;
      const length = Math.min(vector.length, query.length);
      for (let index = 0; index < length; index += 1) score += vector[index]! * query[index]!;
      if (best.length < limit || score > best[best.length - 1]!.score) {
        best.push({ id: Number(row.chunk_id), score });
        best.sort((a, b) => b.score - a.score);
        if (best.length > limit) best.pop();
      }
    }
    return best.map(entry => entry.id);
  }
}
