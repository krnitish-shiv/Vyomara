/**
 * Resume (spec §7.4): a task left unfinished (crash, quit, Ollama gone) is
 * offered for "continue", and steps that already finished are never redone.
 * `completedSteps` reads the ledger's finished tool steps; `resumePrompt`
 * turns them into the continue request, naming what must not run again.
 * `idempotencyKey` gives a side-effecting step a stable key (task + tool +
 * arguments) that the ledger records before it runs, so a repeat after a
 * crash is recognisable.
 */
import { createHash } from 'node:crypto';
import type { LedgerEvent } from '../../storage/ledger.ts';

/** Tools whose steps change something outside the conversation. */
export const SIDE_EFFECT_TOOLS: ReadonlySet<string> = new Set([
  'write_file', 'edit_file', 'multi_edit', 'notebook_edit', 'create_directory', 'delete_path',
  'run_command', 'git_commit', 'git_branch', 'git_sync', 'open_application', 'open_url',
  'mac_control', 'planner', 'make_image', 'mail', 'mac_apps', 'draft_message', 'open_maps', 'shortcuts',
]);

export function idempotencyKey(taskId: string, toolId: string, args: unknown): string {
  return createHash('sha256').update(`${taskId}\u0000${toolId}\u0000${JSON.stringify(args ?? null)}`).digest('hex').slice(0, 24);
}

/** Labels of the tool steps that finished, in order (each step once). */
export function completedSteps(events: readonly LedgerEvent[], limit = 12): readonly string[] {
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const event of events) {
    if (event.kind !== 'tool.done' || seen.has(event.stepId)) continue;
    seen.add(event.stepId);
    const label = typeof event.payload.label === 'string' ? event.payload.label : undefined;
    if (label) labels.push(label.slice(0, 120));
  }
  return labels.slice(-limit);
}

/** The continue request: what was asked, and what already ran (never redo it). */
export function resumePrompt(request: string, done: readonly string[]): string {
  const head = `Pichhla kaam beech mein ruk gaya tha. Jo ho chuka hai use dobara mat karo, wahi se aage badho: ${request}`;
  return done.length === 0 ? head : `${head}\n\nYe steps ho chuke hain (dobara mat chalana):\n${done.map(step => `- ${step}`).join('\n')}`;
}
