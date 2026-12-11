/**
 * Mood ("dil", spec §5): numbers owned by code, never by the model. Each twin
 * has valence and arousal that drift back to a baseline (τ = 6 h), bonds that
 * drift slowly (τ = 30 days), and an energy that follows the clock. Events
 * from a fixed table move the numbers, at most ±0.3 per step, and the latest
 * one is kept as the cause. Rendering gives one Roman-Hinglish sentence for
 * the per-turn context (never the system prompt) and a label plus cause for
 * the owner; raw numbers are never shown.
 *
 * Guardrail (spec §11): mood is never leverage. The phrases below are checked
 * by `findPressure` in tests, and `user_away_3d` only ever reads as curiosity.
 */
import type { TwinId } from '../../storage/memory-items.ts';
import type { MoodRow } from '../../storage/twin-state.ts';

export const MOOD_EVENTS = [
  'user_thanked',
  'user_shared_good_news',
  'user_sad',
  'user_rude',
  'task_succeeded',
  'task_failed',
  'user_away_3d',
  'user_returned',
  'twin_helped',
  'late_night',
  'joke_landed',
  'learned_something',
  'owner_praised_twin',
  'neutral',
] as const;

export type MoodEvent = typeof MOOD_EVENTS[number];

interface EventEffect {
  readonly valence: number;
  readonly arousal: number;
  /** Which bond moves by BOND_STEP, and which way ("events of the same kind"). */
  readonly bond?: 'user+' | 'user-' | 'twin+';
}

/** Spec §5 event table (Δv, Δa); bonds as noted. */
export const EVENT_EFFECTS: Readonly<Record<MoodEvent, EventEffect>> = {
  user_thanked: { valence: 0.15, arousal: 0, bond: 'user+' },
  user_shared_good_news: { valence: 0.2, arousal: 0.1, bond: 'user+' },
  user_sad: { valence: -0.1, arousal: -0.05 },
  user_rude: { valence: -0.15, arousal: 0.1, bond: 'user-' },
  task_succeeded: { valence: 0.1, arousal: 0 },
  task_failed: { valence: -0.1, arousal: 0.05 },
  user_away_3d: { valence: 0, arousal: -0.1 },
  user_returned: { valence: 0.15, arousal: 0.1, bond: 'user+' },
  twin_helped: { valence: 0.05, arousal: 0, bond: 'twin+' },
  late_night: { valence: 0, arousal: -0.1 },
  joke_landed: { valence: 0.1, arousal: 0.1, bond: 'user+' },
  learned_something: { valence: 0.05, arousal: 0.05 },
  owner_praised_twin: { valence: 0.1, arousal: 0, bond: 'user+' },
  neutral: { valence: 0, arousal: 0 },
};

/** Valence and arousal decay time constant (6 h). */
export const MOOD_TAU_MS = 6 * 60 * 60 * 1000;
/** Bond decay time constant (30 days). */
export const BOND_TAU_MS = 30 * 24 * 60 * 60 * 1000;
/** The largest change one step may make to valence or arousal. */
export const MAX_STEP = 0.3;
/** At most this many events per step (the worker classifies a turn into ≤ 2). */
export const MAX_EVENTS_PER_STEP = 2;
export const BOND_STEP = 0.01;
/** After this long the cause is stale: the mood has mostly decayed back. */
export const CAUSE_FRESH_MS = 12 * 60 * 60 * 1000;
/** The owner counts as away after this long without a request. */
export const AWAY_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_NOTE_CHARS = 200;

export interface MoodBaseline {
  readonly valence: number;
  readonly arousal: number;
  readonly bondUser: number;
  readonly bondTwin: number;
}

export const BASELINES: Readonly<Record<TwinId, MoodBaseline>> = {
  vyom: { valence: 0.2, arousal: 0.1, bondUser: 0.5, bondTwin: 0.8 },
  vyomara: { valence: 0.3, arousal: 0.2, bondUser: 0.5, bondTwin: 0.8 },
};

export function isMoodEvent(value: unknown): value is MoodEvent {
  return typeof value === 'string' && (MOOD_EVENTS as readonly string[]).includes(value);
}

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
const toward = (value: number, base: number, elapsed: number, tau: number): number => base + (value - base) * Math.exp(-elapsed / tau);

/** A fresh twin: everything at the baseline, no cause. */
export function baselineMood(twin: TwinId, now: Date): MoodRow {
  const base = BASELINES[twin];
  return { twin, valence: base.valence, arousal: base.arousal, bondUser: base.bondUser, bondTwin: base.bondTwin, updatedAt: now.toISOString() };
}

