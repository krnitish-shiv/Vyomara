/** Screen time: actively-used seconds per app per day in the `app_usage` table. */
import type { DatabaseSync } from 'node:sqlite';
import { PersistenceError, isRecord } from './db.ts';

export class UsageRepository {
  readonly #database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.#database = database;
  }

  /** Add actively-used seconds for an app on a day ("2026-11-15"). */
  addAppUsage(day: string, app: string, seconds: number): void {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      app.length === 0 || app.length > 128 ||
      !Number.isInteger(seconds) || seconds <= 0 || seconds > 86_400
    ) {
      throw new PersistenceError('The screen-time sample is invalid.', 'invalid-data');
    }
    this.#database.prepare(`
      INSERT INTO app_usage (day, app, seconds) VALUES (?, ?, ?)
      ON CONFLICT(day, app) DO UPDATE SET seconds = seconds + excluded.seconds
    `).run(day, app, seconds);
  }

  /** Per-app seconds on each day from `fromDay` (inclusive) on, busiest first. */
  appUsageSince(fromDay: string): readonly { day: string; app: string; seconds: number }[] {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDay)) {
      throw new PersistenceError('The screen-time query is invalid.', 'invalid-data');
    }
    const rows = this.#database
      .prepare('SELECT day, app, seconds FROM app_usage WHERE day >= ? ORDER BY day DESC, seconds DESC')
      .all(fromDay);
    return rows.map(row => {
      if (!isRecord(row) || typeof row.day !== 'string' || typeof row.app !== 'string' || typeof row.seconds !== 'number') {
        throw new PersistenceError('Stored screen-time data is invalid.', 'invalid-data');
      }
      return { day: row.day, app: row.app, seconds: row.seconds };
    });
  }
}
