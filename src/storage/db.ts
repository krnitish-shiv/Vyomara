/** The main store's SQLite file: safe open, pragmas, migrations (user_version 1→4), `PersistenceError`, shared limits and row checks. */
import {
  chmodSync,
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const maximumMemoryChars = 32_000;
export const maximumAuditEvents = 10_000;
export const maximumSessionMessages = 1_000;
export const maximumSessionBytes = 8 * 1024 * 1024;
export const maximumFilesystemRoots = 32;
export const maximumFilesystemRootChars = 4_096;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class PersistenceError extends Error {
  readonly code: 'invalid-path' | 'database-error' | 'not-found' | 'invalid-data';

  constructor(
    message: string,
    code: PersistenceError['code'],
  ) {
    super(message);
    this.name = 'PersistenceError';
    this.code = code;
  }
}

/** True for a plain object, such as a SQLite row or a parsed JSON record. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** True when the record has exactly these keys. */
export function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length &&
    Object.keys(value).every(key => keys.includes(key));
}

/** Throw `invalid-data` unless the value is a record UUID. */
export function assertUuid(value: string): void {
  if (!uuidPattern.test(value)) {
    throw new PersistenceError('The requested record ID is invalid.', 'invalid-data');
  }
}

function safeDirectory(dataDirectory: string): string {
  if (!isAbsolute(dataDirectory) || dataDirectory.trim() !== dataDirectory || dataDirectory.includes('\0')) {
    throw new PersistenceError('The local data directory must be an absolute path.', 'invalid-path');
  }
  const directory = resolve(dataDirectory);
  try {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const stats = lstatSync(directory);
    if (!stats.isDirectory() || stats.isSymbolicLink()) {
      throw new PersistenceError('The local data directory is not a safe directory.', 'invalid-path');
    }
    if ((stats.mode & 0o077) !== 0) {
      throw new PersistenceError(
        'The local data directory must be accessible only to the current user.',
        'invalid-path',
      );
    }
  } catch (error) {
    if (error instanceof PersistenceError) throw error;
    throw new PersistenceError('The local data directory could not be created safely.', 'database-error');
  }
  return directory;
}

function prepareDatabaseFile(path: string): void {
  try {
    const stats = lstatSync(path);
    if (!stats.isFile() || stats.isSymbolicLink()) {
      throw new PersistenceError('The local database file is not a safe regular file.', 'invalid-path');
    }
    chmodSync(path, 0o600);
  } catch (error) {
    if (error instanceof PersistenceError) throw error;
    if (isRecord(error) && error.code === 'ENOENT') {
      try {
        const descriptor = openSync(path, 'wx', 0o600);
        closeSync(descriptor);
      } catch {
        throw new PersistenceError('The local database file could not be created safely.', 'database-error');
      }
      return;
    }
    throw new PersistenceError('The local database file could not be checked safely.', 'database-error');
  }
}

