/** The task ledger for requests: open a row, list unfinished tasks, close one. */
import type { AppConfig } from '../config/config.ts';
import { LedgerStore, TaskLedger } from '../empire/ledger/index.ts';
import { completedSteps, resumePrompt } from '../empire/ledger/resume.ts';

/** Opens this request's ledger row; a ledger that cannot be written never blocks the request. */
export function openLedger(config: AppConfig, request: { twin: string; text: string; sessionId: string }): TaskLedger | undefined {
  let store: LedgerStore;
  try {
    store = new LedgerStore(config.dataDirectory);
  } catch {
    return undefined;
  }
  return TaskLedger.start(store, request);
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
