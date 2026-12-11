/**
 * The task ledger (spec §7): every request becomes a task row, every tool step
 * an event, and the final state is recorded honestly. Tasks that never reach a
 * final state (crash, quit, Ollama gone) are listed for "continue".
 *
 * Ledger failures never break a request: the ledger is a record, not a gate.
 */
import { randomUUID } from 'node:crypto';
import {
  FINAL_TASK_STATES,
  LedgerStore,
  type LedgerEvent,
  type LedgerTask,
  type LedgerTaskState,
} from '../../storage/ledger.ts';
import { idempotencyKey, SIDE_EFFECT_TOOLS } from './resume.ts';

export { FINAL_TASK_STATES, LedgerStore, type LedgerEvent, type LedgerTask, type LedgerTaskState };
export * from './budget.ts';
export * from './progress.ts';

/** The subset of a tool activity event the ledger records. */
export interface LedgerToolActivity {
  readonly id: string;
  readonly toolId: string;
  readonly label: string;
  readonly status: string;
  readonly detail?: string;
}

export type LedgerOutcome =
  | { readonly kind: 'completed' }
  | { readonly kind: 'canceled' }
  | { readonly kind: 'failed'; readonly code: string }
  /**
   * Stopped but resumable (state `input_required`, offered for "continue"):
   * a budget or loop stop by the Resources governor, or the worker engine
   * went down mid-task (fallback, spec §10.4).
   */
  | { readonly kind: 'paused'; readonly reason: string };

/** Budget and progress numbers the Resources governor hands the ledger at the end. */
export interface LedgerUsage {
  readonly budget?: Readonly<Record<string, number>>;
  readonly replans: number;
  readonly stallCount: number;
}

export class TaskLedger {
  readonly taskId: string;
  readonly #store: LedgerStore;
  readonly #startedAt: number;
  readonly #now: () => Date;
  #toolCalls = 0;
  #finished = false;
  #broken = false;
  #observer: ((kind: string, payload: Readonly<Record<string, unknown>>) => void) | undefined;

  private constructor(store: LedgerStore, taskId: string, now: () => Date) {
    this.#store = store;
    this.taskId = taskId;
    this.#now = now;
    this.#startedAt = now().getTime();
  }

  /**
   * Opens a task row in state `working` and takes ownership of `store` (closed by finish).
   * Returns undefined, with the store closed, if the ledger cannot be written.
   */
  static start(
    store: LedgerStore,
    request: { twin: string; text: string; sessionId?: string },
    now: () => Date = () => new Date(),
  ): TaskLedger | undefined {
    try {
      const id = randomUUID();
      store.createTask({ id, twin: request.twin, request: request.text, at: now().toISOString(), ...(request.sessionId ? { sessionId: request.sessionId } : {}) });
      store.setState(id, 'working');
      return new TaskLedger(store, id, now);
    } catch {
      try { store.close(); } catch { /* already closed */ }
      return undefined;
    }
  }

  /**
   * Starts a task that waited in line (ADR-0040): its `submitted` row becomes
   * `working`. Falls back to a new row when it is gone or no longer waiting,
   * so the request is still recorded. Takes ownership of `store`.
   */
  static claim(
    store: LedgerStore,
    taskId: string,
    request: { twin: string; text: string; sessionId?: string },
    now: () => Date = () => new Date(),
  ): TaskLedger | undefined {
    try {
      if (store.claim(taskId, { twin: request.twin, ...(request.sessionId ? { sessionId: request.sessionId } : {}) })) {
        return new TaskLedger(store, taskId, now);
      }
    } catch {
      // Fall through: a fresh row is better than no record.
    }
    return TaskLedger.start(store, request, now);
  }

  /** Records a tool step. Each tool call counts once, when it starts running. */
  tool(activity: LedgerToolActivity): void {
    if (activity.status === 'running') this.#toolCalls += 1;
    this.#write(() => {
      this.#store.addEvent({
        taskId: this.taskId,
        stepId: activity.id,
        at: this.#now().toISOString(),
        kind: `tool.${activity.status}`,
        payload: {
          toolId: activity.toolId, label: activity.label, ...(activity.detail ? { detail: activity.detail } : {}),
          // Spec §7.4: a side-effecting step records its idempotency key before it runs.
          ...(activity.status === 'running' && SIDE_EFFECT_TOOLS.has(activity.toolId) ? { key: idempotencyKey(this.taskId, activity.toolId, activity.label) } : {}),
        },
      });
    });
  }

  /** Also hands every note to `observer` (the request's trace, spec §13); an observer error is ignored. */
  observe(observer: (kind: string, payload: Readonly<Record<string, unknown>>) => void): void {
    this.#observer = observer;
  }

  /** Records a free-form step event (plan updates, hand-offs, mode switches). */
  note(kind: string, payload: Readonly<Record<string, unknown>> = {}): void {
    try { this.#observer?.(kind, payload); } catch { /* the trace is a record, not a gate */ }
    this.#write(() => {
      this.#store.addEvent({ taskId: this.taskId, stepId: '-', at: this.#now().toISOString(), kind, payload });
    });
  }

  finish(outcome: LedgerOutcome, usage?: LedgerUsage): void {
    if (this.#finished) return;
    this.#finished = true;
    const state: LedgerTaskState = outcome.kind === 'paused' ? 'input_required' : outcome.kind;
    this.#write(() => {
      this.#store.setSpent(this.taskId, {
        toolCalls: this.#toolCalls,
        wallSeconds: Math.round((this.#now().getTime() - this.#startedAt) / 1000),
      });
      if (usage) {
        this.#store.setProgress(this.taskId, { replans: usage.replans, stallCount: usage.stallCount });
        if (usage.budget) this.#store.setBudget(this.taskId, usage.budget);
      }
      if (outcome.kind === 'failed') this.note('task.failed', { code: outcome.code });
      if (outcome.kind === 'paused') this.note('task.paused', { reason: outcome.reason });
      this.#store.setState(this.taskId, state);
    });
    try { this.#store.close(); } catch { /* already closed */ }
  }

  #write(action: () => void): void {
    if (this.#broken) return;
    try {
      action();
    } catch {
      this.#broken = true;
    }
  }
}

/** Maps an error thrown by a request to a ledger outcome. */
export function outcomeFor(error: unknown): LedgerOutcome {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : 'internal-error';
  return code === 'cancelled' ? { kind: 'canceled' } : { kind: 'failed', code };
}
