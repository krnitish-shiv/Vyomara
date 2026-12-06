/**
 * Daily life (spec §4.5): each twin has a weekly routine template with 5–8
 * chunks a day (data/twins/routines/<id>.json: a `default` day plus optional
 * per-day overrides `mon`…`sun`). Small invented events from that life are
 * memory items of `kind=fiction` (source `fiction`, subject = the twin), at
 * most 2 a day per twin, and never about the owner's world: a line that
 * mentions the owner is refused, and the twin sees them labelled as imagined.
 *
 * The invention is deterministic by default (a `moment` from the template,
 * picked by the date); a model step can be injected (`FictionWriter`), off by
 * default. Whatever it returns is data and passes the same checks.
 */
import vyomRoutine from '../../../data/twins/routines/vyom.json' with { type: 'json' };
import vyomaraRoutine from '../../../data/twins/routines/vyomara.json' with { type: 'json' };
import type { MemoryItem, MemoryItemStore, TwinId } from '../../storage/memory-items.ts';
import { looksSecret } from '../../storage/memory-store.ts';
import { leakingItems } from '../memory/leak-check.ts';
import { localDay, parseTime, startOfLocalDay } from '../scheduler/schedule.ts';

/** Spec §4.5: invented events per twin per day, at most. */
export const MAX_FICTION_PER_DAY = 2;
export const MIN_CHUNKS = 5;
export const MAX_CHUNKS = 8;
const MAX_ACTIVITY_CHARS = 120;
const MAX_FICTION_CHARS = 200;
const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export interface RoutineChunk {
  readonly from: string;
  readonly activity: string;
  /** Small things that could happen in this chunk (fiction material). */
  readonly moments?: readonly string[];
}

export interface Routine {
  readonly id: TwinId;
  readonly default: readonly RoutineChunk[];
  readonly mon?: readonly RoutineChunk[];
  readonly tue?: readonly RoutineChunk[];
  readonly wed?: readonly RoutineChunk[];
  readonly thu?: readonly RoutineChunk[];
  readonly fri?: readonly RoutineChunk[];
  readonly sat?: readonly RoutineChunk[];
  readonly sun?: readonly RoutineChunk[];
}

const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim() !== '' && value.length <= max;

/** 5–8 chunks with ascending HH:MM times, short activities and at most 5 short moments each. */
export function isRoutineDay(value: unknown): value is readonly RoutineChunk[] {
  if (!Array.isArray(value) || value.length < MIN_CHUNKS || value.length > MAX_CHUNKS) return false;
  let previous = -1;
  for (const chunk of value as unknown[]) {
    if (typeof chunk !== 'object' || chunk === null) return false;
    const { from, activity, moments } = chunk as Record<string, unknown>;
    if (typeof from !== 'string' || !isText(activity, MAX_ACTIVITY_CHARS)) return false;
    let minutes: number;
    try {
      const [hours, mins] = parseTime(from);
      minutes = hours * 60 + mins;
    } catch {
      return false;
    }
    if (minutes <= previous) return false;
    previous = minutes;
    if (moments !== undefined && (!Array.isArray(moments) || moments.length > 5 || !moments.every(m => isText(m, MAX_FICTION_CHARS)))) return false;
  }
  return true;
}

export function isRoutine(value: unknown, id: TwinId): value is Routine {
  if (typeof value !== 'object' || value === null) return false;
  const routine = value as Record<string, unknown>;
  return routine.id === id && isRoutineDay(routine.default)
    && DAY_KEYS.every(key => routine[key] === undefined || isRoutineDay(routine[key]));
}

const ROUTINES: Readonly<Record<TwinId, unknown>> = { vyom: vyomRoutine, vyomara: vyomaraRoutine };

/** The shipped routine; throws if the data file is malformed (a test checks both). */
export function routineFor(id: TwinId): Routine {
  const value = ROUTINES[id];
  if (!isRoutine(value, id)) throw new Error(`The routine for ${id} is invalid.`);
  return value;
}

/** The chunks of the day `at` falls on (the per-day override, else the default). */
export function chunksFor(routine: Routine, at: Date): readonly RoutineChunk[] {
  return routine[DAY_KEYS[at.getDay()]!] ?? routine.default;
}

/** The chunk the twin is in at `at`: the last one started; before the first, the previous day's last. */
export function currentChunk(routine: Routine, at: Date): RoutineChunk {
  const minutes = at.getHours() * 60 + at.getMinutes();
  const today = chunksFor(routine, at);
  const started = today.filter(chunk => {
    const [hours, mins] = parseTime(chunk.from);
    return hours * 60 + mins <= minutes;
  });
  if (started.length > 0) return started.at(-1)!;
  const yesterday = new Date(at.getFullYear(), at.getMonth(), at.getDate() - 1, 12);
  return chunksFor(routine, yesterday).at(-1)!;
}