/** Spec §5 update rule, first half: x = base + (x − base)·exp(−Δt/τ). Time never runs backwards. */
export function decayMood(state: MoodRow, now: Date): MoodRow {
  const elapsed = Math.max(0, now.getTime() - Date.parse(state.updatedAt));
  if (!Number.isFinite(elapsed) || elapsed === 0) return { ...state, updatedAt: Number.isFinite(elapsed) ? state.updatedAt : now.toISOString() };
  const base = BASELINES[state.twin];
  return {
    ...state,
    valence: toward(state.valence, base.valence, elapsed, MOOD_TAU_MS),
    arousal: toward(state.arousal, base.arousal, elapsed, MOOD_TAU_MS),
    bondUser: toward(state.bondUser, base.bondUser, elapsed, BOND_TAU_MS),
    bondTwin: toward(state.bondTwin, base.bondTwin, elapsed, BOND_TAU_MS),
    updatedAt: now.toISOString(),
  };
}

export interface MoodStep {
  readonly state: MoodRow;
  /** The events that were applied (unknown, duplicate and extra ones dropped). */
  readonly applied: readonly MoodEvent[];
  readonly deltaValence: number;
  readonly deltaArousal: number;
}

/**
 * One step: decay to `now`, then add the events' summed delta clamped to
 * ±MAX_STEP, then clamp to the ranges. The first non-neutral event becomes the
 * cause; `neutral` alone only decays.
 */
export function applyMoodEvents(state: MoodRow, events: readonly MoodEvent[], now: Date, note?: string): MoodStep {
  const applied = [...new Set(events.filter(isMoodEvent))].slice(0, MAX_EVENTS_PER_STEP);
  const decayed = decayMood(state, now);
  let valence = 0;
  let arousal = 0;
  let bondUser = 0;
  let bondTwin = 0;
  for (const event of applied) {
    const effect = EVENT_EFFECTS[event];
    valence += effect.valence;
    arousal += effect.arousal;
    if (effect.bond === 'user+') bondUser = BOND_STEP;
    if (effect.bond === 'user-') bondUser = -BOND_STEP;
    if (effect.bond === 'twin+') bondTwin = BOND_STEP;
  }
  const deltaValence = clamp(valence, -MAX_STEP, MAX_STEP);
  const deltaArousal = clamp(arousal, -MAX_STEP, MAX_STEP);
  const cause = applied.find(event => event !== 'neutral');
  const cleanNote = note?.replace(/\s+/gu, ' ').trim().slice(0, MAX_NOTE_CHARS);
  const next: MoodRow = {
    ...decayed,
    valence: clamp(decayed.valence + deltaValence, -1, 1),
    arousal: clamp(decayed.arousal + deltaArousal, -1, 1),
    bondUser: clamp(decayed.bondUser + bondUser, 0, 1),
    bondTwin: clamp(decayed.bondTwin + bondTwin, 0, 1),
  };
  if (!cause) return { state: next, applied, deltaValence, deltaArousal };
  const { causeNote: _old, ...rest } = next;
  return {
    state: { ...rest, causeEvent: cause, ...(cleanNote ? { causeNote: cleanNote } : {}), causeAt: now.toISOString() },
    applied,
    deltaValence,
    deltaArousal,
  };
}

/**
 * Energy follows the routine clock (spec §5: no decay): high in the morning,
 * easing through the evening, low late at night. Local time.
 */
export function energyAt(now: Date): number {
  const hour = now.getHours();
  if (hour >= 7 && hour < 12) return 0.85;
  if (hour >= 12 && hour < 18) return 0.7;
  if (hour >= 18 && hour < 22) return 0.55;
  if (hour >= 22 || hour < 1) return 0.35;
  return 0.2;
}

/** Events the app can see without a model when a request arrives: a return after ≥ 3 days, and late night (once per night). */
export function arrivalEvents(state: MoodRow | undefined, now: Date): readonly MoodEvent[] {
  const events: MoodEvent[] = [];
  const lastSeen = state?.lastSeenAt ? Date.parse(state.lastSeenAt) : Number.NaN;
  if (Number.isFinite(lastSeen) && now.getTime() - lastSeen >= AWAY_MS) events.push('user_returned', 'user_away_3d');
  const hour = now.getHours();
  const lateCause = state?.causeEvent === 'late_night' && state.causeAt && now.getTime() - Date.parse(state.causeAt) < 6 * 60 * 60 * 1000;
  if (hour >= 0 && hour < 5 && !lateCause && events.length < MAX_EVENTS_PER_STEP) events.push('late_night');
  return events.slice(0, MAX_EVENTS_PER_STEP);
}

/** Short owner-facing names for the event log (Roman Hinglish / English; no numbers). */
export const EVENT_LABELS: Readonly<Record<MoodEvent, string>> = {
  user_thanked: 'You said thanks',
  user_shared_good_news: 'You shared good news',
  user_sad: 'You seemed low',
  user_rude: 'A sharp moment',
  task_succeeded: 'A task worked',
  task_failed: 'A task got stuck',
  user_away_3d: 'A few days apart',
  user_returned: 'You were back',
  twin_helped: 'The twin helped',
  late_night: 'Late night',
  joke_landed: 'A joke landed',
  learned_something: 'Learned something',
  owner_praised_twin: 'You praised them',
  neutral: 'Nothing special',
};

