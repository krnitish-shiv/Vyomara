/**
 * When a background job is due (pure, local time). A schedule says when it
 * should run; `nextOccurrence` gives the first time strictly after a moment.
 * The runner always computes the next run from *now*, so any number of missed
 * runs (a sleeping Mac, a closed app) collapse into one catch-up run.
 */

export type Schedule =
  | { readonly kind: 'daily'; readonly at: string }
  | { readonly kind: 'weekly'; readonly weekday: number; readonly at: string }
  | { readonly kind: 'every'; readonly minutes: number };

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/u;

/** "HH:MM" (24 h) → [hours, minutes]; throws on anything else. */
export function parseTime(at: string): readonly [number, number] {
  const match = TIME.exec(at);
  if (!match) throw new Error(`Schedule times are HH:MM (24 h), got "${at}".`);
  return [Number(match[1]), Number(match[2])];
}

/** Throws when a schedule is malformed, so a bad job fails at registration, not at night. */
export function checkSchedule(schedule: Schedule): void {
  if (schedule.kind === 'every') {
    if (!Number.isInteger(schedule.minutes) || schedule.minutes < 1 || schedule.minutes > 7 * 24 * 60) {
      throw new Error('An "every" schedule needs 1 to 10080 whole minutes.');
    }
    return;
  }
  parseTime(schedule.at);
  if (schedule.kind === 'weekly' && (!Number.isInteger(schedule.weekday) || schedule.weekday < 0 || schedule.weekday > 6)) {
    throw new Error('A weekly schedule needs a weekday from 0 (Sunday) to 6 (Saturday).');
  }
}

/** The first time the schedule fires strictly after `after` (local time; DST-safe by construction). */
export function nextOccurrence(schedule: Schedule, after: Date): Date {
  checkSchedule(schedule);
  if (schedule.kind === 'every') return new Date(after.getTime() + schedule.minutes * 60_000);
  const [hours, minutes] = parseTime(schedule.at);
  // At most 8 candidate days: today plus a full week covers every weekly schedule.
  for (let offset = 0; offset <= 8; offset += 1) {
    const candidate = new Date(after.getFullYear(), after.getMonth(), after.getDate() + offset, hours, minutes, 0, 0);
    if (candidate.getTime() <= after.getTime()) continue;
    if (schedule.kind === 'weekly' && candidate.getDay() !== schedule.weekday) continue;
    return candidate;
  }
  throw new Error('No next occurrence within a week.');
}

/** Local calendar day "YYYY-MM-DD" of a moment. */
export function localDay(at: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** Local midnight that starts the day of `at`. */
export function startOfLocalDay(at: Date): Date {
  return new Date(at.getFullYear(), at.getMonth(), at.getDate());
}