function migrate(database: DatabaseSync): void {
  const versionRow = database.prepare('PRAGMA user_version').get();
  const version = isRecord(versionRow) ? versionRow.user_version : undefined;
  if (typeof version !== 'number' || version < 0 || version > 4) {
    throw new PersistenceError('The local database version is not supported.', 'database-error');
  }

  if (version === 0) {
    database.exec('BEGIN IMMEDIATE');
    try {
      database.exec(`
        CREATE TABLE sessions (
          id TEXT PRIMARY KEY NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        ) STRICT;

        CREATE TABLE session_messages (
          session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
          ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
          message_json TEXT NOT NULL,
          PRIMARY KEY (session_id, ordinal)
        ) STRICT;

        CREATE TABLE memories (
          id TEXT PRIMARY KEY NOT NULL,
          content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND ${maximumMemoryChars}),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        ) STRICT;

        CREATE TABLE audit_events (
          sequence INTEGER PRIMARY KEY,
          occurred_at TEXT NOT NULL,
          event_name TEXT NOT NULL,
          task_id TEXT,
          run_id TEXT,
          details_json TEXT NOT NULL
        ) STRICT;

        CREATE INDEX sessions_updated_at ON sessions(updated_at DESC);
        CREATE INDEX audit_events_occurred_at ON audit_events(occurred_at DESC);
        PRAGMA user_version = 1;
      `);
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      if (error instanceof PersistenceError) throw error;
      throw new PersistenceError('The local database migration failed safely.', 'database-error');
    }
  }

  if (version < 2) {
    database.exec('BEGIN IMMEDIATE');
    try {
      database.exec(`
        CREATE TABLE filesystem_roots (
          path TEXT PRIMARY KEY NOT NULL CHECK (length(path) BETWEEN 1 AND ${maximumFilesystemRootChars})
        ) STRICT;

        CREATE TABLE app_settings (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        ) STRICT;

        PRAGMA user_version = 2;
      `);
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      if (error instanceof PersistenceError) throw error;
      throw new PersistenceError('The local database migration failed safely.', 'database-error');
    }
  }

  if (version < 3) {
    database.exec('BEGIN IMMEDIATE');
    try {
      database.exec(`
        CREATE TABLE IF NOT EXISTS app_usage (
          day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
          app TEXT NOT NULL CHECK (length(app) BETWEEN 1 AND 128),
          seconds INTEGER NOT NULL CHECK (seconds >= 0),
          PRIMARY KEY (day, app)
        ) STRICT;

        PRAGMA user_version = 3;
      `);
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      if (error instanceof PersistenceError) throw error;
      throw new PersistenceError('The local database migration failed safely.', 'database-error');
    }
  }

  if (version < 4) {
    // The sidebar groups conversations by project and keeps pinned and renamed ones.
    database.exec('BEGIN IMMEDIATE');
    try {
      const columns = new Set(database.prepare('PRAGMA table_info(sessions)').all().map(row => (isRecord(row) ? row.name : undefined)));
      const add: Record<string, string> = {
        project: 'ALTER TABLE sessions ADD COLUMN project TEXT CHECK (project IS NULL OR length(project) BETWEEN 1 AND 1024);',
        pinned: 'ALTER TABLE sessions ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1));',
        custom_title: 'ALTER TABLE sessions ADD COLUMN custom_title TEXT CHECK (custom_title IS NULL OR length(custom_title) BETWEEN 1 AND 120);',
      };
      for (const [column, statement] of Object.entries(add)) if (!columns.has(column)) database.exec(statement);
      database.exec('PRAGMA user_version = 4;');
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      if (error instanceof PersistenceError) throw error;
      throw new PersistenceError('The local database migration failed safely.', 'database-error');
    }
  }
}

export function defaultDataDirectory(): string {
  return join(homedir(), 'Library', 'Application Support', 'Vyomara');
}

export interface OpenedDatabase {
  readonly directory: string;
  readonly databasePath: string;
  readonly database: DatabaseSync;
}

/** Open (creating if needed) and migrate `vyomara.sqlite` in a private data directory. */
export function openDatabase(dataDirectory: string): OpenedDatabase {
  const directory = safeDirectory(dataDirectory);
  const databasePath = join(directory, 'vyomara.sqlite');
  prepareDatabaseFile(databasePath);
  let database: DatabaseSync | undefined;
  try {
    database = new DatabaseSync(databasePath, {
      enableForeignKeyConstraints: true,
      enableDoubleQuotedStringLiterals: false,
    });
    chmodSync(databasePath, 0o600);
    // busy_timeout: the desktop app's screen-time sampler keeps a second connection open.
    database.exec('PRAGMA foreign_keys = ON; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON; PRAGMA busy_timeout = 2000;');
    migrate(database);
  } catch (error) {
    database?.close();
    if (error instanceof PersistenceError) throw error;
    throw new PersistenceError(
      'The local database could not be opened or migrated safely. Existing data was not replaced.',
      'database-error',
    );
  }
  if (!database) {
    throw new PersistenceError('The local database could not be opened safely.', 'database-error');
  }
  return { directory, databasePath, database };
}
