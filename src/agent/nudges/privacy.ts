/** Check before speak (spec §4.2): the nudge that asks for a fresh answer after a refused draft. */

/** Sent once, as a user-role message for the next call only, after vetText refused a draft. */
export const LEAK_REGENERATE_NUDGE =
  'Your draft revealed something you must not share with this person. Answer again without it.';

/** Said when the regenerated draft is refused too and the caller gave no vetFallback. */
export const DEFAULT_VET_FALLBACK = 'I cannot share that right now.';
