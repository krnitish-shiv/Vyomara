/**
 * Desk choice (spec §6, ADR-0034): the twin's model picks the desk (the
 * delegate tool's `member`, structured output), never a regex over the task.
 * This module is the one place the choice is resolved: a known desk runs; a
 * choice that names no desk (or a planned one) is doubt, and doubt goes back
 * to the twin as a report saying so, so the twin answers itself or picks again.
 */
import { deskFor, type DeskCard } from './registry.ts';
import type { DeskReport } from './report.ts';

export type DeskChoice =
  | { readonly kind: 'desk'; readonly desk: DeskCard }
  | { readonly kind: 'doubt'; readonly report: DeskReport };

export function chooseDesk(deskId: string): DeskChoice {
  const desk = deskFor(deskId);
  if (desk && desk.delegable) return { kind: 'desk', desk };
  return {
    kind: 'doubt',
    report: {
      status: 'failed',
      summary: `No desk "${deskId.slice(0, 40)}" can take this. Answer it yourself, or hand it to a desk from the roster.`,
      evidence: [],
      artifacts: [],
      confidence: 'low',
      open_questions: [],
      help_requests: [],
      owner_decisions: [],
    },
  };
}
