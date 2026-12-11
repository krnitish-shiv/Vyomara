/** The audit trail: diagnostic events in the `audit_events` table, capped at the newest entries. */
import type { DatabaseSync } from 'node:sqlite';
import type { DiagnosticEvent } from '../diagnostics/logger.ts';
import { maximumAuditEvents } from './db.ts';

export class AuditRepository {
  readonly #database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.#database = database;
  }

  appendAuditEvent(event: DiagnosticEvent): void {
    const record = event as DiagnosticEvent & { readonly taskId?: string; readonly runId?: string };
    const now = new Date().toISOString();
    this.#database.prepare(`
      INSERT INTO audit_events (occurred_at, event_name, task_id, run_id, details_json)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      now,
      event.event,
      record.taskId ?? null,
      record.runId ?? null,
      JSON.stringify(event),
    );
    this.#database.prepare(`
      DELETE FROM audit_events
      WHERE sequence <= COALESCE(
        (SELECT sequence FROM audit_events ORDER BY sequence DESC LIMIT 1 OFFSET ?),
        0
      )
    `).run(maximumAuditEvents);
  }
}
