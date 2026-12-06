/** Spec §11 proactive messages: capped, quiet hours, off switch, no repeats, no pressure; calendar heads-up opt-in. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  blockedReason, breakCandidate, calendarCandidate, DEFAULT_PROACTIVE_SETTINGS, recordSent, type ProactiveCandidate, type ProactiveLog,
} from '../src/empire/governance/proactive.ts';
import { findPressure } from '../src/empire/governance/no-pressure.ts';
import { ProactiveService } from '../src/main/services/proactive.ts';

const at = (hour: number, minute = 0) => new Date(2026, 11, 7, hour, minute);
const candidate: ProactiveCandidate = { key: 'k1', title: 'Vyom: thoda break?', text: 'Paanch minute stretch ho jaaye?' };
const empty: ProactiveLog = { day: '', sent: 0, keys: [] };

test('the gate: off, quiet hours, busy, cap, repeats and pressure all block', () => {
  const base = { now: at(15), settings: DEFAULT_PROACTIVE_SETTINGS, log: empty, busy: false };
  assert.equal(blockedReason(candidate, base), undefined);
  assert.equal(blockedReason(candidate, { ...base, settings: { ...DEFAULT_PROACTIVE_SETTINGS, enabled: false } }), 'off');
  assert.equal(blockedReason(candidate, { ...base, now: at(23) }), 'quiet');
  assert.equal(blockedReason(candidate, { ...base, now: at(7, 59) }), 'quiet');
  assert.equal(blockedReason(candidate, { ...base, busy: true }), 'busy');
  let log = empty;
  for (const key of ['a', 'b', 'c']) log = recordSent(log, { ...candidate, key }, at(15));
  assert.equal(blockedReason(candidate, { ...base, log }), 'cap', 'at most 3 a day');
  assert.equal(blockedReason(candidate, { ...base, log, now: new Date(2026, 11, 8, 15) }), undefined, 'a new day starts over');
  assert.equal(blockedReason(candidate, { ...base, log: recordSent(empty, candidate, at(15)) }), 'repeat');
  assert.equal(blockedReason({ ...candidate, text: 'Mujhe chhod ke mat jao, main akela ho jaunga' }, base), 'pressure');
});

test('templates carry no pressure; the calendar heads-up picks an event 5–30 minutes out', () => {
  const nudge = breakCandidate('Vyomara', 2.5 * 3600, at(15));
  assert.deepEqual(findPressure(`${nudge.title} ${nudge.text}`), []);
  assert.match(nudge.text, /2\.5 ghante/u);
  const events = [
    { title: 'Lunch', start: '2026-12-07T13:00', allDay: false },
    { title: 'Standup', start: '2026-12-07T15:20', allDay: false },
    { title: 'Holiday', start: '2026-12-07T00:00', allDay: true },
  ];
  const heads = calendarCandidate('Vyom', events, at(15));
  assert.equal(heads?.title, 'Vyom: 20 minute mein');
  assert.match(heads?.text ?? '', /Standup.*15:20/u);
  assert.equal(calendarCandidate('Vyom', events, at(15, 18)), undefined, 'two minutes out is too late to be useful');
});

test('the service saves settings (600), delivers through the gate, and checks the calendar only when asked', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-proactive-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const delivered: ProactiveCandidate[] = [];
  let calendarReads = 0;
  const service = new ProactiveService({
    path: join(dir, 'proactive.json'),
    isBusy: () => false,
    twinName: () => 'Vyom',
    deliver: item => delivered.push(item),
    now: () => at(15),
    planner: { async perform() { calendarReads += 1; return { detail: '', events: [{ title: 'Standup', start: '2026-12-07T15:20', end: '2026-12-07T15:35', calendar: 'Work', allDay: false }] }; } },
  });
  await service.load();
  assert.deepEqual(service.view(), { enabled: true, cap: 3, calendar: false, sentToday: 0 });
  assert.equal(await service.checkCalendar(), false);
  assert.equal(calendarReads, 0, 'the calendar is never read unless the owner turns the heads-up on');
  await service.update({ calendar: true });
  assert.equal(statSync(join(dir, 'proactive.json')).mode & 0o777, 0o600);
  assert.equal(await service.checkCalendar(), true);
  assert.equal(await service.checkCalendar(), false, 'once per event');
  assert.equal(await service.offer(candidate), true);
  assert.equal(service.view().sentToday, 2);
  await service.update({ enabled: false });
  assert.equal(await service.offer({ ...candidate, key: 'other' }), false);
  assert.equal(delivered.length, 2);
  const reloaded = new ProactiveService({ path: join(dir, 'proactive.json'), isBusy: () => false, twinName: () => 'Vyom', deliver: () => {}, now: () => at(16) });
  await reloaded.load();
  assert.deepEqual(reloaded.view(), { enabled: false, cap: 3, calendar: true, sentToday: 2 });
});
