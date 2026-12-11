/**
 * Pure helpers for the twin stage (code-organisation §5.3): which twin is lit
 * and what each one is doing. The lit twin is the one called by name in what
 * is being typed, said or sent (door feedback, before any reply), else the
 * active twin.
 */
import type { PersonaId } from '../../../../core/persona.ts';
import { addressee } from '../../../../voice/shared/addressee.ts';

export type TwinActivity = 'idle' | 'listening' | 'thinking' | 'speaking';

export const ACTIVITY_LABEL: Readonly<Record<TwinActivity, string>> = {
  idle: 'Ready',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
};

/**
 * The twin to light: the one called in the sent request, else in the live
 * voice turn, else in the draft being typed, else the active twin.
 */
export function litTwin(active: PersonaId, texts: { readonly sent?: string; readonly heard?: string; readonly draft?: string }): PersonaId {
  for (const text of [texts.sent, texts.heard, texts.draft]) {
    const called = text ? addressee(text) : undefined;
    if (called) return called;
  }
  return active;
}

/** What the lit twin is doing; the other twin is always idle (it never speaks unprompted, spec §8). */
export function activityOf(state: { readonly speaking: boolean; readonly thinking: boolean; readonly listening: boolean }): TwinActivity {
  if (state.speaking) return 'speaking';
  if (state.thinking) return 'thinking';
  if (state.listening) return 'listening';
  return 'idle';
}

/** Bust size for the room above the welcome intro: as large as fits (the name sits over the faded base, with a gap above the kicker), none when cramped. */
export function heroBustSize(room: number): number {
  const size = Math.min(230, Math.floor(room - 30));
  return size >= 80 ? size : 0;
}
