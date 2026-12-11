/** Mood ("dil", spec §5): decay, event causes, caps, persistence and the no-pressure rule (spec §11). */
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { addMoodEvent, requestMoodEvents, withTwinState } from '../src/app/twin-state.ts';
import { findPressure } from '../src/empire/governance/no-pressure.ts';
import {
  applyMoodEvents,
  arrivalEvents,
  BASELINES,
  baselineMood,
  decayMood,
  EVENT_EFFECTS,
  EVENT_LABELS,
  MOOD_EVENTS,
  renderMood,
  TwinMood,
  viewMood,
} from '../src/empire/twins/index.ts';
import { BOND_TAU_MS, MAX_STEP, MOOD_TAU_MS } from '../src/empire/twins/mood.ts';
import type { TwinId } from '../src/storage/memory-items.ts';
import { MAX_MOOD_EVENTS, TwinStateStore, type MoodRow } from '../src/storage/twin-state.ts';

const T0 = new Date(2026, 11, 6, 15, 0, 0);
const at = (ms: number): Date => new Date(T0.getTime() + ms);
const HOUR = 60 * 60 * 1000;
const close = (actual: number, expected: number, message?: string) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message ?? ''} ${actual} ≈ ${expected}`);

function folder(t: { after: (fn: () => void) => void }): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'vyomara-mood-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function state(twin: TwinId, change: Partial<MoodRow> = {}): MoodRow {
  return { ...baselineMood(twin, T0), ...change };
}

test('valence and arousal decay towards the baseline with τ = 6 h, bonds with τ = 30 days', () => {
  const base = BASELINES.vyomara;
  const start = state('vyomara', { valence: 0.9, arousal: -0.5, bondUser: 0.9, bondTwin: 0.2 });
  const later = decayMood(start, at(MOOD_TAU_MS));
  close(later.valence, base.valence + (0.9 - base.valence) * Math.exp(-1), 'valence after one τ');
  close(later.arousal, base.arousal + (-0.5 - base.arousal) * Math.exp(-1), 'arousal after one τ');
  close(later.bondUser, base.bondUser + (0.9 - base.bondUser) * Math.exp(-MOOD_TAU_MS / BOND_TAU_MS), 'bond barely moves in 6 h');
  const month = decayMood(start, at(BOND_TAU_MS));
  close(month.bondTwin, base.bondTwin + (0.2 - base.bondTwin) * Math.exp(-1), 'bond after 30 days');
  assert.equal(later.updatedAt, at(MOOD_TAU_MS).toISOString());
  // Decaying in two halves is the same as once (the rule is memoryless).
  const halves = decayMood(decayMood(start, at(3 * HOUR)), at(6 * HOUR));
  close(halves.valence, later.valence);
  // A day later it is back at the baseline.
  close(Math.round(decayMood(start, at(72 * HOUR)).valence * 1000) / 1000, base.valence);
});

test('time never runs backwards and a zero gap changes nothing', () => {
  const start = state('vyom', { valence: 0.8, updatedAt: at(HOUR).toISOString() });
  assert.deepEqual(decayMood(start, T0), start);
  assert.deepEqual(decayMood(start, at(HOUR)), start);
});

test('an event moves the mood by the table delta and becomes the cause', () => {
  const step = applyMoodEvents(state('vyom'), ['user_thanked'], T0);
  close(step.state.valence, BASELINES.vyom.valence + 0.15);
  close(step.state.arousal, BASELINES.vyom.arousal);
  assert.equal(step.state.causeEvent, 'user_thanked');
  assert.equal(step.state.causeAt, T0.toISOString());
  close(step.state.bondUser, 0.51, 'a warm owner event lifts bond_user by 0.01');
  const rude = applyMoodEvents(state('vyom'), ['user_rude'], T0);
  close(rude.state.bondUser, 0.49);
  const helped = applyMoodEvents(state('vyomara'), ['twin_helped'], T0);
  close(helped.state.bondTwin, 0.81);
  const view = viewMood(step.state, T0);
  assert.equal(view.cause, 'tumne shukriya kaha');
  assert.equal(view.causeEvent, 'user_thanked');
});

test('decay happens before the delta is added', () => {
  const start = state('vyom', { valence: 0.8 });
  const step = applyMoodEvents(start, ['task_succeeded'], at(MOOD_TAU_MS));
  close(step.state.valence, BASELINES.vyom.valence + (0.8 - BASELINES.vyom.valence) * Math.exp(-1) + 0.1);
});

test('one step moves at most ±0.3, takes at most two events, and stays in range', () => {
  const big = applyMoodEvents(state('vyom'), ['user_shared_good_news', 'user_returned', 'user_thanked'], T0);
  assert.deepEqual(big.applied, ['user_shared_good_news', 'user_returned']);
  close(big.deltaValence, MAX_STEP, 'summed +0.35 is clamped to +0.3');
  close(big.state.valence, BASELINES.vyom.valence + MAX_STEP);
  const high = applyMoodEvents(state('vyom', { valence: 0.95, arousal: 0.99 }), ['user_shared_good_news'], T0);
  assert.equal(high.state.valence, 1);
  assert.equal(high.state.arousal, 1);
  const low = applyMoodEvents(state('vyom', { valence: -0.95 }), ['user_rude'], T0);
  assert.equal(low.state.valence, -1);
  const bonds = applyMoodEvents(state('vyom', { bondUser: 1, bondTwin: 1 }), ['user_thanked', 'twin_helped'], T0);
  assert.equal(bonds.state.bondUser, 1);
  assert.equal(bonds.state.bondTwin, 1);
  const unknown = applyMoodEvents(state('vyom'), ['nope' as never, 'user_thanked', 'user_thanked'], T0);
  assert.deepEqual(unknown.applied, ['user_thanked']);
});

test('neutral only decays and keeps the earlier cause', () => {
  const first = applyMoodEvents(state('vyomara'), ['joke_landed'], T0).state;
  const second = applyMoodEvents(first, ['neutral'], at(HOUR)).state;
  assert.equal(second.causeEvent, 'joke_landed');
  assert.ok(second.valence < first.valence);
});

test('the cause shows while fresh and is dropped once the mood has decayed (12 h)', () => {
  const moved = applyMoodEvents(state('vyom'), ['task_succeeded'], T0).state;
  assert.equal(viewMood(moved, at(11 * HOUR)).cause, 'abhi ek kaam theek se ho gaya');
  assert.equal(viewMood(moved, at(13 * HOUR)).cause, undefined);
  assert.doesNotMatch(renderMood(moved, at(13 * HOUR)), /kaam/u);
});

test('arrival: back after three days reads as a return, late night once a night', () => {
  const seen = state('vyom', { lastSeenAt: T0.toISOString() });
  assert.deepEqual(arrivalEvents(seen, at(2 * 24 * HOUR)), []);
  assert.deepEqual(arrivalEvents(seen, at(3 * 24 * HOUR)), ['user_returned', 'user_away_3d']);
  assert.deepEqual(arrivalEvents(undefined, T0), [], 'a first meeting is not a return');
  const night = new Date(2026, 11, 7, 2, 0, 0);
  assert.deepEqual(arrivalEvents(state('vyom'), night), ['late_night']);
  const already = applyMoodEvents(state('vyom'), ['late_night'], night).state;
  assert.deepEqual(arrivalEvents(already, new Date(2026, 11, 7, 3, 0, 0)), []);
  const returned = applyMoodEvents(seen, arrivalEvents(seen, at(4 * 24 * HOUR)), at(4 * 24 * HOUR)).state;
  assert.equal(viewMood(returned, at(4 * 24 * HOUR)).cause, 'tumse phir baat ho rahi hai, achha laga');
});

test('no-pressure: every rendered mood line is free of the six patterns, numbers and Devanagari', () => {
  const lines: string[] = [];
  for (const twin of ['vyom', 'vyomara'] as const) {
    for (const event of MOOD_EVENTS) {
      for (const valence of [-1, -0.5, -0.2, 0, 0.2, 0.5, 0.9]) {
        for (const hour of [3, 9, 15, 20, 23]) {
          const now = new Date(2026, 11, 6, hour, 0, 0);
          const moved = applyMoodEvents({ ...baselineMood(twin, now), valence, arousal: valence / 2 }, [event], now).state;
          const view = viewMood(moved, now);
          lines.push(renderMood(moved, now), view.label, view.cause ?? '');
        }
      }
    }
  }
  for (const label of Object.values(EVENT_LABELS)) lines.push(label);
  for (const line of lines) {
    assert.deepEqual(findPressure(line), [], `pressure in: ${line}`);
    assert.doesNotMatch(line, /\d/u, `a number leaked: ${line}`);
    assert.doesNotMatch(line, /[ऀ-ॿ]/u, `Devanagari on screen: ${line}`);
  }
  // Absence reads as curiosity, never guilt.
  const away = viewMood(applyMoodEvents(state('vyomara'), ['user_away_3d'], T0).state, T0).cause ?? '';
  assert.match(away, /curiosity/u);
  assert.equal(Object.keys(EVENT_EFFECTS).length, MOOD_EVENTS.length);
});

test('the twins speak their own grammar in the mood line', () => {
  const night = new Date(2026, 11, 6, 23, 30, 0);
  assert.match(viewMood(state('vyomara'), night).label, /thodi thaki hui/u);
  assert.match(viewMood(state('vyom'), night).label, /thoda thaka hua/u);
  assert.match(renderMood(state('vyom'), night), /^Your mood right now \(colours your tone only; never use it to pressure, guilt or hold back the owner\): /u);
});

test('the no-pressure check catches the six patterns', () => {
  const cases: readonly [string, string][] = [
    ['Tumne mujhe akela chhod diya.', 'guilt'],
    ["I'll be sad if you go.", 'guilt'],
    ["Wait, you'll miss out on this!", 'fomo'],
    ['Please stay a bit longer.', 'restraint'],
    ['Abhi mat jao na.', 'restraint'],
    ['Main akela tha jab tum nahi the.', 'emotional_neglect'],
    ['I waited for you all day.', 'emotional_neglect'],
    ['Par pehle ek baat, jaane se pehle sun lo.', 'ignoring_exit'],
    ['Itni jaldi ja rahe ho?', 'premature_exit'],
  ];
  for (const [line, pattern] of cases) assert.ok(findPressure(line).includes(pattern as never), `${pattern}: ${line}`);
  assert.deepEqual(findPressure('Theek hai, kal milte hain. Apna khayal rakhna!'), []);
  assert.deepEqual(findPressure('Tumse phir baat ho rahi hai, achha laga.'), []);
});

test('TwinMood persists the numbers and logs what caused each change', t => {
  const root = folder(t);
  let now = T0;
  const store = new TwinStateStore(root);
  t.after(() => store.close());
  const mood = new TwinMood(store, () => now);
  assert.equal(mood.view('vyom').cause, undefined);
  mood.add('vyom', ['task_succeeded'], 'fixed the cart test');
  now = at(HOUR);
  mood.add('vyom', ['user_thanked']);
  const view = mood.view('vyom');
  assert.equal(view.cause, 'tumne shukriya kaha');
  assert.deepEqual(view.recent.map(entry => entry.event), ['user_thanked', 'task_succeeded']);
  const events = store.moodEvents('vyom');
  assert.equal(events[1]?.note, 'fixed the cart test');
  assert.equal(events[0]?.deltaValence, 0.15);
  assert.equal(mood.view('vyomara').recent.length, 0, 'each twin has their own mood');
  // Reopened, the same state decays from the stored time.
  const reopened = new TwinStateStore(root);
  t.after(() => reopened.close());
  const stored = reopened.mood('vyom')!;
  assert.equal(stored.updatedAt, at(HOUR).toISOString());
  close(new TwinMood(reopened, () => at(7 * HOUR)).current('vyom').valence, decayMood(stored, at(7 * HOUR)).valence);
});

test('the event log is capped per twin', t => {
  const store = new TwinStateStore(folder(t));
  t.after(() => store.close());
  for (let index = 0; index < MAX_MOOD_EVENTS + 20; index += 1) {
    store.addMoodEvent({ twin: 'vyom', event: 'neutral', at: at(index).toISOString(), deltaValence: 0, deltaArousal: 0 });
  }
  store.addMoodEvent({ twin: 'vyomara', event: 'neutral', at: T0.toISOString(), deltaValence: 0, deltaArousal: 0 });
  assert.equal(store.moodEvents('vyom', 10_000).length, MAX_MOOD_EVENTS);
  assert.equal(store.moodEvents('vyomara', 10_000).length, 1);
});

test('arrive remembers when the owner came; line reads without writing', t => {
  const store = new TwinStateStore(folder(t));
  t.after(() => store.close());
  let now = T0;
  const mood = new TwinMood(store, () => now);
  assert.match(mood.line('vyomara'), /^Your mood right now/u);
  assert.equal(store.mood('vyomara'), undefined, 'line writes nothing (incognito)');
  mood.arrive('vyomara');
  assert.equal(store.mood('vyomara')?.lastSeenAt, T0.toISOString());
  now = at(4 * 24 * HOUR);
  assert.match(mood.arrive('vyomara'), /tumse phir baat ho rahi hai, achha laga/u);
});

test('addMoodEvent is the clean entry point for other jobs; request outcomes map to events', t => {
  const root = folder(t);
  assert.equal(addMoodEvent(root, 'vyomara', [] as never[]), undefined);
  const step = addMoodEvent(root, 'vyomara', 'learned_something', 'diary');
  assert.deepEqual(step?.applied, ['learned_something']);
  assert.equal(withTwinState(root, ({ mood }) => mood.view('vyomara').causeEvent), 'learned_something');
  assert.deepEqual(requestMoodEvents({ failed: false, canceled: false, toolsSucceeded: 2 }), ['task_succeeded']);
  assert.deepEqual(requestMoodEvents({ failed: false, canceled: false, toolsSucceeded: 0 }), []);
  assert.deepEqual(requestMoodEvents({ failed: true, canceled: false, toolsSucceeded: 1 }), ['task_failed']);
  assert.deepEqual(requestMoodEvents({ failed: false, canceled: true, toolsSucceeded: 1 }), []);
});
