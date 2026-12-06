/**
 * Rule-based escalation (spec §9.4): when a task should go to the bigger
 * model. Never self-judged: weak primary models misjudge when to escalate, so
 * only these code-observed triggers count.
 *
 * | Trigger                              | Action                        |
 * | the verifier fails twice             | Deep work                     |
 * | stall_count > 2 after a replan       | Deep work, or ask the owner   |
 * | task type architecture/large_refactor| Deep work                     |
 *
 * A mode switch is explicit and visible (spec §9.2), so escalation never
 * switches by itself mid-request: it suggests Deep work to the owner (one line
 * under the reply, ledger `escalation.suggested`). Already in Deep work, the
 * only step left is to ask the owner.
 */
import type { ModeId } from '../../engines/modes.ts';

export type EscalationTrigger = 'verifier-failed-twice' | 'stalled-after-replan' | 'task-type';

export interface EscalationSignals {
  /** How many times the clean-context verifier said `fail` in this task. */
  readonly verifierFailures?: number;
  /** The Resources governor saw a stall after a replan (`ResourceGovernor.stalledAfterReplan`). */
  readonly stalledAfterReplan?: boolean;
  /** A task type from a planner, when there is one. */
  readonly taskType?: string;
}

export type Escalation =
  | { readonly action: 'none' }
  | { readonly action: 'suggest-deep' | 'ask-owner'; readonly trigger: EscalationTrigger };

export const DEEP_TASK_TYPES: ReadonlySet<string> = new Set(['architecture', 'large_refactor']);

export function escalationFor(signals: EscalationSignals, mode: ModeId): Escalation {
  const trigger: EscalationTrigger | undefined = (signals.verifierFailures ?? 0) >= 2
    ? 'verifier-failed-twice'
    : signals.stalledAfterReplan === true
      ? 'stalled-after-replan'
      : signals.taskType !== undefined && DEEP_TASK_TYPES.has(signals.taskType)
        ? 'task-type'
        : undefined;
  if (trigger === undefined) return { action: 'none' };
  return { action: mode === 'deep' ? 'ask-owner' : 'suggest-deep', trigger };
}

/** The line added under the reply (Roman Hinglish, gender-neutral). */
export function escalationLine(escalation: Escalation): string | undefined {
  if (escalation.action === 'suggest-deep') {
    return 'Yeh kaam bada lag raha hai: Models panel mein **Deep work** mode on karke dobara try karein (bada model, ek baar load hoga).';
  }
  if (escalation.action === 'ask-owner') {
    return 'Deep work mode mein bhi yeh atak raha hai. Aap bataiye kaise aage badhein, ya kaam ko chhote hisson mein dijiye.';
  }
  return undefined;
}
