/**
 * The twins' memory (spec §4): one table in `memory.db` plus an FTS5 index.
 * Privacy is enforced here, in SQL, before any search: a twin can never read
 * the other twin's private vault or anything kept secret from them, whatever
 * the prompt says. Deleting is soft and cascades to items derived from it.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type TwinId = 'vyom' | 'vyomara';
export type MemoryOwner = TwinId | 'shared';
export type MemoryKind = 'fact' | 'episode' | 'diary' | 'reflection' | 'feeling' | 'promise' | 'plan' | 'fiction';
export type MemorySubject = 'user' | TwinId | 'world';
export type MemoryVisibility = 'private' | 'twin_shared' | 'household';
export type MemorySource = 'user_said' | 'twin_said' | 'twin_observed' | 'inferred' | 'reflection' | 'user_edited' | 'fiction';

export interface NewMemoryItem {
  readonly kind: MemoryKind;
  readonly owner: MemoryOwner;
  readonly subject: MemorySubject;
  readonly visibility: MemoryVisibility;
  readonly heardBy: readonly TwinId[];
  readonly source: MemorySource;
  readonly secretFrom?: readonly TwinId[];
  readonly text: string;
  readonly textRaw?: string;
  readonly keywords?: string;
  /** 1..10, rated once at write. */
  readonly importance: number;
  readonly valence?: number;
  readonly project?: string;
  readonly validFrom?: string;
  readonly derivedFromIds?: readonly string[];
}

export interface MemoryItem extends NewMemoryItem {
  readonly id: string;
  readonly learnedAt: string;
  readonly validTo?: string;
  readonly supersedesId?: string;
  readonly pinned: boolean;
  readonly hidden: boolean;
  readonly accessCount: number;
  /** When a search last recalled it; absent until then (retrieval falls back to `learnedAt`). */
  readonly lastAccessedAt?: string;
}

const VISIBILITY_RANK: Readonly<Record<MemoryVisibility, number>> = { private: 0, twin_shared: 1, household: 2 };

/** Derived items take the strictest visibility of their sources (spec §4.2). */
export function strictestVisibility(values: readonly MemoryVisibility[]): MemoryVisibility {
  return values.reduce((strictest, value) => (VISIBILITY_RANK[value] < VISIBILITY_RANK[strictest] ? value : strictest), 'household' as MemoryVisibility);
}

export function otherTwin(twin: TwinId): TwinId {
  return twin === 'vyom' ? 'vyomara' : 'vyom';
}

/**
 * What `:me` may see. Kept as one SQL fragment so every read path uses it:
 * own items, shared items, the other twin's items only when shared with the
 * twin or the household, and never anything kept secret from `:me`.
 */
export const ACCESS_RULE = `deleted_at IS NULL AND user_hidden = 0
  AND (owner = :me OR owner = 'shared' OR (owner = :other AND visibility IN ('twin_shared', 'household')))
  AND NOT (secret_from IS NOT NULL AND EXISTS (SELECT 1 FROM json_each(secret_from) WHERE value = :me))
  AND valid_to IS NULL`;

