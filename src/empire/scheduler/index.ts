/** Public API of the scheduler service (spec §2 services, phase 2). Storage is `storage/schedule.ts`. */
export {
  BACKGROUND_TIMEOUT_MS, Scheduler, TICK_MS,
  type JobContext, type JobResult, type ScheduledJob, type SchedulePort, type SchedulerHooks, type SchedulerOptions,
} from './runner.ts';
export { checkSchedule, localDay, nextOccurrence, parseTime, startOfLocalDay, type Schedule } from './schedule.ts';
export { ScheduleStore, type JobOutcome, type JobRow } from '../../storage/schedule.ts';