/** One line for the per-turn context ("today's plan chunk", spec §3.3), labelled as the twin's own life. */
export function renderPlanChunk(routine: Routine, at: Date): string {
  const chunk = currentChunk(routine, at);
  return `Your own day (imagined routine, not about the owner): since ${chunk.from}, ${chunk.activity}.`;
}

/** Words that point at the owner: fiction must never be about the owner's world. */
const OWNER_WORDS = /\b(?:owner|user|samrat|aap|aapne|aapka|aapki|aapke|aapko|tum|tumne|tumhara|tumhari|tumhe|you|your)\b/iu;

/** Why an invented line cannot be stored, or undefined when it can. */
export function fictionProblem(text: string, forbidden: readonly MemoryItem[]): string | undefined {
  const clean = text.replace(/\s+/gu, ' ').trim();
  if (clean === '' || clean.length > MAX_FICTION_CHARS) return 'length';
  if (/\p{Script=Devanagari}/u.test(clean)) return 'devanagari';
  if (looksSecret(clean)) return 'secret';
  if (OWNER_WORDS.test(clean)) return 'about-owner';
  if (leakingItems(clean, forbidden).length > 0) return 'leak';
  return undefined;
}

/** How many more invented events `twin` may have today (spec §4.5 cap). */
export function fictionLeft(store: MemoryItemStore, twin: TwinId, now: Date): number {
  return Math.max(0, MAX_FICTION_PER_DAY - store.countOwnedSince(twin, 'fiction', startOfLocalDay(now).toISOString()));
}

/**
 * Stores one invented event in the twin's life, or returns why not: the daily
 * cap, or `fictionProblem`. Shared with the other twin (it is their twin's
 * day), never with anyone as a fact.
 */
export function addFiction(store: MemoryItemStore, twin: TwinId, text: string, now: Date): MemoryItem | string {
  if (fictionLeft(store, twin, now) === 0) return 'cap';
  const problem = fictionProblem(text, store.forbiddenFor(twin));
  if (problem) return problem;
  return store.add({
    kind: 'fiction',
    owner: twin,
    subject: twin,
    visibility: 'twin_shared',
    heardBy: [twin],
    source: 'fiction',
    text: text.replace(/\s+/gu, ' ').trim(),
    importance: 2,
  });
}

/** A small stable hash, so the same twin and day pick the same moments. */
function hash(text: string): number {
  let value = 2_166_136_261;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 16_777_619) >>> 0;
  }
  return value;
}

/** Up to `count` moments from the day's template, picked by twin and date (deterministic). */
export function pickMoments(routine: Routine, at: Date, count: number): readonly string[] {
  const pool = chunksFor(routine, at).flatMap(chunk => chunk.moments ?? []);
  if (pool.length === 0 || count <= 0) return [];
  const picked: string[] = [];
  const seed = hash(`${routine.id}:${localDay(at)}`);
  for (let step = 0; picked.length < Math.min(count, pool.length) && step < pool.length * 2; step += 1) {
    const moment = pool[(seed + step * 7) % pool.length]!;
    if (!picked.includes(moment)) picked.push(moment);
  }
  return picked;
}

/** The model step: up to `count` short invented events for the day. Injected; off by default. */
export type FictionWriter = (
  input: { readonly twin: TwinId; readonly day: string; readonly chunks: readonly RoutineChunk[]; readonly count: number },
  signal: AbortSignal,
) => Promise<readonly string[]>;

/** Fills today's fiction up to the cap: model lines first when a writer is given, then template moments. */
export async function dailyFiction(options: {
  readonly store: MemoryItemStore;
  readonly twin: TwinId;
  readonly now: Date;
  readonly writer?: FictionWriter;
  readonly signal: AbortSignal;
}): Promise<readonly MemoryItem[]> {
  const { store, twin, now } = options;
  const left = fictionLeft(store, twin, now);
  if (left === 0) return [];
  const routine = routineFor(twin);
  const proposed: string[] = [];
  if (options.writer) {
    const lines = await options.writer({ twin, day: localDay(now), chunks: chunksFor(routine, now), count: left }, options.signal);
    options.signal.throwIfAborted();
    proposed.push(...lines.slice(0, left));
  }
  proposed.push(...pickMoments(routine, now, left));
  const added: MemoryItem[] = [];
  for (const line of proposed) {
    if (added.length >= left) break;
    const result = addFiction(store, twin, line, now);
    if (typeof result !== 'string') added.push(result);
  }
  return added;
}
