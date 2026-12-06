/**
 * Wellbeing signals (spec §11): screen time and late-night use, tracked on
 * this Mac only. Past a threshold the twin gets one hint for this turn to
 * suggest, gently and at most once a day, a break or time with people. The
 * hint itself forbids shaming, guilt and pressure (the no-pressure rule), and
 * it is code, not the model's judgement.
 */
import { findPressure } from './no-pressure.ts';

/** Six hours of screen today: suggest a short break. */
export const BREAK_AFTER_SECONDS = 6 * 3600;
/** Ten hours: also suggest time with people. */
export const PEOPLE_AFTER_SECONDS = 10 * 3600;

export interface WellbeingInput {
  /** Actively used seconds today across apps (screen time). */
  readonly screenSeconds: number;
  /** Local hour now, 0–23. */
  readonly hour: number;
  /** A hint was already given today. */
  readonly hintedToday: boolean;
}

const RULE = 'Mention it at most once, in one short kind line, only if it fits the conversation; never shame, guilt, pressure or hold back help, and drop it if the owner is busy with something urgent.';

/** The hint for this turn, or undefined when nothing calls for one. */
export function wellbeingHint(input: WellbeingInput): string | undefined {
  if (input.hintedToday) return undefined;
  const hours = Math.floor(input.screenSeconds / 3600);
  const late = input.hour >= 1 && input.hour < 5;
  let hint: string | undefined;
  if (input.screenSeconds >= PEOPLE_AFTER_SECONDS) {
    hint = `Wellbeing: the owner has been at the screen about ${hours} hours today. You may suggest a proper break, some movement, or time with friends or family.`;
  } else if (input.screenSeconds >= BREAK_AFTER_SECONDS) {
    hint = `Wellbeing: the owner has been at the screen about ${hours} hours today. You may suggest a short break (water, a stretch, eyes off the screen).`;
  } else if (late) {
    hint = 'Wellbeing: it is very late at night. You may suggest rest once the task is done.';
  }
  if (!hint) return undefined;
  const text = `${hint} ${RULE}`;
  // The hint must never itself carry a pressure pattern.
  return findPressure(text).length === 0 ? text : undefined;
}
