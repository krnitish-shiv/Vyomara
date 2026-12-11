/** Date maths: add periods, days between dates, weekdays. */
import { ToolFailure } from '../contracts.ts';
import { tidy } from './calc.ts';
import { describeTime } from './time.ts';

// ── Dates ──────────────────────────────────────────────────────────────────

function parseDay(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value.trim());
  const date = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : undefined;
  if (!date || Number.isNaN(date.getTime()) || date.getUTCDate() !== Number(match?.[3])) {
    throw new ToolFailure(`"${value}" is not a date in YYYY-MM-DD form.`, 'unsupported-operation');
  }
  return date;
}

function today(timeZone?: string): Date {
  return parseDay(describeTime(new Date(), timeZone).date as string);
}

const dayString = (date: Date): string => date.toISOString().slice(0, 10);
const weekdayOf = (date: Date): string => new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(date);

export function dateMath(input: { date?: string; other_date?: string; add?: string }, now: Date = today()): Record<string, unknown> {
  const start = input.date ? parseDay(input.date) : now;
  if (input.other_date) {
    const end = parseDay(input.other_date);
    const days = Math.round((end.getTime() - start.getTime()) / 86_400_000);
    const [earlier, later] = days >= 0 ? [start, end] : [end, start];
    let months = (later.getUTCFullYear() - earlier.getUTCFullYear()) * 12 + later.getUTCMonth() - earlier.getUTCMonth();
    if (later.getUTCDate() < earlier.getUTCDate()) months -= 1;
    return {
      from: `${dayString(start)} (${weekdayOf(start)})`,
      to: `${dayString(end)} (${weekdayOf(end)})`,
      days,
      weeks: tidy(days / 7),
      yearsAndMonths: `${Math.floor(months / 12)} years ${months % 12} months`,
    };
  }
  const match = /^([+-]?\d+)\s*(day|days|d|week|weeks|w|month|months|m|year|years|y)$/iu.exec((input.add ?? '').trim());
  if (!match) throw new ToolFailure('Pass other_date (to count days between dates) or add, like "+45 days", "-2 weeks", "3 months".', 'unsupported-operation');
  const amount = Number(match[1]);
  const unit = (match[2] as string).toLowerCase()[0];
  const result = new Date(start);
  if (unit === 'd') result.setUTCDate(result.getUTCDate() + amount);
  else if (unit === 'w') result.setUTCDate(result.getUTCDate() + amount * 7);
  else if (unit === 'm') result.setUTCMonth(result.getUTCMonth() + amount);
  else result.setUTCFullYear(result.getUTCFullYear() + amount);
  return { from: `${dayString(start)} (${weekdayOf(start)})`, add: match[0], result: `${dayString(result)} (${weekdayOf(result)})` };
}
