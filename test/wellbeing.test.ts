/** Spec §11 wellbeing: screen time and late night give one gentle hint a day, never pressure; incognito marks nothing. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { wellbeingFor } from '../src/app/wellbeing.ts';
import { findPressure } from '../src/empire/governance/no-pressure.ts';
import { wellbeingHint } from '../src/empire/governance/wellbeing.ts';

test('thresholds: 6 h a break, 10 h people too, 1–5 am rest; nothing otherwise or twice', () => {
  assert.equal(wellbeingHint({ screenSeconds: 3 * 3600, hour: 15, hintedToday: false }), undefined);
  assert.match(wellbeingHint({ screenSeconds: 7 * 3600, hour: 15, hintedToday: false }) ?? '', /about 7 hours.*short break/u);
  assert.match(wellbeingHint({ screenSeconds: 11 * 3600, hour: 15, hintedToday: false }) ?? '', /friends or family/u);
  assert.match(wellbeingHint({ screenSeconds: 0, hour: 2, hintedToday: false }) ?? '', /very late/u);
  assert.equal(wellbeingHint({ screenSeconds: 0, hour: 5, hintedToday: false }), undefined);
  assert.equal(wellbeingHint({ screenSeconds: 11 * 3600, hour: 2, hintedToday: true }), undefined);
  for (const seconds of [7, 11].map(hours => hours * 3600)) {
    assert.deepEqual(findPressure(wellbeingHint({ screenSeconds: seconds, hour: 15, hintedToday: false })!), []);
  }
});

test('once a day from the usage sampler; incognito reads but never marks', () => {
  const meta = new Map<string, string>();
  const store = { getMeta: (key: string) => meta.get(key), setMeta: (key: string, value: string) => { meta.set(key, value); } };
  const now = new Date(2026, 11, 6, 16, 0);
  const usage = { usageSince: () => [{ day: '2026-12-06', app: 'Code', seconds: 5 * 3600 }, { day: '2026-12-06', app: 'Chrome', seconds: 2 * 3600 }, { day: '2026-12-05', app: 'Code', seconds: 9 * 3600 }] };
  assert.ok(wellbeingFor(store, usage, { now, incognito: true }));
  assert.equal(meta.size, 0, 'incognito writes nothing');
  assert.match(wellbeingFor(store, usage, { now }) ?? '', /about 7 hours/u, 'only today counts (5 h + 2 h)');
  assert.equal(wellbeingFor(store, usage, { now }), undefined, 'not twice the same day');
  assert.ok(wellbeingFor(store, usage, { now: new Date(2026, 11, 7, 2, 0) }), 'a new day (late night) may hint again');
  assert.equal(wellbeingFor(store, undefined, { now: new Date(2026, 11, 8, 15, 0) }), undefined, 'no usage data and daytime: nothing');
});
