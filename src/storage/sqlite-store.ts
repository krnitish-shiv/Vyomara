/** `SqliteStore`: the one handle callers use; it opens `db.ts` and hands each call to its table-group repository. */
import type { DatabaseSync } from 'node:sqlite';
import type { DiagnosticEvent } from '../diagnostics/logger.ts';
import { Session } from '../session/session.ts';
import { AuditRepository } from './audit.ts';
import { BackupRepository, type LocalBackupSummary } from './backups.ts';
import { PersistenceError, defaultDataDirectory, openDatabase } from './db.ts';
import { MemoryRepository, type StoredMemorySummary } from './memories.ts';
import { SessionRepository, type StoredSessionSummary } from './sessions.ts';
import { SettingsRepository } from './settings.ts';
import { UsageRepository } from './usage.ts';

export { PersistenceError, defaultDataDirectory } from './db.ts';
export type { LocalBackupSummary } from './backups.ts';
export type { StoredMemorySummary } from './memories.ts';
export { summaryText, type StoredSessionSummary } from './sessions.ts';

export class SqliteStore {
  readonly directory: string;
  readonly databasePath: string;
  readonly #database: DatabaseSync;
  readonly #sessions: SessionRepository;
  readonly #settings: SettingsRepository;
  readonly #usage: UsageRepository;
  readonly #memories: MemoryRepository;
  readonly #audit: AuditRepository;
  readonly #backups: BackupRepository;
  #closed = false;

  constructor(dataDirectory = defaultDataDirectory()) {
    const opened = openDatabase(dataDirectory);
    this.directory = opened.directory;
    this.databasePath = opened.databasePath;
    this.#database = opened.database;
    this.#sessions = new SessionRepository(this.#database);
    this.#settings = new SettingsRepository(this.#database);
    this.#usage = new UsageRepository(this.#database);
    this.#memories = new MemoryRepository(this.#database);
    this.#audit = new AuditRepository(this.#database);
    this.#backups = new BackupRepository(this.#database, this.directory, this.databasePath, () => this.close());
  }

  createSession(): Session {
    this.assertOpen();
    return new Session();
  }

  getSession(id: string): Session {
    this.assertOpen();
    return this.#sessions.getSession(id);
  }

  saveSession(session: Session): void {
    this.assertOpen();
    this.#sessions.saveSession(session);
  }

  listSessions(): readonly StoredSessionSummary[] {
    this.assertOpen();
    return this.#sessions.listSessions();
  }

  setSessionProject(id: string, project: string | undefined): void {
    this.assertOpen();
    this.#sessions.setSessionProject(id, project);
  }

  setSessionPinned(id: string, pinned: boolean): boolean {
    this.assertOpen();
    return this.#sessions.setSessionPinned(id, pinned);
  }

  renameSession(id: string, title: string): boolean {
    this.assertOpen();
    return this.#sessions.renameSession(id, title);
  }

  initializeFilesystemRoots(defaultRoots: readonly string[]): readonly string[] {
    this.assertOpen();
    return this.#settings.initializeFilesystemRoots(defaultRoots);
  }

  listFilesystemRoots(): readonly string[] {
    this.assertOpen();
    return this.#settings.listFilesystemRoots();
  }

  getAppSetting(key: string): string | undefined {
    this.assertOpen();
    return this.#settings.getAppSetting(key);
  }

  /** Add actively-used seconds for an app on a day ("2026-11-15"). */
  addAppUsage(day: string, app: string, seconds: number): void {
    this.assertOpen();
    this.#usage.addAppUsage(day, app, seconds);
  }

  /** Per-app seconds on each day from `fromDay` (inclusive) on, busiest first. */
  appUsageSince(fromDay: string): readonly { day: string; app: string; seconds: number }[] {
    this.assertOpen();
    return this.#usage.appUsageSince(fromDay);
  }

  setAppSettings(settings: Readonly<Record<string, string>>): void {
    this.assertOpen();
    this.#settings.setAppSettings(settings);
  }

  deleteAppSettings(keys: readonly string[]): void {
    this.assertOpen();
    this.#settings.deleteAppSettings(keys);
  }

  addFilesystemRoot(path: string): readonly string[] {
    this.assertOpen();
    return this.#settings.addFilesystemRoot(path);
  }

  removeFilesystemRoot(path: string): readonly string[] {
    this.assertOpen();
    return this.#settings.removeFilesystemRoot(path);
  }

  deleteSession(id: string): boolean {
    this.assertOpen();
    return this.#sessions.deleteSession(id);
  }

  saveMemory(content: string): string {
    this.assertOpen();
    return this.#memories.saveMemory(content);
  }

  listMemories(): readonly StoredMemorySummary[] {
    this.assertOpen();
    return this.#memories.listMemories();
  }

  getMemory(id: string): string {
    this.assertOpen();
    return this.#memories.getMemory(id);
  }

  deleteMemory(id: string): boolean {
    this.assertOpen();
    return this.#memories.deleteMemory(id);
  }

  deleteAllSessionsAndMemories(): { readonly sessionsDeleted: number; readonly memoriesDeleted: number } {
    this.assertOpen();
    return this.#memories.deleteAllSessionsAndMemories();
  }

  exportBackup(destination: string): void {
    this.assertOpen();
    this.#backups.exportBackup(destination);
  }

  inspectBackup(sourcePath: string): LocalBackupSummary {
    this.assertOpen();
    return this.#backups.inspectBackup(sourcePath);
  }

  restoreBackup(sourcePath: string, safetyBackupPath: string): LocalBackupSummary {
    this.assertOpen();
    return this.#backups.restoreBackup(sourcePath, safetyBackupPath);
  }

  appendAuditEvent(event: DiagnosticEvent): void {
    this.assertOpen();
    this.#audit.appendAuditEvent(event);
  }

  close(): void {
    if (this.#closed) return;
    this.#database.close();
    this.#closed = true;
  }

  private assertOpen(): void {
    if (this.#closed) throw new PersistenceError('The local database is closed.', 'database-error');
  }
}
