/**
 * The desktop's background scheduler: `empire/scheduler` with the jobs of
 * `app/background-jobs.ts`, persisted in `<data>/schedule.db`. The host hooks:
 * busy while a request, a voice session, dictation or a spoken reply runs
 * (`isBusy`, passed in, so the resources governor can widen it), idle time and
 * battery from Electron's `powerMonitor`. Ticks every minute and on wake from
 * sleep, so a missed night catches up once. A starting request calls
 * `interrupt()`; the job is retried when the owner is done.
 */
import { powerMonitor } from 'electron';
import { backgroundJobs } from '../../app/application.ts';
import type { AppConfig } from '../../config/config.ts';
import { Scheduler, ScheduleStore } from '../../empire/scheduler/index.ts';

export interface BackgroundSchedulerDeps {
  readonly config: () => AppConfig | undefined;
  readonly twinDataFolder: string;
  /** True while the owner is using the assistant; nothing starts then. */
  readonly isBusy: () => boolean;
}

export class BackgroundScheduler {
  readonly #deps: BackgroundSchedulerDeps;
  #store: ScheduleStore | undefined;
  #scheduler: Scheduler | undefined;
  readonly #onResume = (): void => {
    void this.#scheduler?.tick();
  };

  constructor(deps: BackgroundSchedulerDeps) {
    this.#deps = deps;
  }

  /** Opens the schedule and starts ticking; a failure leaves the app running without background jobs. */
  start(dataDirectory: string): void {
    if (this.#scheduler) return;
    try {
      this.#store = new ScheduleStore(dataDirectory);
      // The app holds the single-instance lock: a lease left now died with the previous process.
      this.#store.releaseLeases();
      this.#scheduler = new Scheduler({
        store: this.#store,
        jobs: backgroundJobs({ config: this.#deps.config, twinDataFolder: this.#deps.twinDataFolder }),
        hooks: {
          isBusy: this.#deps.isBusy,
          idleSeconds: () => powerMonitor.getSystemIdleTime(),
          onBattery: () => powerMonitor.isOnBatteryPower(),
        },
        log: event => console.error(JSON.stringify(event)),
      });
      this.#scheduler.start();
      powerMonitor.on('resume', this.#onResume);
    } catch {
      console.error(JSON.stringify({ event: 'scheduler.start-failed' }));
      this.stop();
    }
  }

  /** A request is starting: abort the running job (it runs again later). */
  interrupt(): void {
    this.#scheduler?.interrupt();
  }

  stop(): void {
    powerMonitor.off('resume', this.#onResume);
    this.#scheduler?.stop();
    this.#scheduler = undefined;
    try { this.#store?.close(); } catch { /* already closed */ }
    this.#store = undefined;
  }
}
