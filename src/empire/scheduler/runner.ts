/**
 * The scheduler service (spec §2 services, §14 phase 2): a small local job
 * runner. Next runs are persisted (`storage/schedule.ts`), so a job missed
 * while the Mac slept or the app was closed runs once on the next tick, never
 * once per missed night. One job runs at a time, and a lease in SQLite keeps
 * two copies of a job from ever running together.
 *
 * Jobs yield to the owner (the resources-governor idea): nothing starts while
 * `isBusy()` says a request, a voice session or speech is running, a job that
 * needs it waits for the Mac to be idle or on power, and `interrupt()` (called
 * when a request starts) aborts a running job, which is retried later.
 */
import type { JobOutcome, JobRow } from '../../storage/schedule.ts';
import { checkSchedule, nextOccurrence, type Schedule } from './schedule.ts';

/** What a job's run says it did: real work, or nothing to do this time. */
export type JobResult = 'done' | 'skipped';

export interface JobContext {
  readonly now: Date;
  /** When this run was due (earlier than `now` on a catch-up run). */
  readonly dueAt: Date;
}

export interface ScheduledJob {
  /** Short kebab-case id; the persisted row's key. */
  readonly id: string;
  readonly schedule: Schedule;
  /** Seconds without keyboard or mouse input before it may start (default 0). */
  readonly idleSeconds?: number;
  /** Runs only on mains power (heavy model work at night). */
  readonly needsPower?: boolean;
  /** Hard limit per run (spec §7.3: 60 min for background jobs). */
  readonly timeoutMs?: number;
  readonly run: (signal: AbortSignal, context: JobContext) => Promise<JobResult>;
}

/** Signals from the host (main process). Each is optional, so tests and the CLI can leave them out. */
export interface SchedulerHooks {
  /** True while the owner is using the assistant: a request, a voice session, speech playing. */
  readonly isBusy: () => boolean;
  readonly idleSeconds?: () => number;
  readonly onBattery?: () => boolean;
}

/** The persisted part, as `ScheduleStore` implements it. */
export interface SchedulePort {
  ensure(id: string, nextRunAt: string): JobRow;
  get(id: string): JobRow | undefined;
  claim(id: string, at: string, staleBefore: string): boolean;
  finish(id: string, outcome: JobOutcome, at: string, nextRunAt: string, code?: string): void;
}

export interface SchedulerOptions {
  readonly store: SchedulePort;
  readonly jobs: readonly ScheduledJob[];
  readonly hooks: SchedulerHooks;
  readonly now?: () => Date;
  /** IDs, outcomes and codes only (CONTRIBUTING: never contents). */
  readonly log?: (event: Readonly<Record<string, unknown>>) => void;
}

/** Spec §7.3: background jobs get at most an hour. */
export const BACKGROUND_TIMEOUT_MS = 60 * 60_000;
/** How often the host should call `tick` (also on wake from sleep). */
export const TICK_MS = 60_000;

function errorCode(error: unknown): string {
  // Before `code`: a DOMException's numeric code (20) says nothing useful.
  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) return 'cancelled';
  if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string') return error.code;
  return 'internal-error';
}

export class Scheduler {
  readonly #store: SchedulePort;
  readonly #jobs: readonly ScheduledJob[];
  readonly #hooks: SchedulerHooks;
  readonly #now: () => Date;
  readonly #log: (event: Readonly<Record<string, unknown>>) => void;
  #running: { readonly id: string; readonly controller: AbortController; interrupted: boolean } | undefined;
  #ticking: Promise<void> | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;
  #stopped = false;

