/**
 * The quality loop (spec §10.3): the verifier (desks/help-requests.ts), reply
 * feedback (storage/feedback.ts, every 👎 an eval candidate), evals, and a
 * weekly review of 30–50 traces. `pickTracesForReview` chooses which: every
 * failed or paused one first, then the slowest, then an even spread of the
 * rest, so the review sees problems and the ordinary day. Ids only.
 */

export interface ReviewableTrace {
  readonly id: string;
  readonly outcome: string;
  readonly durationMs: number;
}

export const REVIEW_SIZE = 40;

export function pickTracesForReview(traces: readonly ReviewableTrace[], size = REVIEW_SIZE): readonly string[] {
  const picked = new Set<string>();
  const add = (trace: ReviewableTrace | undefined) => { if (trace && picked.size < size) picked.add(trace.id); };
  traces.filter(trace => trace.outcome !== 'completed').forEach(add);
  [...traces].sort((a, b) => b.durationMs - a.durationMs).slice(0, Math.ceil(size / 4)).forEach(add);
  const rest = traces.filter(trace => !picked.has(trace.id));
  const step = Math.max(1, Math.floor(rest.length / Math.max(1, size - picked.size)));
  for (let index = 0; index < rest.length && picked.size < size; index += step) add(rest[index]);
  return [...picked];
}
