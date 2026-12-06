/**
 * The active twin per conversation (spec §8): the twin called by name answers
 * that request and becomes the active one; with no name, the active twin
 * answers. The other twin never speaks unprompted. The 200 ms "lit" feedback
 * is the renderer's job (features/twin-stage, not built yet); today the
 * desktop switches the shown twin quietly when `answeredBy` comes back.
 */
import type { TwinId } from '../../storage/memory-items.ts';
import { addressee } from './addressee.ts';

export interface DoorDecision {
  /** Who answers this request. */
  readonly twin: TwinId;
  /** The message called a twin by name. */
  readonly addressed: boolean;
  /** That twin is not the one that was active. */
  readonly switched: boolean;
}

/** Pure: the twin addressed in `prompt` answers, else `active`. */
export function decideTwin(prompt: string, active: TwinId): DoorDecision {
  const called = addressee(prompt);
  const twin = called ?? active;
  return { twin, addressed: called !== undefined, switched: twin !== active };
}

/** How many conversations keep an active twin in memory (oldest dropped first). */
const MAX_SESSIONS = 200;

/** The last answering twin of each conversation, in memory, bounded. */
export class ActiveTwins {
  readonly #bySession = new Map<string, TwinId>();

  /** The active twin of a conversation, or `fallback` for a new one. */
  get(sessionId: string | undefined, fallback: TwinId): TwinId {
    return (sessionId === undefined ? undefined : this.#bySession.get(sessionId)) ?? fallback;
  }

  /** Decide who answers `prompt` in this conversation and remember them as active. */
  answer(sessionId: string, prompt: string, fallback: TwinId): DoorDecision {
    const decision = decideTwin(prompt, this.get(sessionId, fallback));
    this.set(sessionId, decision.twin);
    return decision;
  }

  set(sessionId: string, twin: TwinId): void {
    this.#bySession.delete(sessionId);
    this.#bySession.set(sessionId, twin);
    if (this.#bySession.size > MAX_SESSIONS) {
      const oldest = this.#bySession.keys().next().value;
      if (oldest !== undefined) this.#bySession.delete(oldest);
    }
  }
}
