/**
 * The progress check after each step (spec §7.2), done in code: no model call.
 * The spec allows "one small structured call or code"; rules are enough for
 * the questions that matter here and cost nothing on a single local GPU.
 *
 * - made_progress: the step returned something new (a call not made before,
 *   or the same call with a different result) and did not fail.
 * - is_looping: the same call came back with the same result again.
 * - stall_count: +1 per step without progress, -1 (not below 0) per step with
 *   progress, so one lucky step does not hide a stuck run (Magentic-One).
 * - stall_count > stallLimit → replan: the model is told once to change its
 *   approach, and stall_count starts again. replans > budget → fallback tier 3
 *   (§10.4): stop with an honest partial result. The governor decides that.
 *
 * `is_done` is always false here: only a final reply ends a run.
 */
import { createHash } from 'node:crypto';

export interface ProgressStep {
  readonly toolId: string;
  readonly arguments: Readonly<Record<string, unknown>>;
  readonly ok: boolean;
  readonly result: string;
}

/** Spec §7.2 shape, in camelCase. `instruction` is set when the model should be nudged. */
export interface ProgressCheck {
  readonly isDone: boolean;
  readonly isLooping: boolean;
  readonly madeProgress: boolean;
  /** How often this exact call came back with the same result in a row (0 = new). */
  readonly repeats: number;
  readonly stallCount: number;
  /** True when this step pushed stall_count over the limit: time to replan. */
  readonly replan: boolean;
  readonly nextStep: 'continue' | 'replan';
  readonly instruction?: string;
}

/** The replan nudge: a user message with the next model call only. */
export const REPLAN_NUDGE = 'Your last few steps made no progress (the same calls, the same results, or errors). Stop and change your approach: re-read the relevant file or output, try a different tool or different arguments, or, if something is blocking you, tell the user plainly what is missing.';

/** Arguments with sorted keys, so {a,b} and {b,a} are the same call. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const digest = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 32);

export class ProgressTracker {
  readonly #stallLimit: number;
  /** call signature → digest of its last result and how often it repeated unchanged. */
  readonly #calls = new Map<string, { result: string; repeats: number }>();
  #stallCount = 0;

  constructor(stallLimit: number) {
    this.#stallLimit = stallLimit;
  }

  get stallCount(): number {
    return this.#stallCount;
  }

  observe(step: ProgressStep): ProgressCheck {
    const signature = digest(`${step.toolId}\u0000${stableJson(step.arguments)}`);
    const result = digest(step.result);
    const seen = this.#calls.get(signature);
    const repeats = seen !== undefined && seen.result === result ? seen.repeats + 1 : 0;
    this.#calls.set(signature, { result, repeats });
    const isLooping = repeats > 0;
    const madeProgress = step.ok && !isLooping;
    this.#stallCount = madeProgress ? Math.max(0, this.#stallCount - 1) : this.#stallCount + 1;
    const replan = this.#stallCount > this.#stallLimit;
    if (replan) this.#stallCount = 0;
    return {
      isDone: false,
      isLooping,
      madeProgress,
      repeats,
      stallCount: this.#stallCount,
      replan,
      nextStep: replan ? 'replan' : 'continue',
      ...(replan ? { instruction: REPLAN_NUDGE } : {}),
    };
  }
}
