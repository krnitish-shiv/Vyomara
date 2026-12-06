/**
 * Proactive messages (spec §11, phase 3): the twins may speak first only
 * through this gate. At most `cap` a day (default 3), never in quiet hours
 * (22:00–08:00), never twice for the same thing, never while the owner is
 * busy with a task, and the owner can switch them off. Every text is a fixed
 * template checked against the no-pressure patterns. What may trigger one is
 * decided by code (a long sitting, an event about to start), never by a model.
 */
import { findPressure } from './no-pressure.ts';

export const DEFAULT_PROACTIVE_CAP = 3;
export const QUIET_FROM_HOUR = 22;
export const QUIET_UNTIL_HOUR = 8;

export interface ProactiveSettings {
  readonly enabled: boolean;
  /** Most proactive messages a day. */
  readonly cap: number;
  /** Calendar heads-up before an event (reads the Calendar; off by default). */
  readonly calendar: boolean;
}

export const DEFAULT_PROACTIVE_SETTINGS: ProactiveSettings = { enabled: true, cap: DEFAULT_PROACTIVE_CAP, calendar: false };

/** Today's sends: the day, how many, and the keys already used. */
export interface ProactiveLog {
  readonly day: string;
  readonly sent: number;
  readonly keys: readonly string[];
}

export interface ProactiveCandidate {
  /** One per thing: the same key is never sent twice in a day. */
  readonly key: string;
  readonly title: string;
  readonly text: string;
}

export function localDay(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function isQuietHour(now: Date): boolean {
  const hour = now.getHours();
  return hour >= QUIET_FROM_HOUR || hour < QUIET_UNTIL_HOUR;
}

/** Why a candidate may not go now, or undefined when it may. */
export function blockedReason(
  candidate: ProactiveCandidate,
  context: { readonly now: Date; readonly settings: ProactiveSettings; readonly log: ProactiveLog; readonly busy: boolean },
): 'off' | 'quiet' | 'busy' | 'cap' | 'repeat' | 'pressure' | undefined {
  const { now, settings, busy } = context;
  const log = context.log.day === localDay(now) ? context.log : { day: localDay(now), sent: 0, keys: [] };
  if (!settings.enabled) return 'off';
  if (isQuietHour(now)) return 'quiet';
  if (busy) return 'busy';
  if (log.sent >= Math.max(0, settings.cap)) return 'cap';
  if (log.keys.includes(candidate.key)) return 'repeat';
  if (findPressure(`${candidate.title} ${candidate.text}`).length > 0) return 'pressure';
  return undefined;
}

/** The log after sending `candidate` (a new day starts a new log). */
export function recordSent(log: ProactiveLog, candidate: ProactiveCandidate, now: Date): ProactiveLog {
  const day = localDay(now);
  const base = log.day === day ? log : { day, sent: 0, keys: [] };
  return { day, sent: base.sent + 1, keys: [...base.keys, candidate.key].slice(-50) };
}

/** A long sitting (continuous screen time): a short break, once per sitting length. */
export function breakCandidate(twinName: string, seconds: number, now: Date): ProactiveCandidate {
  const hours = (seconds / 3600).toFixed(1).replace(/\.0$/, '');
  return {
    key: `break:${localDay(now)}:${Math.floor(seconds / 3600)}`,
    title: `${twinName}: thoda break?`,
    text: `Aap ${hours} ghante se lagatar screen par hain. Paanch minute paani aur stretch ho jaaye?`,
  };
}

export interface UpcomingEvent {
  readonly title: string;
  /** Local "YYYY-MM-DDTHH:MM". */
  readonly start: string;
  readonly allDay: boolean;
}

/** An event starting in 5–30 minutes (not all-day): a heads-up, once per event. */
export function calendarCandidate(twinName: string, events: readonly UpcomingEvent[], now: Date): ProactiveCandidate | undefined {
  const soon = events
    .filter(event => !event.allDay)
    .map(event => ({ event, minutes: Math.round((new Date(event.start).getTime() - now.getTime()) / 60_000) }))
    .filter(entry => entry.minutes >= 5 && entry.minutes <= 30)
    .sort((a, b) => a.minutes - b.minutes)[0];
  if (!soon) return undefined;
  const title = soon.event.title.length > 60 ? `${soon.event.title.slice(0, 60)}…` : soon.event.title;
  return {
    key: `calendar:${soon.event.start}:${soon.event.title}`,
    title: `${twinName}: ${soon.minutes} minute mein`,
    text: `“${title}” ${soon.event.start.slice(11, 16)} baje shuru hoga.`,
  };
}
