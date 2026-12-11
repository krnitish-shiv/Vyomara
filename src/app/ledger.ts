/** The task ledger for requests: open a row, list unfinished tasks, close one. */
import { randomUUID } from 'node:crypto';
import type { AppConfig } from '../config/config.ts';
import { LedgerStore, TaskLedger } from '../empire/ledger/index.ts';
import { completedSteps, resumePrompt } from '../empire/ledger/resume.ts';

/**
 * Opens this request's ledger row; a ledger that cannot be written never blocks the request.
 * With `taskId`, the request is a farmaan that waited in line: its submitted row starts working.
 */
export function openLedger(config: AppConfig, request: { twin: string; text: string; sessionId: string; taskId?: string }): TaskLedger | undefined {
  let store: LedgerStore;
  try {
    store = new LedgerStore(config.dataDirectory);
  } catch {
    return undefined;
  }
  const { taskId, ...row } = request;
  return taskId === undefined ? TaskLedger.start(store, row) : TaskLedger.claim(store, taskId, row);
}

/** A farmaan joins the line (ADR-0040): a ledger row in state `submitted`; undefined when the ledger cannot be written. */
export function submitTask(config: AppConfig, request: { twin: string; text: string }, now: Date = new Date()): string | undefined {
  try {
    const store = new LedgerStore(config.dataDirectory);
    try {
      const id = randomUUID();
      store.createTask({ id, twin: request.twin, request: request.text, at: now.toISOString() });
      return id;
    } finally {
      store.close();
    }
  } catch {
    return undefined;
  }
}

/** Cancels a farmaan that is still waiting; a task already running is left alone. */
export function cancelSubmittedTask(config: AppConfig, taskId: string): void {
  try {
    const store = new LedgerStore(config.dataDirectory);
    try {
      store.cancelSubmitted(taskId);
    } finally {
      store.close();
    }
  } catch {
    // The ledger is a record, not a gate.
  }
}

/** Tasks that never finished (crash, quit, model gone), newest first, for "continue". */
export function unfinishedTasks(config: AppConfig): ReturnType<LedgerStore['unfinished']> {
  const store = new LedgerStore(config.dataDirectory);
  try {
    return store.unfinished();
  } finally {
    store.close();
  }
}

/** The continue request for an unfinished task (spec §7.4): its words and the steps that already ran. */
export function continueRequest(config: AppConfig, taskId: string, request: string): string {
  const store = new LedgerStore(config.dataDirectory);
  try {
    return resumePrompt(request, completedSteps(store.events(taskId)));
  } finally {
    store.close();
  }
}

/** Marks a task canceled (the owner continued it as a new task, or dismissed it). */
export function closeTask(config: AppConfig, taskId: string): void {
  const store = new LedgerStore(config.dataDirectory);
  try {
    if (store.getTask(taskId)) store.setState(taskId, 'canceled');
  } finally {
    store.close();
  }
}
