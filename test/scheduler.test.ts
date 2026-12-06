/** The scheduler service (spec phase 2): persisted next runs, one catch-up, one copy, yields to the owner. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { nextOccurrence, Scheduler, ScheduleStore, type ScheduledJob, type SchedulerHooks } from '../src/empire/scheduler/index.ts';

function folder(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-schedule-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function openStore(t: { after: (fn: () => void) => void }, dir: string): ScheduleStore {
  const store = new ScheduleStore(dir);
  t.after(() => store.close());
  return store;
}

const idle: SchedulerHooks = { isBusy: () => false };

function countingJob(id = 'nightly', extra: Partial<ScheduledJob> = {}): ScheduledJob & { runs: Date[] } {
  const runs: Date[] = [];
  return { id, schedule: { kind: 'daily', at: '03:30' }, run: async (_signal, { dueAt }) => { runs.push(dueAt); return 'done'; }, runs, ...extra };
}

test('nextOccurrence: daily, weekly and every, always strictly after', () => {
  const at = new Date(2026, 11, 6, 3, 30); // Sunday 03:30 local
  assert.deepEqual(nextOccurrence({ kind: 'daily', at: '03:30' }, at), new Date(2026, 11, 7, 3, 30));
  assert.deepEqual(nextOccurrence({ kind: 'daily', at: '04:00' }, at), new Date(2026, 11, 6, 4, 0));
  assert.deepEqual(nextOccurrence({ kind: 'weekly', weekday: 0, at: '04:00' }, at), new Date(2026, 11, 6, 4, 0));
  assert.deepEqual(nextOccurrence({ kind: 'weekly', weekday: 0, at: '03:00' }, at), new Date(2026, 11, 13, 3, 0));
  assert.deepEqual(nextOccurrence({ kind: 'every', minutes: 30 }, at), new Date(2026, 11, 6, 4, 0));
  assert.throws(() => nextOccurrence({ kind: 'daily', at: '25:00' }, at), /HH:MM/u);
  assert.throws(() => nextOccurrence({ kind: 'weekly', weekday: 7, at: '01:00' }, at), /weekday/u);
});

test('a job missed for several nights runs once on the next tick, then waits for the next night', async t => {
  const dir = folder(t);
  let now = new Date(2026, 11, 1, 12, 0);
  const job = countingJob();
  const store = openStore(t, dir);
  const scheduler = new Scheduler({ store, jobs: [job], hooks: idle, now: () => now });
  assert.equal(store.get('nightly')?.nextRunAt, new Date(2026, 11, 2, 3, 30).toISOString());
  await scheduler.tick();
  assert.equal(job.runs.length, 0, 'not due yet');

  now = new Date(2026, 11, 5, 9, 0); // three nights asleep
  await scheduler.tick();
  await scheduler.tick();
  assert.equal(job.runs.length, 1, 'one catch-up run, not three');
  assert.equal(store.get('nightly')?.lastOutcome, 'done');
  assert.equal(store.get('nightly')?.nextRunAt, new Date(2026, 11, 6, 3, 30).toISOString());
});

test('next runs survive a restart; a fresh scheduler does not reset them', async t => {
  const dir = folder(t);
  const first = new ScheduleStore(dir);
  new Scheduler({ store: first, jobs: [countingJob()], hooks: idle, now: () => new Date(2026, 11, 1, 12, 0) });
  first.close();
  const store = openStore(t, dir);
  const job = countingJob();
  const later = new Date(2026, 11, 3, 8, 0);
  const scheduler = new Scheduler({ store, jobs: [job], hooks: idle, now: () => later });
  await scheduler.tick();
  assert.equal(job.runs.length, 1, 'the run missed while the app was closed catches up');
  assert.deepEqual(job.runs[0], new Date(2026, 11, 2, 3, 30));
});

test('nothing starts while the owner is busy, the Mac is not idle, or on battery for a power job', async t => {
  const store = openStore(t, folder(t));
  const now = new Date(2026, 11, 3, 4, 0);
  let busy = true;
  let idleSeconds = 0;
  let battery = true;
  const job = countingJob('nightly', { idleSeconds: 600, needsPower: true });
  store.ensure('nightly', new Date(2026, 11, 3, 3, 30).toISOString());
  const scheduler = new Scheduler({
    store, jobs: [job], now: () => now,
    hooks: { isBusy: () => busy, idleSeconds: () => idleSeconds, onBattery: () => battery },
  });
  await scheduler.tick();
  busy = false;
  await scheduler.tick();
  idleSeconds = 900;
  await scheduler.tick();
  assert.equal(job.runs.length, 0, 'busy, then not idle, then on battery');
  battery = false;
  await scheduler.tick();
  assert.equal(job.runs.length, 1);
});

test('never two copies: overlapping ticks share one pass, and a held lease blocks a second runner', async t => {
  const dir = folder(t);
  const store = openStore(t, dir);
  const now = new Date(2026, 11, 3, 4, 0);
  let release: () => void = () => undefined;
  let runs = 0;
  const slow: ScheduledJob = {
    id: 'nightly', schedule: { kind: 'daily', at: '03:30' },
    run: () => { runs += 1; return new Promise(resolve => { release = () => resolve('done'); }); },
  };
  store.ensure('nightly', new Date(2026, 11, 3, 3, 30).toISOString());
  const scheduler = new Scheduler({ store, jobs: [slow], hooks: idle, now: () => now });
  const first = scheduler.tick();
  const second = scheduler.tick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(scheduler.running, 'nightly');

  // Another runner on the same database (e.g. a second process) cannot claim it.
  const otherStore = openStore(t, dir);
  let otherRuns = 0;
  const other = new Scheduler({ store: otherStore, jobs: [{ ...slow, run: async () => { otherRuns += 1; return 'done'; } }], hooks: idle, now: () => now });
  await other.tick();
  assert.equal(otherRuns, 0, 'the lease is held');

  release();
  await Promise.all([first, second]);
  assert.equal(runs, 1);
});

test('interrupt aborts the running job, which stays due and runs once the owner is done', async t => {
  const store = openStore(t, folder(t));
  const now = new Date(2026, 11, 3, 4, 0);
  const due = new Date(2026, 11, 3, 3, 30).toISOString();
  store.ensure('nightly', due);
  let attempts = 0;
  const job: ScheduledJob = {
    id: 'nightly', schedule: { kind: 'daily', at: '03:30' },
    run: signal => {
      attempts += 1;
      if (attempts > 1) return Promise.resolve('done');
      return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('stop', 'AbortError'))));
    },
  };
  const scheduler = new Scheduler({ store, jobs: [job], hooks: idle, now: () => now });
  const pass = scheduler.tick();
  await new Promise(resolve => setImmediate(resolve));
  scheduler.interrupt();
  await pass;
  assert.equal(store.get('nightly')?.lastOutcome, 'interrupted');
  assert.equal(store.get('nightly')?.nextRunAt, due, 'still due');
  assert.equal(store.get('nightly')?.runningSince, undefined, 'lease released');
  await scheduler.tick();
  assert.equal(attempts, 2);
  assert.equal(store.get('nightly')?.lastOutcome, 'done');
});

test('a failing job records a code (never a message) and waits for its next occurrence', async t => {
  const store = openStore(t, folder(t));
  const now = new Date(2026, 11, 3, 4, 0);
  store.ensure('nightly', new Date(2026, 11, 3, 3, 30).toISOString());
  const logs: Record<string, unknown>[] = [];
  const job: ScheduledJob = {
    id: 'nightly', schedule: { kind: 'daily', at: '03:30' },
    run: async () => { throw Object.assign(new Error('secret owner text'), { code: 'unavailable' }); },
  };
  const scheduler = new Scheduler({ store, jobs: [job], hooks: idle, now: () => now, log: event => logs.push({ ...event }) });
  await scheduler.tick();
  const row = store.get('nightly');
  assert.equal(row?.lastOutcome, 'failed');
  assert.equal(row?.lastCode, 'unavailable');
  assert.equal(row?.nextRunAt, new Date(2026, 11, 4, 3, 30).toISOString());
  assert.ok(!JSON.stringify(logs).includes('secret owner text'));
});

test('a job that outlives its limit is aborted; duplicate ids and bad schedules are refused', async t => {
  const store = openStore(t, folder(t));
  const now = new Date(2026, 11, 3, 4, 0);
  store.ensure('slow', new Date(2026, 11, 3, 3, 30).toISOString());
  const slow: ScheduledJob = {
    id: 'slow', schedule: { kind: 'daily', at: '03:30' }, timeoutMs: 20,
    run: signal => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('t', 'AbortError')))),
  };
  await new Scheduler({ store, jobs: [slow], hooks: idle, now: () => now }).tick();
  assert.equal(store.get('slow')?.lastOutcome, 'failed');
  assert.equal(store.get('slow')?.lastCode, 'cancelled');
  assert.throws(() => new Scheduler({ store, jobs: [countingJob('a'), countingJob('a')], hooks: idle }), /twice/u);
  assert.throws(() => new Scheduler({ store, jobs: [{ ...countingJob('b'), schedule: { kind: 'every', minutes: 0 } }], hooks: idle }), /minutes/u);
});
