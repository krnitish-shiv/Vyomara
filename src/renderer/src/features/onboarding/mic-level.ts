/** Mic test level: RMS of one audio frame mapped to 0..1 for the meter (pure). */

/** Level at which normal speech counts as heard (quiet rooms sit near 0.05). */
export const HEARD_LEVEL = 0.25;

export function levelOf(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const value = samples[index] ?? 0;
    sum += value * value;
  }
  const rms = Math.sqrt(sum / samples.length);
  // Speech RMS is roughly 0.02–0.2; scale so a normal voice fills about half the bar.
  return Math.min(1, rms * 8);
}
