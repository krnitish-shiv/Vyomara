/**
 * Each twin's living state for requests and the owner's panels: the mood line
 * and evolving self for a turn's context, mood events after a reply, and the
 * one entry point other jobs (diary, reflection, scheduler) use to add a mood
 * event. A state file that cannot be opened never blocks a request.
 */
import type { TwinId } from '../storage/memory-items.ts';
import { moodSignals } from '../empire/twins/mood-signals.ts';
import { TwinStateStore } from '../storage/twin-state.ts';
import {
  EvolvingSelf,
  isMoodEvent,
  renderSelf,
  selfProposalsEnabled,
  TwinMood,
  type MoodEvent,
  type MoodStep,
  renderPlanChunk,
  routineFor,
} from '../empire/twins/index.ts';

export interface TurnTwinState {
  /** The rendered evolving self for the per-turn context. */
  readonly self: string;
  /** The one mood sentence for the per-turn context. */
  readonly mood: string;
  /** Today's plan chunk: where the twin is in its own routine now (spec §3.3). */
  readonly plan: string;
}

/** Opens the store, runs `use`, closes it. */
export function withTwinState<T>(dataDirectory: string, use: (parts: {
  readonly store: TwinStateStore;
  readonly mood: TwinMood;
  readonly self: EvolvingSelf;
}) => T, now?: () => Date): T {
  const store = new TwinStateStore(dataDirectory);
  try {
    return use({
      store,
      mood: new TwinMood(store, now),
      self: new EvolvingSelf(store, { proposals: selfProposalsEnabled(process.env), ...(now ? { now } : {}) }),
    });
  } finally {
    store.close();
  }
}

/**
 * The self and mood for this turn. A normal request counts as the owner
 * arriving (late night, back after days) and is remembered; an incognito one
 * reads only. Undefined when the state cannot be read.
 */
export function turnTwinState(dataDirectory: string, twin: TwinId, options: { readonly incognito?: boolean } = {}): TurnTwinState | undefined {
  try {
    return withTwinState(dataDirectory, ({ mood, self }) => ({
      self: renderSelf(self.text(twin)),
      mood: options.incognito ? mood.line(twin) : mood.arrive(twin),
      plan: renderPlanChunk(routineFor(twin), new Date()),
    }));
  } catch {
    return undefined;
  }
}

/**
 * Adds up to two mood events to a twin (spec §5 event table). The clean entry
 * point for anything outside the request path (diary, reflection, twin_ask).
 * Unknown event names are ignored; returns undefined when nothing could be written.
 */
export function addMoodEvent(dataDirectory: string, twin: TwinId, events: MoodEvent | readonly MoodEvent[], note?: string): MoodStep | undefined {
  const list = (typeof events === 'string' ? [events] : events).filter(isMoodEvent);
  if (list.length === 0) return undefined;
  try {
    return withTwinState(dataDirectory, ({ mood }) => mood.add(twin, list, note));
  } catch {
    return undefined;
  }
}

/** What the finished request says about the twin's mood: a failure, or work done with tools. Cancels say nothing. */
export function requestMoodEvents(outcome: { readonly failed: boolean; readonly canceled: boolean; readonly toolsSucceeded: number; readonly utterance?: string }): readonly MoodEvent[] {
  if (outcome.canceled) return [];
  // The owner's own words first (thanks, praise, sadness, …), then what the task did; at most two.
  const said = outcome.utterance ? moodSignals(outcome.utterance) : [];
  const done: MoodEvent[] = outcome.failed ? ['task_failed'] : outcome.toolsSucceeded > 0 ? ['task_succeeded'] : [];
  return [...said, ...done].slice(0, 2);
}
