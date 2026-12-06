/**
 * When a desk may spawn a subagent (spec §6.3), as code: only for context
 * protection (reading more than ~1k tokens of mostly irrelevant material),
 * independent breadth (2–4 I/O-bound search paths) or clean-context
 * verification. Anything else stays in the desk. Plus the effort scale.
 */

export type SubagentReason = 'context' | 'breadth' | 'verify';

export interface SubagentJob {
  /** Tokens the job would read that are mostly irrelevant to the answer (a sweep, a big file). */
  readonly irrelevantTokens?: number;
  /** Independent, I/O-bound search paths. */
  readonly searchPaths?: number;
  /** A clean-context check of finished work. */
  readonly verification?: boolean;
}

export const CONTEXT_PROTECTION_TOKENS = 1_000;
export const MAX_PARALLEL_SUBAGENTS = 4;

/** Why a subagent is allowed, or undefined when the desk should do it itself. */
export function subagentReason(job: SubagentJob): SubagentReason | undefined {
  if (job.verification) return 'verify';
  if ((job.searchPaths ?? 0) >= 2) return 'breadth';
  if ((job.irrelevantTokens ?? 0) > CONTEXT_PROTECTION_TOKENS) return 'context';
  return undefined;
}

/** How many subagents a breadth job gets (2–4). */
export function breadthFor(searchPaths: number): number {
  return Math.max(2, Math.min(MAX_PARALLEL_SUBAGENTS, Math.floor(searchPaths)));
}

export type Effort = 'simple' | 'normal' | 'comparison' | 'justify';

/** Spec §6.3 effort scale: 0 desks, 1 desk with 3–10 tool calls, 1 desk + 2–4 subagents, more must be justified. */
export function effortFor(task: { readonly desks: number; readonly subagents: number }): Effort {
  if (task.desks === 0) return 'simple';
  if (task.desks === 1 && task.subagents === 0) return 'normal';
  if (task.desks === 1 && task.subagents <= MAX_PARALLEL_SUBAGENTS) return 'comparison';
  return 'justify';
}