function migrate(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS memory_item (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL, owner TEXT NOT NULL, subject TEXT NOT NULL, visibility TEXT NOT NULL,
      heard_by TEXT NOT NULL, source TEXT NOT NULL, secret_from TEXT,
      text TEXT NOT NULL, text_raw TEXT, keywords TEXT,
      importance INTEGER NOT NULL, valence REAL, project TEXT,
      valid_from TEXT, valid_to TEXT,
      learned_at TEXT NOT NULL, last_accessed_at TEXT, access_count INTEGER NOT NULL DEFAULT 0,
      supersedes_id TEXT, derived_from_ids TEXT,
      user_pinned INTEGER NOT NULL DEFAULT 0, user_hidden INTEGER NOT NULL DEFAULT 0, deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS memory_owner ON memory_item (owner, visibility);
    CREATE TABLE IF NOT EXISTS memory_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(id UNINDEXED, text, keywords, text_raw);
    -- The knowledge index (spec §4.3): one unit vector per item and embedder model.
    CREATE TABLE IF NOT EXISTS memory_vec (id TEXT NOT NULL, model TEXT NOT NULL, vector BLOB NOT NULL, PRIMARY KEY (id, model));
  `);
}

const parseList = (value: unknown): string[] => {
  if (typeof value !== 'string' || value === '') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
};

function rowToItem(raw: unknown): MemoryItem {
  const row = raw as Record<string, unknown>;
  const optional = (key: string): string | undefined => (typeof row[key] === 'string' ? row[key] as string : undefined);
  const secretFrom = parseList(row.secret_from) as TwinId[];
  const derived = parseList(row.derived_from_ids);
  return {
    id: String(row.id),
    kind: String(row.kind) as MemoryKind,
    owner: String(row.owner) as MemoryOwner,
    subject: String(row.subject) as MemorySubject,
    visibility: String(row.visibility) as MemoryVisibility,
    heardBy: parseList(row.heard_by) as TwinId[],
    source: String(row.source) as MemorySource,
    ...(secretFrom.length > 0 ? { secretFrom } : {}),
    text: String(row.text),
    ...(optional('text_raw') ? { textRaw: optional('text_raw')! } : {}),
    ...(optional('keywords') ? { keywords: optional('keywords')! } : {}),
    importance: Number(row.importance),
    ...(typeof row.valence === 'number' ? { valence: row.valence } : {}),
    ...(optional('project') ? { project: optional('project')! } : {}),
    ...(optional('valid_from') ? { validFrom: optional('valid_from')! } : {}),
    ...(optional('valid_to') ? { validTo: optional('valid_to')! } : {}),
    ...(optional('supersedes_id') ? { supersedesId: optional('supersedes_id')! } : {}),
    ...(derived.length > 0 ? { derivedFromIds: derived } : {}),
    learnedAt: String(row.learned_at),
    pinned: Number(row.user_pinned) === 1,
    hidden: Number(row.user_hidden) === 1,
    accessCount: Number(row.access_count) || 0,
    ...(optional('last_accessed_at') ? { lastAccessedAt: optional('last_accessed_at')! } : {}),
  };
}

/** FTS5 query from free text: words only, each quoted, any of them may match. */
export function ftsQuery(text: string): string | undefined {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [];
  if (words.length === 0) return undefined;
  return [...new Set(words)].slice(0, 12).map(word => `"${word}"`).join(' OR ');
}

export class MemoryItemStore {
  readonly path: string;
  readonly #db: DatabaseSync;
  readonly #now: () => Date;

  constructor(dataDirectory: string, now: () => Date = () => new Date()) {
    mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
    this.path = join(dataDirectory, 'memory.db');
    this.#db = new DatabaseSync(this.path);
    this.#now = now;
    migrate(this.#db);
  }

  /** Adds an item. Derived items inherit the strictest visibility of their sources. */
  add(item: NewMemoryItem): MemoryItem {
    const id = randomUUID();
    const learnedAt = this.#now().toISOString();
    let visibility = item.visibility;
    let secretFrom = [...(item.secretFrom ?? [])];
    if (item.derivedFromIds && item.derivedFromIds.length > 0) {
      const sources = this.#byIds(item.derivedFromIds);
      visibility = strictestVisibility([visibility, ...sources.map(source => source.visibility)]);
      secretFrom = [...new Set([...secretFrom, ...sources.flatMap(source => source.secretFrom ?? [])])];
    }
    const importance = Math.max(1, Math.min(10, Math.round(item.importance)));
    this.#db.prepare(`INSERT INTO memory_item (
      id, kind, owner, subject, visibility, heard_by, source, secret_from, text, text_raw, keywords,
      importance, valence, project, valid_from, learned_at, derived_from_ids
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, item.kind, item.owner, item.subject, visibility, JSON.stringify(item.heardBy), item.source,
      secretFrom.length > 0 ? JSON.stringify(secretFrom) : null,
      item.text, item.textRaw ?? null, item.keywords ?? null, importance, item.valence ?? null,
      item.project ?? null, item.validFrom ?? null, learnedAt,
      item.derivedFromIds && item.derivedFromIds.length > 0 ? JSON.stringify(item.derivedFromIds) : null,
    );
    this.#db.prepare('INSERT INTO memory_fts (id, text, keywords, text_raw) VALUES (?, ?, ?, ?)')
      .run(id, item.text, item.keywords ?? '', item.textRaw ?? '');
    return this.get(id)!;
  }

  get(id: string): MemoryItem | undefined {
    const row = this.#db.prepare('SELECT * FROM memory_item WHERE id = ?').get(id);
    return row ? rowToItem(row) : undefined;
  }

  /** Everything `me` may see, newest first (no search). */
  visibleTo(me: TwinId, limit = 200): readonly MemoryItem[] {
    return this.#db.prepare(`SELECT * FROM memory_item WHERE ${ACCESS_RULE} ORDER BY learned_at DESC LIMIT :limit`)
      .all({ me, other: otherTwin(me), limit }).map(rowToItem);
  }

  /**
   * What `me` may see that was learned in [since, until) (ISO times), oldest first.
   * The nightly reflection and diary read only this, so they never see what `me` may not.
   */
  visibleBetween(me: TwinId, since: string, until: string, limit = 200): readonly MemoryItem[] {
    return this.#db.prepare(`SELECT * FROM memory_item WHERE ${ACCESS_RULE}
      AND learned_at >= :since AND learned_at < :until ORDER BY learned_at ASC LIMIT :limit`)
      .all({ me, other: otherTwin(me), since, until, limit }).map(rowToItem);
  }

  /** Live items of one kind owned by `owner` learned at or after `since` (the fiction cap counts these). */
  countOwnedSince(owner: MemoryOwner, kind: MemoryKind, since: string): number {
    const row = this.#db.prepare(`SELECT COUNT(*) AS n FROM memory_item
      WHERE deleted_at IS NULL AND owner = ? AND kind = ? AND learned_at >= ?`).get(owner, kind, since) as { n?: unknown } | undefined;
    return Number(row?.n ?? 0);
  }

  /**
   * Episodes the weekly archive may reduce to a summary (spec §4.5): learned before
   * `before`, importance <= `maxImportance`, never recalled, and never one of the
   * kinds or marks that are never auto-forgotten (pinned, promises, secrets, importance >= 8).
   */
  archiveCandidates(before: string, maxImportance = 3, limit = 500): readonly MemoryItem[] {
    return this.#db.prepare(`SELECT * FROM memory_item
      WHERE deleted_at IS NULL AND valid_to IS NULL AND kind = 'episode'
        AND learned_at < ? AND importance <= ? AND importance < 8 AND access_count = 0
        AND user_pinned = 0 AND (secret_from IS NULL OR secret_from = '[]')
      ORDER BY learned_at ASC LIMIT ?`).all(before, Math.min(maxImportance, 7), limit).map(rowToItem);
  }

  /**
   * Live facts that a near-duplicate merge may consider: never pinned, promises or secrets.
   * Owned by `owner`, newest first.
   */
  mergeCandidates(owner: MemoryOwner, limit = 500): readonly MemoryItem[] {
    return this.#db.prepare(`SELECT * FROM memory_item
      WHERE deleted_at IS NULL AND valid_to IS NULL AND kind = 'fact' AND owner = ?
        AND user_pinned = 0 AND importance < 8 AND (secret_from IS NULL OR secret_from = '[]')
      ORDER BY learned_at DESC LIMIT ?`).all(owner, limit).map(rowToItem);
  }

  /**
   * Retires items without the cascade of `forget`: used when the weekly jobs fold
   * items into a summary or a newer duplicate, so what was derived from them stays.
   */
  retire(ids: readonly string[]): void {
    const at = this.#now().toISOString();
    const soft = this.#db.prepare('UPDATE memory_item SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL');
    const fts = this.#db.prepare('DELETE FROM memory_fts WHERE id = ?');
    for (const id of ids.slice(0, 1_000)) {
      soft.run(at, id);
      fts.run(id);
    }
  }

  /**
   * What `addressed` must never say (spec §4.2 output leak check): live items kept
   * secret from it, and everything in the other twin's private vault. Its own items
   * not kept from it, and shared items not kept from it, are never returned.
   * Hidden items are included: the owner hid them from view, not made them sayable.
   * Diary entries are left out: a diary is private because it is personal, it
   * quotes shared facts the addressed twin may say, it never appears in a
   * conversation, and whatever secret it holds is forbidden through its source item.
   */
  forbiddenFor(addressed: TwinId, limit = 500): readonly MemoryItem[] {
    return this.#db.prepare(`SELECT * FROM memory_item
      WHERE deleted_at IS NULL AND valid_to IS NULL AND kind != 'diary'
        AND ((owner = :other AND visibility = 'private')
          OR (secret_from IS NOT NULL AND EXISTS (SELECT 1 FROM json_each(secret_from) WHERE value = :me)))
      ORDER BY learned_at DESC LIMIT :limit`).all({ me: addressed, other: otherTwin(addressed), limit }).map(rowToItem);
  }

  /**
   * Full-text search over what `me` may see; the access rule runs before ranking.
   * Each hit's access count is bumped unless `touch` is false (incognito writes nothing).
   */
  search(me: TwinId, text: string, limit = 10, touch = true): readonly MemoryItem[] {
    const query = ftsQuery(text);
    if (!query) return [];
    const rows = this.#db.prepare(`SELECT memory_item.* FROM memory_fts
      JOIN memory_item ON memory_item.id = memory_fts.id
      WHERE memory_fts MATCH :query AND ${ACCESS_RULE.replace(/\b(deleted_at|user_hidden|owner|visibility|secret_from|valid_to)\b/gu, 'memory_item.$1')}
      ORDER BY bm25(memory_fts) LIMIT :limit`).all({ query, me, other: otherTwin(me), limit });
    const items = rows.map(rowToItem);
    if (!touch) return items;
    const bump = this.#db.prepare('UPDATE memory_item SET access_count = access_count + 1, last_accessed_at = ? WHERE id = ?');
    const at = this.#now().toISOString();
    for (const item of items) bump.run(at, item.id);
    return items;
  }

  /** Pinned items and promises `me` may see, newest first: retrieval always considers them (spec §4.3). */
  anchorsFor(me: TwinId, limit = 50): readonly MemoryItem[] {
    return this.#db.prepare(`SELECT * FROM memory_item WHERE ${ACCESS_RULE}
      AND (user_pinned = 1 OR kind = 'promise') ORDER BY learned_at DESC LIMIT :limit`)
      .all({ me, other: otherTwin(me), limit }).map(rowToItem);
  }

  /** Marks items as recalled now (access count, last access); only items `me` may see are touched. */
  touch(me: TwinId, ids: readonly string[]): void {
    const bump = this.#db.prepare(`UPDATE memory_item SET access_count = access_count + 1, last_accessed_at = :at
      WHERE id = :id AND ${ACCESS_RULE}`);
    const at = this.#now().toISOString();
    for (const id of ids.slice(0, 200)) bump.run({ at, id, me, other: otherTwin(me) });
  }

  /** Replaces an item with a newer version; the old one keeps its history (`valid_to`), never hard-deleted. */
  supersede(oldId: string, item: NewMemoryItem): MemoryItem {
    const next = this.add(item);
    const at = this.#now().toISOString();
    this.#db.prepare('UPDATE memory_item SET valid_to = ? WHERE id = ?').run(at, oldId);
    this.#db.prepare('UPDATE memory_item SET supersedes_id = ? WHERE id = ?').run(oldId, next.id);
    return this.get(next.id)!;
  }

  setPinned(id: string, pinned: boolean): void {
    this.#db.prepare('UPDATE memory_item SET user_pinned = ? WHERE id = ?').run(pinned ? 1 : 0, id);
  }

  /**
   * The owner rewrites an item's text in the memory viewer. The source becomes
   * `user_edited`; the old wording (text_raw) is dropped so search finds only the new one.
   * Returns the updated item, or undefined when it does not exist or was forgotten.
   */
  edit(id: string, text: string): MemoryItem | undefined {
    const result = this.#db.prepare(`UPDATE memory_item SET text = ?, text_raw = NULL, source = 'user_edited'
      WHERE id = ? AND deleted_at IS NULL`).run(text, id);
    if (Number(result.changes) === 0) return undefined;
    this.#db.prepare('DELETE FROM memory_fts WHERE id = ?').run(id);
    // New wording, new meaning: the index job embeds it again.
    this.#db.prepare('DELETE FROM memory_vec WHERE id = ?').run(id);
    const item = this.get(id)!;
    this.#db.prepare('INSERT INTO memory_fts (id, text, keywords, text_raw) VALUES (?, ?, ?, ?)')
      .run(id, item.text, item.keywords ?? '', '');
    return item;
  }

  /** Live items with no vector yet for `model`, oldest first (the index job embeds these). */
  unembedded(model: string, limit = 64): readonly MemoryItem[] {
    return this.#db.prepare(`SELECT memory_item.* FROM memory_item
      WHERE deleted_at IS NULL AND valid_to IS NULL
        AND NOT EXISTS (SELECT 1 FROM memory_vec WHERE memory_vec.id = memory_item.id AND memory_vec.model = ?)
      ORDER BY learned_at ASC LIMIT ?`).all(model, limit).map(rowToItem);
  }

  setVector(id: string, model: string, vector: Float32Array): void {
    this.#db.prepare('INSERT INTO memory_vec (id, model, vector) VALUES (?, ?, ?) ON CONFLICT(id, model) DO UPDATE SET vector = excluded.vector')
      .run(id, model, new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength));
  }

  /**
   * The `limit` items `me` may see closest to `query` (unit vectors, cosine),
   * best first. The access rule runs in SQL before any vector is compared.
   */
  nearest(me: TwinId, model: string, query: Float32Array, limit = 10): readonly string[] {
    const rows = this.#db.prepare(`SELECT memory_item.id AS id, memory_vec.vector AS vector FROM memory_item
      JOIN memory_vec ON memory_vec.id = memory_item.id AND memory_vec.model = :model
      WHERE ${ACCESS_RULE.replace(/\b(deleted_at|user_hidden|owner|visibility|secret_from|valid_to)\b/gu, 'memory_item.$1')}`)
      .all({ me, other: otherTwin(me), model }) as { id: string; vector: Uint8Array }[];
    return rows
      .map(row => {
        const bytes = row.vector;
        const vector = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
        let score = 0;
        const length = Math.min(vector.length, query.length);
        for (let index = 0; index < length; index += 1) score += vector[index]! * query[index]!;
        return { id: row.id, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(row => row.id);
  }

  /** Stored vectors for `ids` under `model` (missing ones are left out). */
  vectorsFor(ids: readonly string[], model: string): ReadonlyMap<string, Float32Array> {
    const select = this.#db.prepare('SELECT vector FROM memory_vec WHERE id = ? AND model = ?');
    const out = new Map<string, Float32Array>();
    for (const id of ids) {
      const row = select.get(id, model) as { vector?: Uint8Array } | undefined;
      if (row?.vector) out.set(id, new Float32Array(row.vector.buffer.slice(row.vector.byteOffset, row.vector.byteOffset + row.vector.byteLength)));
    }
    return out;
  }

  setHidden(id: string, hidden: boolean): void {
    this.#db.prepare('UPDATE memory_item SET user_hidden = ? WHERE id = ?').run(hidden ? 1 : 0, id);
  }

  /** Forgets an item and everything derived from it (transitively); also drops their FTS rows. */
  forget(id: string): readonly string[] {
    const forgotten: string[] = [];
    const queue = [id];
    const at = this.#now().toISOString();
    while (queue.length > 0) {
      const next = queue.shift()!;
      if (forgotten.includes(next)) continue;
      forgotten.push(next);
      this.#db.prepare('UPDATE memory_item SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(at, next);
      this.#db.prepare('DELETE FROM memory_fts WHERE id = ?').run(next);
      this.#db.prepare('DELETE FROM memory_vec WHERE id = ?').run(next);
      const children = this.#db.prepare(`SELECT memory_item.id AS id FROM memory_item, json_each(memory_item.derived_from_ids)
        WHERE json_each.value = ? AND memory_item.deleted_at IS NULL`).all(next) as { id: string }[];
      queue.push(...children.map(child => child.id));
    }
    return forgotten;
  }

  /** Forgets every item learned at or after `since` (ISO time), with the same cascade as `forget`. */
  forgetLearnedSince(since: string): readonly string[] {
    const rows = this.#db.prepare('SELECT id FROM memory_item WHERE deleted_at IS NULL AND learned_at >= ?')
      .all(since) as { id: string }[];
    const forgotten = new Set<string>();
    for (const row of rows) {
      if (forgotten.has(row.id)) continue;
      for (const id of this.forget(row.id)) forgotten.add(id);
    }
    return [...forgotten];
  }

  /** Everything not deleted, for the owner's memory viewer (the owner may open both vaults). */
  all(limit = 500): readonly MemoryItem[] {
    return this.#db.prepare('SELECT * FROM memory_item WHERE deleted_at IS NULL ORDER BY learned_at DESC LIMIT ?').all(limit).map(rowToItem);
  }

  getMeta(key: string): string | undefined {
    const row = this.#db.prepare('SELECT value FROM memory_meta WHERE key = ?').get(key) as { value?: unknown } | undefined;
    return typeof row?.value === 'string' ? row.value : undefined;
  }

  setMeta(key: string, value: string): void {
    this.#db.prepare('INSERT INTO memory_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  #byIds(ids: readonly string[]): MemoryItem[] {
    const select = this.#db.prepare('SELECT * FROM memory_item WHERE id = ?');
    return ids.flatMap(id => {
      const row = select.get(id);
      return row ? [rowToItem(row)] : [];
    });
  }

  close(): void {
    this.#db.close();
  }
}
