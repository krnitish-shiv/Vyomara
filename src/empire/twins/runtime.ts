/**
 * One twin's turn (spec §3.3): what goes into the per-turn context, in order:
 * identity card, the identity reminder (every 20th turn), the evolving self,
 * the mood line, today's plan chunk (the twin's own routine), a wellbeing hint, and the owner-taught skills (names only). Memories are added by the agent from the
 * twin's memory view. The system prompt never carries any of this, so it stays
 * byte-identical (the prefix cache). Pure; `app/request.ts` gathers the parts.
 */

export interface TwinTurnParts {
  readonly identity: string;
  readonly identityReminder?: string;
  readonly self?: string;
  readonly mood?: string;
  readonly plan?: string;
  readonly wellbeing?: string;
  /** Owner-taught skills this twin may use (ADR-0040), rendered by desks/taught-skills. */
  readonly skills?: string;
}

/** The agent options for this twin's turn (only the parts that are present). */
export function twinTurnOptions(parts: TwinTurnParts): {
  readonly identity: string;
  readonly identityReminder?: string;
  readonly twinSelf?: string;
  readonly mood?: string;
  readonly plan?: string;
  readonly wellbeing?: string;
  readonly skills?: string;
} {
  return {
    identity: parts.identity,
    ...(parts.identityReminder ? { identityReminder: parts.identityReminder } : {}),
    ...(parts.self ? { twinSelf: parts.self } : {}),
    ...(parts.mood ? { mood: parts.mood } : {}),
    ...(parts.plan ? { plan: parts.plan } : {}),
    ...(parts.wellbeing ? { wellbeing: parts.wellbeing } : {}),
    ...(parts.skills ? { skills: parts.skills } : {}),
  };
}