export interface MoodView {
  /** A few words, e.g. "khush, par thoda thaka hua". */
  readonly label: string;
  /** Why, e.g. "abhi ek kaam theek se ho gaya"; absent when nothing recent moved it. */
  readonly cause?: string;
  /** The same feeling in plain English for the app's interface, e.g. "happy, a little tired". */
  readonly ownerLabel: string;
  readonly causeEvent?: MoodEvent;
  readonly causeAt?: string;
}

type Gender = 'male' | 'female';
const GENDER: Readonly<Record<TwinId, Gender>> = { vyom: 'male', vyomara: 'female' };
const TWIN_NAMES: Readonly<Record<TwinId, string>> = { vyom: 'Vyom', vyomara: 'Vyomara' };

/** What moved the mood, in the twin's words. Never blames the owner, never asks them to stay or come back. */
function causePhrase(event: MoodEvent, twin: TwinId): string | undefined {
  const other = TWIN_NAMES[twin === 'vyom' ? 'vyomara' : 'vyom'];
  switch (event) {
    case 'user_thanked': return 'tumne shukriya kaha';
    case 'user_shared_good_news': return 'tumne achhi khabar sunayi';
    case 'user_sad': return 'tum thode low lage, toh dhyaan tum par hai';
    case 'user_rude': return 'pichhli baat thodi tez thi, koi baat nahi';
    case 'task_succeeded': return 'abhi ek kaam theek se ho gaya';
    case 'task_failed': return 'ek kaam atak gaya, use sulajhane ka mann hai';
    case 'user_away_3d': return 'kuch din baad baat ho rahi hai, jaanne ki curiosity hai ki kya naya hai';
    case 'user_returned': return 'tumse phir baat ho rahi hai, achha laga';
    case 'twin_helped': return `${other} ne madad ki`;
    case 'late_night': return 'raat kaafi ho gayi hai';
    case 'joke_landed': return 'ek mazaak chal gaya';
    case 'learned_something': return 'kuch naya seekha';
    case 'owner_praised_twin': return 'tumne tareef ki';
    case 'neutral': return undefined;
  }
}

function feelingWords(state: MoodRow, energy: number): string {
  const female = GENDER[state.twin] === 'female';
  const tired = female ? 'thodi thaki hui' : 'thoda thaka hua';
  const main = state.valence >= 0.6 ? 'bahut khush'
    : state.valence >= 0.35 ? 'khush'
      : state.valence >= 0.1 ? 'theek-thaak, halka sa khush'
        : state.valence > -0.1 ? 'shaant'
          : state.valence > -0.35 ? (female ? 'thodi low' : 'thoda low')
            : 'low';
  const extra = energy < 0.4 ? tired
    : state.arousal >= 0.4 ? 'josh mein'
      : state.arousal <= -0.2 ? (female ? 'thodi dheemi' : 'thoda dheema')
        : undefined;
  if (!extra) return main;
  return state.valence >= 0.1 ? `${main}, par ${extra}` : `${main}, aur ${extra}`;
}

/** The feeling in plain English for the interface (the model's context keeps the twin's own words). */
function ownerFeeling(state: MoodRow, energy: number): string {
  const main = state.valence >= 0.6 ? 'very happy'
    : state.valence >= 0.35 ? 'happy'
      : state.valence >= 0.1 ? 'doing fine'
        : state.valence > -0.1 ? 'calm'
          : state.valence > -0.35 ? 'a little low'
            : 'low';
  const extra = energy < 0.4 ? 'a little tired'
    : state.arousal >= 0.4 ? 'energetic'
      : state.arousal <= -0.2 ? 'a bit slow'
        : undefined;
  return extra ? `${main}, ${extra}` : main;
}

/** The owner's view and the source of the context line: words only, no numbers. */
export function viewMood(state: MoodRow, now: Date): MoodView {
  const decayed = decayMood(state, now);
  const energy = energyAt(now);
  const label = feelingWords(decayed, energy);
  const causeAt = decayed.causeAt ? Date.parse(decayed.causeAt) : Number.NaN;
  const fresh = Number.isFinite(causeAt) && now.getTime() - causeAt < CAUSE_FRESH_MS;
  const event = fresh && isMoodEvent(decayed.causeEvent) ? decayed.causeEvent : undefined;
  const cause = event ? causePhrase(event, state.twin) : undefined;
  return {
    label,
    ownerLabel: ownerFeeling(decayed, energy),
    ...(cause && event ? { cause, causeEvent: event, causeAt: decayed.causeAt! } : {}),
  };
}

/** The one mood sentence for the per-turn context (spec §5 rendering). */
export function renderMood(state: MoodRow, now: Date): string {
  const view = viewMood(state, now);
  const sentence = view.cause ? `${view.label} — ${view.cause}.` : `${view.label}.`;
  return `Your mood right now (colours your tone only; never use it to pressure, guilt or hold back the owner): ${sentence}`;
}
