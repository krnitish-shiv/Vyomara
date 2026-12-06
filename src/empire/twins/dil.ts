/**
 * Dil, the stored side of mood (spec §5): loads a twin's mood from
 * `twin-state.db`, applies events with the rules in `mood.ts`, and writes the
 * new numbers plus one log row per event (what moved it, when). This is the
 * one way to change a mood; callers such as the request path, the diary or
 * reflection use `TwinMood.add` (or `app/twin-state.ts#addMoodEvent`).
 */
import type { TwinId } from '../../storage/memory-items.ts';
import type { MoodEventRow, MoodRow, TwinStateStore } from '../../storage/twin-state.ts';
import {
  applyMoodEvents,
  arrivalEvents,
  baselineMood,
  decayMood,
  EVENT_EFFECTS,
  isMoodEvent,
  renderMood,
  viewMood,
  type MoodEvent,
  type MoodStep,
  type MoodView,
} from './mood.ts';

export interface MoodHistoryEntry {
  readonly event: MoodEvent;
  readonly at: string;
}

export interface MoodPanelView extends MoodView {
  readonly twin: TwinId;
  /** Recent events, newest first (names only; no numbers). */
  readonly recent: readonly MoodHistoryEntry[];
}

export class TwinMood {
  readonly #store: TwinStateStore;
  readonly #now: () => Date;

  constructor(store: TwinStateStore, now: () => Date = () => new Date()) {
    this.#store = store;
    this.#now = now;
  }

  /** The mood as of now (decayed, not written). */
  current(twin: TwinId): MoodRow {
    const now = this.#now();
    const stored = this.#store.mood(twin);
    return stored ? decayMood(stored, now) : baselineMood(twin, now);
  }

  /** Applies up to two events now; unknown names are dropped. */
  add(twin: TwinId, events: readonly MoodEvent[], note?: string): MoodStep {
    const now = this.#now();
    const stored = this.#store.mood(twin) ?? baselineMood(twin, now);
    const step = applyMoodEvents(stored, events, now, note);
    this.#store.saveMood(step.state);
    for (const event of step.applied) {
      const effect = EVENT_EFFECTS[event];
      const row: MoodEventRow = {
        twin,
        event,
        ...(note ? { note: note.slice(0, 200) } : {}),
        at: now.toISOString(),
        deltaValence: effect.valence,
        deltaArousal: effect.arousal,
      };
      this.#store.addMoodEvent(row);
    }
    return step;
  }

  /**
   * The owner sent this twin a request: apply what the app sees without a
   * model (back after ≥ 3 days, late night), remember when, and return the
   * mood line for this turn's context.
   */
  arrive(twin: TwinId): string {
    const stored = this.#store.mood(twin);
    const events = arrivalEvents(stored, this.#now());
    const state = events.length > 0 ? this.add(twin, events).state : this.current(twin);
    this.#store.saveMood({ ...state, lastSeenAt: this.#now().toISOString() });
    return renderMood(state, this.#now());
  }

  /** The mood line without writing anything (incognito, priming). */
  line(twin: TwinId): string {
    return renderMood(this.current(twin), this.#now());
  }

  /** What the owner sees: words, the cause, and recent events. */
  view(twin: TwinId): MoodPanelView {
    const recent = this.#store.moodEvents(twin, 10)
      .filter((row): row is MoodEventRow & { event: MoodEvent } => isMoodEvent(row.event))
      .map(row => ({ event: row.event, at: row.at }));
    return { twin, ...viewMood(this.current(twin), this.#now()), recent };
  }
}
