/**
 * Pure helpers for the Bahi-khata drawer (code-organisation §5.3): from the
 * request's tool activity, which desks (vibhaag) are working, the help
 * requests between them ("Vishwa ne Khoj se madad maangi"), the verifier, and
 * how much of the task's budget is used.
 */
import type { DesktopToolActivity } from '../../../../desktop/contracts.ts';

export interface DeskLine {
  readonly id: string;
  readonly text: string;
  readonly status: DesktopToolActivity['status'];
}

export interface FarmaanSummary {
  /** Hand-offs to a desk ("Handing to Vishwa: …"). */
  readonly desks: readonly DeskLine[];
  /** One-hop help requests between desks. */
  readonly help: readonly DeskLine[];
  /** The Engineering verifier and the cloud helper. */
  readonly checks: readonly DeskLine[];
  /** Tool calls the twin started (desk-internal events not counted). */
  readonly toolCalls: number;
}

const DESK_TOOLS = new Set(['delegate']);
const HELP_TOOLS = new Set(['desk_help']);
const CHECK_TOOLS = new Set(['desk_verify', 'cloud_helper']);

export function summarize(activities: readonly DesktopToolActivity[]): FarmaanSummary {
  const line = (item: DesktopToolActivity): DeskLine => ({ id: item.id, text: item.label, status: item.status });
  return {
    desks: activities.filter(item => DESK_TOOLS.has(item.toolId)).map(line),
    help: activities.filter(item => HELP_TOOLS.has(item.toolId)).map(line),
    checks: activities.filter(item => CHECK_TOOLS.has(item.toolId)).map(line),
    toolCalls: activities.filter(item => !HELP_TOOLS.has(item.toolId) && !CHECK_TOOLS.has(item.toolId)).length,
  };
}

/** "3 of 80 tool calls · 1 min of 10" with the larger share as a percent for the meter. */
export function budgetUsed(
  toolCalls: number,
  elapsedSeconds: number,
  budget: { readonly toolCalls: number; readonly wallSeconds: number },
): { readonly percent: number; readonly text: string } {
  const callShare = budget.toolCalls > 0 ? toolCalls / budget.toolCalls : 0;
  const timeShare = budget.wallSeconds > 0 ? elapsedSeconds / budget.wallSeconds : 0;
  const minutes = (seconds: number) => Math.max(0, Math.floor(seconds / 60));
  return {
    percent: Math.min(100, Math.round(Math.max(callShare, timeShare) * 100)),
    text: `${toolCalls} of ${budget.toolCalls} tool calls · ${minutes(elapsedSeconds)} of ${minutes(budget.wallSeconds)} min`,
  };
}
