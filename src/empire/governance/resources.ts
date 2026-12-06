/**
 * The Resources governor (spec §7.3, §9, §10): per-task budgets, loop
 * prevention and the memory plan of each mode.
 *
 * `ResourceGovernor` is the agent's `StepGovernor` for one run. It is code,
 * never a model judgement:
 * - wall clock: checked before every model call; past the budget the run stops.
 * - tool calls: the agent's `maxToolCalls` stops the run with its own honest
 *   message; the governor records the hit in the ledger.
 * - loops: the same call with the same result `repeatLimit` more times stops the run.
 * - progress (§7.2, `ledger/progress.ts`): a stall nudges the model to change
 *   its approach (a "replan"); more than `replans` of those stops the run with
 *   an honest partial result (fallback tier 3, §10.4).
 *
 * Every stop says why in plain Roman Hinglish, is recorded in the ledger
 * (`budget.exceeded` / `loop.stopped`), and leaves the task resumable.
 */
import type { GovernedStep, GovernorVerdict, StepGovernor } from '../../agent/index.ts';
import type { LoadedModel } from '../../engines/residency.ts';
import { modeProfile, type ModeId } from '../../engines/modes.ts';
import type { AppConfig } from '../../config/config.ts';
import { BudgetMeter, type BudgetLimit, type BudgetSpent, type TaskBudget } from '../ledger/budget.ts';
import { ProgressTracker } from '../ledger/progress.ts';

export type GovernorNote = (kind: string, payload: Readonly<Record<string, unknown>>) => void;

export interface GovernorOptions {
  readonly budget: TaskBudget;
  /** Ledger notes (`budget.exceeded`, `loop.stopped`, `progress.replan`). */
  readonly note?: GovernorNote;
  readonly now?: () => number;
}

/** Why a run was stopped by the governor. */
export type GovernorStopReason = Exclude<BudgetLimit, 'tool_calls'>;

const CONTINUE: GovernorVerdict = { kind: 'continue' };

/** The honest line a stopped run ends with (shown and spoken; gender-neutral Roman Hinglish). */
export function stopMessage(reason: GovernorStopReason, budget: TaskBudget): string {
  const tail = 'Ab tak jo hua woh upar hai. Aage badhna ho to "continue" boliye.';
  switch (reason) {
    case 'wall_time':
      return `Is kaam ka time budget (${Math.round(budget.wallSeconds / 60)} min) khatam ho gaya, isliye yahin rok diya. ${tail}`;
    case 'repeats':
      return `Ek hi step baar-baar same result ke saath dohraya ja raha tha, isliye yahin rok diya taaki loop na bane. ${tail}`;
    case 'replans':
      return `Kai baar tareeka badalne ke baad bhi kaam aage nahi badh raha tha, isliye yahin rok diya. Yeh adhoora result hai: ${tail}`;
  }
}

export class ResourceGovernor implements StepGovernor {
  readonly budget: TaskBudget;
  readonly #meter: BudgetMeter;
  readonly #progress: ProgressTracker;
  readonly #note: GovernorNote | undefined;
  readonly #now: () => number;
  #stopped: GovernorStopReason | undefined;
  #toolBudgetNoted = false;
  #stalledAfterReplan = false;

  constructor(options: GovernorOptions) {
    this.budget = options.budget;
    this.#now = options.now ?? Date.now;
    this.#meter = new BudgetMeter(options.budget, this.#now());
    this.#progress = new ProgressTracker(options.budget.stallLimit);
    this.#note = options.note;
  }

  /** Set once the governor stopped the run. */
  get stopped(): GovernorStopReason | undefined {
    return this.#stopped;
  }

  /** Spec §9.4: the run stalled again after a replan (an escalation trigger). */
  get stalledAfterReplan(): boolean {
    return this.#stalledAfterReplan;
  }

  spent(): BudgetSpent {
    return this.#meter.spent(this.#now());
  }

  beforeModelCall(): GovernorVerdict {
    if (this.#stopped) return this.#stop(this.#stopped);
    return this.#meter.exceeded(this.#now()) === 'wall_time' ? this.#stop('wall_time') : CONTINUE;
  }

  afterTool(step: GovernedStep): GovernorVerdict {
    if (this.#stopped) return this.#stop(this.#stopped);
    this.#meter.toolCall();
    const check = this.#progress.observe(step);
    this.#meter.setStallCount(check.stallCount);
    if (check.repeats >= this.budget.repeatLimit) {
      this.#safeNote('loop.stopped', { toolId: step.toolId, repeats: check.repeats });
      return this.#stop('repeats');
    }
    if (check.replan) {
      if (this.spent().replans >= 1) this.#stalledAfterReplan = true;
      this.#meter.replan();
      const replans = this.spent().replans;
      this.#safeNote('progress.replan', { replans });
      if (replans > this.budget.replans) return this.#stop('replans');
      return { kind: 'nudge', message: check.instruction ?? '' };
    }
    const limit = this.#meter.exceeded(this.#now());
    if (limit === 'wall_time') return this.#stop('wall_time');
    if (limit === 'tool_calls' && !this.#toolBudgetNoted) {
      // The agent stops at its maxToolCalls with its own honest message; this is the ledger record.
      this.#toolBudgetNoted = true;
      this.#safeNote('budget.exceeded', { limit: 'tool_calls', used: this.spent().toolCalls, max: this.budget.toolCalls });
    }
    return CONTINUE;
  }

  #stop(reason: GovernorStopReason): GovernorVerdict {
    if (!this.#stopped) {
      this.#stopped = reason;
      const spent = this.spent();
      if (reason !== 'repeats') {
        this.#safeNote('budget.exceeded', {
          limit: reason,
          used: reason === 'wall_time' ? spent.wallSeconds : spent.replans,
          max: reason === 'wall_time' ? this.budget.wallSeconds : this.budget.replans,
        });
      }
    }
    return { kind: 'stop', message: stopMessage(reason, this.budget) };
  }

  #safeNote(kind: string, payload: Readonly<Record<string, unknown>>): void {
    try {
      this.#note?.(kind, payload);
    } catch {
      // The ledger is a record, not a gate.
    }
  }
}

/**
 * Spec §9.2 memory plan per mode on a 24 GB Mac, in GB [measure]: what the
 * mode keeps loaded. Shown in the Models panel next to the mode switch.
 */
export const MODE_MEMORY_GB: Readonly<Record<ModeId, number>> = {
  normal: 18.7,
  deep: 16,
};

/**
 * Reconciles what Ollama has loaded (`/api/ps`) with a mode: models that do
 * not belong to it (to unload under memory pressure) and the worker if it is
 * not loaded yet. Names compare with and without the `:latest` tag.
 */
export function reconcileLoaded(config: AppConfig, mode: ModeId, loaded: readonly LoadedModel[]): { readonly extra: readonly string[]; readonly workerLoaded: boolean } {
  const profile = modeProfile(config, mode);
  const keep = new Set([profile.workerModel, ...(profile.talker && config.talkerModel ? [config.talkerModel] : [])].map(bare));
  return {
    extra: loaded.map(model => model.name).filter(name => !keep.has(bare(name))),
    workerLoaded: loaded.some(model => bare(model.name) === bare(profile.workerModel)),
  };
}

function bare(name: string): string {
  return name.endsWith(':latest') ? name.slice(0, -':latest'.length) : name;
}
