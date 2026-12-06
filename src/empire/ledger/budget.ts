/**
 * Per-task budgets (spec §7.3) and the meter that tracks what a task spent.
 * Pure: no clock of its own (the caller passes `now`), no I/O. The Resources
 * governor (`governance/resources.ts`) enforces these numbers; the ledger
 * stores `spent` when the task ends.
 *
 * Tokens are not metered yet: the provider port reports no token counts.
 */

export interface TaskBudget {
  /** Tool calls per run. The agent's own `maxToolCalls` enforces it; the governor records the hit. */
  readonly toolCalls: number;
  /** Wall-clock seconds per task, checked before every model call. */
  readonly wallSeconds: number;
  /** "Change your approach" nudges after stalls before the run stops (spec: replans > 2 → tier 3). */
  readonly replans: number;
  /** No-progress steps in a row that count as a stall (spec: stall_count > 2 → replan). */
  readonly stallLimit: number;
  /** The same call repeated with the same result this many more times stops the run. */
  readonly repeatLimit: number;
}

/** Interactive requests: 10 minutes (spec §7.3). The tool-call budget comes from the config. */
export const INTERACTIVE_WALL_SECONDS = 600;
/** Background jobs (nightly, evals): 60 minutes. */
export const BACKGROUND_WALL_SECONDS = 3_600;
/** Tool calls per desk run (spec §7.3, desk.yaml `budgets.tool_calls`). */
export const DESK_TOOL_CALLS = 15;

export const DEFAULT_REPLANS = 2;
export const DEFAULT_STALL_LIMIT = 2;
/**
 * Spec §7.3 says the same call twice stops the run. The loop already answers
 * the first identical repeat with advice (re-read the file, use the earlier
 * result), so the run stops on the second pointless repeat: same call, same result.
 */
export const DEFAULT_REPEAT_LIMIT = 2;

export function interactiveBudget(toolCalls: number, wallSeconds = INTERACTIVE_WALL_SECONDS): TaskBudget {
  return {
    toolCalls,
    wallSeconds,
    replans: DEFAULT_REPLANS,
    stallLimit: DEFAULT_STALL_LIMIT,
    repeatLimit: DEFAULT_REPEAT_LIMIT,
  };
}

/** A desk run: 15 tool calls (or the card's own number), never more than the config allows. */
export function deskBudget(configToolCalls: number, wallSeconds = INTERACTIVE_WALL_SECONDS, cardToolCalls?: number): TaskBudget {
  return interactiveBudget(Math.min(configToolCalls, cardToolCalls ?? DESK_TOOL_CALLS), wallSeconds);
}

export type BudgetLimit = 'tool_calls' | 'wall_time' | 'replans' | 'repeats';

export interface BudgetSpent {
  readonly toolCalls: number;
  readonly wallSeconds: number;
  readonly replans: number;
  readonly stallCount: number;
}

/** Counts what a task used; says which limit, if any, is reached. */
export class BudgetMeter {
  readonly budget: TaskBudget;
  readonly #startedAt: number;
  #toolCalls = 0;
  #replans = 0;
  #stallCount = 0;

  constructor(budget: TaskBudget, startedAt: number) {
    this.budget = budget;
    this.#startedAt = startedAt;
  }

  toolCall(): void {
    this.#toolCalls += 1;
  }

  replan(): void {
    this.#replans += 1;
  }

  setStallCount(count: number): void {
    this.#stallCount = count;
  }

  spent(now: number): BudgetSpent {
    return {
      toolCalls: this.#toolCalls,
      wallSeconds: Math.max(0, Math.round((now - this.#startedAt) / 1000)),
      replans: this.#replans,
      stallCount: this.#stallCount,
    };
  }

  /** The first limit that is reached at `now`, if any. */
  exceeded(now: number): BudgetLimit | undefined {
    if (now - this.#startedAt >= this.budget.wallSeconds * 1000) return 'wall_time';
    if (this.#replans > this.budget.replans) return 'replans';
    if (this.#toolCalls >= this.budget.toolCalls) return 'tool_calls';
    return undefined;
  }
}
