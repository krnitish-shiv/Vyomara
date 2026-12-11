/** App settings and the allowed filesystem roots: the `app_settings` and `filesystem_roots` tables. */
import { isAbsolute } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  PersistenceError,
  isRecord,
  maximumFilesystemRootChars,
  maximumFilesystemRoots,
} from './db.ts';

export class SettingsRepository {
  readonly #database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.#database = database;
  }

  initializeFilesystemRoots(defaultRoots: readonly string[]): readonly string[] {
    if (defaultRoots.length > maximumFilesystemRoots || defaultRoots.some(root => !this.validFilesystemRoot(root))) {
      throw new PersistenceError('Configured filesystem roots are invalid.', 'invalid-data');
    }
    this.#database.exec('BEGIN IMMEDIATE');
    try {
      const initialized = this.#database.prepare(
        'SELECT value FROM app_settings WHERE key = ?',
      ).get('filesystem-roots-initialized');
      if (initialized && (!isRecord(initialized) || initialized.value !== 'true')) {
        throw new PersistenceError('Stored filesystem permission state is invalid.', 'invalid-data');
      }
      if (!initialized) {
        const insert = this.#database.prepare('INSERT OR IGNORE INTO filesystem_roots (path) VALUES (?)');
        for (const root of defaultRoots) insert.run(root);
        this.#database.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)').run(
          'filesystem-roots-initialized',
          'true',
        );
      }
      this.#database.exec('COMMIT');
    } catch (error) {
      this.#database.exec('ROLLBACK');
      if (error instanceof PersistenceError) throw error;
      throw new PersistenceError('Filesystem permissions could not be initialized safely.', 'database-error');
    }
    return this.listFilesystemRoots();
  }

  listFilesystemRoots(): readonly string[] {
    return this.#database.prepare('SELECT path FROM filesystem_roots ORDER BY path').all().map(row => {
      if (!isRecord(row) || typeof row.path !== 'string' || !this.validFilesystemRoot(row.path)) {
        throw new PersistenceError('Stored filesystem permissions are invalid.', 'invalid-data');
      }
      return row.path;
    });
  }

  getAppSetting(key: string): string | undefined {
    const row = this.#database.prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
    if (row === undefined) return undefined;
    if (!isRecord(row) || typeof row.value !== 'string') {
      throw new PersistenceError('Stored application settings are invalid.', 'invalid-data');
    }
    return row.value;
  }

  setAppSettings(settings: Readonly<Record<string, string>>): void {
    const entries = Object.entries(settings);
    if (
      entries.length === 0 ||
      entries.some(([key, value]) => !/^[a-z][a-z0-9-]{0,63}$/.test(key) || value.length > 256)
    ) {
      throw new PersistenceError('Application settings are invalid.', 'invalid-data');
    }
    this.#database.exec('BEGIN IMMEDIATE');
    try {
      const upsert = this.#database.prepare(`
        INSERT INTO app_settings (key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `);
      for (const [key, value] of entries) upsert.run(key, value);
      this.#database.exec('COMMIT');
    } catch {
      this.#database.exec('ROLLBACK');
      throw new PersistenceError('Application settings could not be saved safely.', 'database-error');
    }
  }

  deleteAppSettings(keys: readonly string[]): void {
    if (keys.length === 0 || keys.some(key => !/^[a-z][a-z0-9-]{0,63}$/.test(key))) {
      throw new PersistenceError('Application setting keys are invalid.', 'invalid-data');
    }
    this.#database.exec('BEGIN IMMEDIATE');
    try {
      const remove = this.#database.prepare('DELETE FROM app_settings WHERE key = ?');
      for (const key of keys) remove.run(key);
      this.#database.exec('COMMIT');
    } catch {
      this.#database.exec('ROLLBACK');
      throw new PersistenceError('Application settings could not be reset safely.', 'database-error');
    }
  }

  addFilesystemRoot(path: string): readonly string[] {
    if (!this.validFilesystemRoot(path)) {
      throw new PersistenceError('The selected filesystem root is invalid.', 'invalid-data');
    }
    const existing = this.listFilesystemRoots();
    if (existing.includes(path)) return existing;
    if (existing.length >= maximumFilesystemRoots) {
      throw new PersistenceError(`At most ${maximumFilesystemRoots} filesystem roots can be allowed.`, 'invalid-data');
    }
    try {
      this.#database.prepare('INSERT INTO filesystem_roots (path) VALUES (?)').run(path);
    } catch {
      throw new PersistenceError('The selected filesystem root could not be saved.', 'database-error');
    }
    return this.listFilesystemRoots();
  }

  removeFilesystemRoot(path: string): readonly string[] {
    if (!this.validFilesystemRoot(path)) {
      throw new PersistenceError('The requested filesystem root is invalid.', 'invalid-data');
    }
    this.#database.prepare('DELETE FROM filesystem_roots WHERE path = ?').run(path);
    return this.listFilesystemRoots();
  }

  private validFilesystemRoot(path: string): boolean {
    return path.length > 0 &&
      path.length <= maximumFilesystemRootChars &&
      path.trim() === path &&
      !path.includes('\0') &&
      isAbsolute(path);
  }
}