  constructor(options: SchedulerOptions) {
    const ids = new Set<string>();
    for (const job of options.jobs) {
      checkSchedule(job.schedule);
      if (ids.has(job.id)) throw new Error(`Job "${job.id}" is registered twice.`);
      ids.add(job.id);
    }
    this.#store = options.store;
    this.#jobs = options.jobs;
    this.#hooks = options.hooks;
    this.#now = options.now ?? (() => new Date());
    this.#log = options.log ?? (() => undefined);
    const now = this.#now();
    for (const job of this.#jobs) this.#store.ensure(job.id, nextOccurrence(job.schedule, now).toISOString());
  }

  /** The job running now, if any. */
  get running(): string | undefined {
    return this.#running?.id;
  }

  /** Ticks every `intervalMs` (unref'd, so it never keeps the process alive). */
  start(intervalMs = TICK_MS): void {
    if (this.#timer || this.#stopped) return;
    this.#timer = setInterval(() => void this.tick(), intervalMs);
    this.#timer.unref?.();
  }

  /** Stops ticking and aborts a running job (app quit). */
  stop(): void {
    this.#stopped = true;
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = undefined;
    this.interrupt();
  }

  /** Aborts the running job because the owner needs the machine; it stays due and runs later. */
  interrupt(): void {
    if (!this.#running) return;
    this.#running.interrupted = true;
    this.#running.controller.abort();
  }

  /** Runs every due job whose conditions hold, one after another. Overlapping calls share one pass. */
  tick(): Promise<void> {
    if (this.#ticking) return this.#ticking;
    this.#ticking = this.#pass().catch(() => {
      this.#log({ event: 'scheduler.tick-failed' });
    }).finally(() => {
      this.#ticking = undefined;
    });
    return this.#ticking;
  }

  #mayStart(job: ScheduledJob): boolean {
    if (this.#stopped || this.#hooks.isBusy()) return false;
    if (job.needsPower && this.#hooks.onBattery?.() === true) return false;
    const idle = job.idleSeconds ?? 0;
    if (idle > 0 && (this.#hooks.idleSeconds?.() ?? 0) < idle) return false;
    return true;
  }

  async #pass(): Promise<void> {
    for (const job of this.#jobs) {
      const row = this.#store.get(job.id);
      if (!row) continue;
      const now = this.#now();
      const dueAt = new Date(row.nextRunAt);
      if (Number.isNaN(dueAt.getTime())) {
        // A damaged row: reschedule rather than run at a random time.
        this.#store.finish(job.id, 'skipped', now.toISOString(), nextOccurrence(job.schedule, now).toISOString(), 'bad-row');
        continue;
      }
      if (dueAt.getTime() > now.getTime() || !this.#mayStart(job)) continue;
      await this.#runOne(job, dueAt, now);
    }
  }

  async #runOne(job: ScheduledJob, dueAt: Date, now: Date): Promise<void> {
    const timeout = job.timeoutMs ?? BACKGROUND_TIMEOUT_MS;
    const staleBefore = new Date(now.getTime() - timeout - 60_000).toISOString();
    if (!this.#store.claim(job.id, now.toISOString(), staleBefore)) return;
    const controller = new AbortController();
    const running = { id: job.id, controller, interrupted: false };
    this.#running = running;
    const timer = setTimeout(() => controller.abort(), timeout);
    const started = Date.now();
    let outcome: JobOutcome;
    let code: string | undefined;
    try {
      outcome = await job.run(controller.signal, { now, dueAt });
      if (running.interrupted) outcome = 'interrupted';
    } catch (error) {
      outcome = running.interrupted ? 'interrupted' : 'failed';
      code = running.interrupted ? undefined : errorCode(error);
    } finally {
      clearTimeout(timer);
      this.#running = undefined;
    }
    const end = this.#now();
    // Interrupted: stay due (the same due time), so the job runs once the owner is done.
    const next = outcome === 'interrupted' ? dueAt : nextOccurrence(job.schedule, end);
    try {
      this.#store.finish(job.id, outcome, end.toISOString(), next.toISOString(), code);
    } catch {
      // The store closed under us (app quit): the lease is released at the next start.
      return;
    }
    this.#log({ event: 'scheduler.job', job: job.id, outcome, ...(code ? { code } : {}), ms: Date.now() - started });
  }
}
