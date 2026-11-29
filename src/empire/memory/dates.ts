/**
 * Dates resolved in code, never by the model (spec §4.4 step 2): Hinglish and
 * English day words become an absolute date (YYYY-MM-DD) for `valid_from`.
 * "kal" means yesterday with a past verb ("kal gaya tha") and tomorrow
 * otherwise ("kal jaana hai").
 */
const PAST = /\b(tha|thi|the|thee|gaya|gayi|gaye|kiya|kiye|ki|hua|hui|huye|hue|liya|li|diya|di|was|were|did|went|had|yesterday)\b/iu;

function iso(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function shift(now: Date, days: number, months = 0): Date {
  return new Date(now.getFullYear(), now.getMonth() + months, now.getDate() + days);
}

/** The date a phrase refers to, or undefined when it names none. Local time. */
export function resolveDate(text: string, now: Date = new Date()): string | undefined {
  const t = ` ${text.toLowerCase()} `;
  const past = PAST.test(t);
  if (/\b(aaj|aj|today|abhi)\b/u.test(t)) return iso(now);
  if (/\byesterday\b/u.test(t)) return iso(shift(now, -1));
  if (/\btomorrow\b/u.test(t)) return iso(shift(now, 1));
  if (/\b(parso|parson|parsoon)\b/u.test(t)) return iso(shift(now, past ? -2 : 2));
  if (/\b(kal|kl)\b/u.test(t)) return iso(shift(now, past ? -1 : 1));
  if (/\b(pichle|pichhle|last)\s+(hafte|week)\b/u.test(t)) return iso(shift(now, -7));
  if (/\b(agle|next)\s+(hafte|week)\b/u.test(t)) return iso(shift(now, 7));
  if (/\b(pichle|pichhle|last)\s+(mahine|month)\b/u.test(t)) return iso(shift(now, 0, -1));
  if (/\b(agle|next)\s+(mahine|month)\b/u.test(t)) return iso(shift(now, 0, 1));
  if (/\b(pichle|pichhle|last)\s+(saal|year)\b/u.test(t)) return iso(shift(now, 0, -12));
  if (/\b(agle|next)\s+(saal|year)\b/u.test(t)) return iso(shift(now, 0, 12));
  return undefined;
}
