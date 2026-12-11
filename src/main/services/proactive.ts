/**
 * The proactive messages service (spec §11): the only way the twins speak
 * first. Candidates (a long sitting from the usage sampler, a calendar event
 * about to start) go through `empire/governance/proactive.ts`; what passes is
 * shown as a notification and in the chat. Settings and today's log live in
 * `proactive.json` (mode 600).
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { PlannerPort } from '../../core/planner.ts';
import {
  blockedReason, calendarCandidate, DEFAULT_PROACTIVE_SETTINGS, localDay, recordSent,
  type ProactiveCandidate, type ProactiveLog, type ProactiveSettings,
} from '../../empire/governance/proactive.ts';

export interface ProactiveDeps {
  readonly path: string;
  /** Busy: a request, listening, dictation or speech. */
  readonly isBusy: () => boolean;
  /** The active twin's display name. */
  readonly twinName: () => string;
  readonly deliver: (candidate: ProactiveCandidate) => void;
  readonly planner?: PlannerPort;
  readonly now?: () => Date;
}

export interface ProactiveView extends ProactiveSettings {
  readonly sentToday: number;
}

/** How often the calendar is checked for a heads-up. */
export const CALENDAR_CHECK_MS = 5 * 60_000;

export class ProactiveService {
  #settings: ProactiveSettings = DEFAULT_PROACTIVE_SETTINGS;
  #log: ProactiveLog = { day: '', sent: 0, keys: [] };
  #timer: ReturnType<typeof setInterval> | undefined;
  readonly #deps: ProactiveDeps;

  constructor(deps: ProactiveDeps) {
    this.#deps = deps;
  }

  #now(): Date {
    return this.#deps.now?.() ?? new Date();
  }

  async load(): Promise<void> {
    try {
      const value = JSON.parse(await readFile(this.#deps.path, 'utf8')) as { settings?: Partial<ProactiveSettings>; log?: ProactiveLog };
      const saved = value.settings ?? {};
      this.#settings = {
        enabled: typeof saved.enabled === 'boolean' ? saved.enabled : DEFAULT_PROACTIVE_SETTINGS.enabled,
        cap: Number.isInteger(saved.cap) && (saved.cap as number) >= 0 && (saved.cap as number) <= 10 ? saved.cap as number : DEFAULT_PROACTIVE_SETTINGS.cap,
        calendar: saved.calendar === true,
      };
      if (value.log && typeof value.log.day === 'string' && Number.isInteger(value.log.sent) && Array.isArray(value.log.keys)) this.#log = value.log;
    } catch {
      this.#settings = DEFAULT_PROACTIVE_SETTINGS;
    }
  }

  async #save(): Promise<void> {
    await mkdir(dirname(this.#deps.path), { recursive: true });
    await writeFile(this.#deps.path, `${JSON.stringify({ settings: this.#settings, log: this.#log })}\n`, { mode: 0o600 });
  }

  view(): ProactiveView {
    return { ...this.#settings, sentToday: this.#log.day === localDay(this.#now()) ? this.#log.sent : 0 };
  }

  async update(change: Partial<ProactiveSettings>): Promise<ProactiveView> {
    this.#settings = {
      enabled: typeof change.enabled === 'boolean' ? change.enabled : this.#settings.enabled,
      cap: Number.isInteger(change.cap) && (change.cap as number) >= 0 && (change.cap as number) <= 10 ? change.cap as number : this.#settings.cap,
      calendar: typeof change.calendar === 'boolean' ? change.calendar : this.#settings.calendar,
    };
    await this.#save();
    return this.view();
  }

  /** Sends `candidate` when the gate allows; returns whether it went. */
  async offer(candidate: ProactiveCandidate): Promise<boolean> {
    const now = this.#now();
    if (blockedReason(candidate, { now, settings: this.#settings, log: this.#log, busy: this.#deps.isBusy() }) !== undefined) return false;
    this.#log = recordSent(this.#log, candidate, now);
    await this.#save().catch(() => undefined);
    this.#deps.deliver(candidate);
    return true;
  }

  /** One calendar check: a heads-up for an event starting in 5–30 minutes, when the owner turned it on. */
  async checkCalendar(signal: AbortSignal = AbortSignal.timeout(30_000)): Promise<boolean> {
    if (!this.#settings.enabled || !this.#settings.calendar || !this.#deps.planner) return false;
    const now = this.#now();
    try {
      const result = await this.#deps.planner.perform({ kind: 'events', from: localDay(now), days: 1 }, signal);
      const candidate = calendarCandidate(this.#deps.twinName(), result.events ?? [], now);
      return candidate ? await this.offer(candidate) : false;
    } catch {
      return false;
    }
  }

  start(): void {
    this.stop();
    this.#timer = setInterval(() => void this.checkCalendar(), CALENDAR_CHECK_MS);
    this.#timer.unref?.();
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = undefined;
  }
}
