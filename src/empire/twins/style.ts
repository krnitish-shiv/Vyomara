/**
 * The identity reminder (spec §3.3 point 4, anti-drift): in a long
 * conversation the identity card sits far back in the context, and small
 * models drift towards a generic voice or the other twin's grammar. Every
 * REMINDER_EVERY user turns, two lines from the card are added near the end of
 * that turn's context. They come from the card alone, so they are the same
 * bytes every time for the same twin; the system prompt is never touched.
 */
import type { IdentityCard } from './identity.ts';

/** A reminder goes into user turns 20, 40, 60, … of a conversation. */
export const REMINDER_EVERY = 20;

/** Whether user turn `turn` (1-based, this request included) gets the reminder. */
export function needsIdentityReminder(turn: number): boolean {
  return Number.isInteger(turn) && turn >= REMINDER_EVERY && turn % REMINDER_EVERY === 0;
}

/** The two reminder lines for a card: who you are, and how you talk. Byte-stable per card. */
export function renderIdentityReminder(card: IdentityCard): string {
  const self = card.gender === 'male' ? '"main kar raha hoon", "main samajh gaya"' : '"main kar rahi hoon", "main samajh gayi"';
  return [
    `Reminder: you are ${card.name} (${card.gender}, feels ${card.ageFeel}), not the other twin; in Hinglish you say ${self}.`,
    `Your style markers: ${card.speechStyle.markers.join(', ')}; ${card.speechStyle.sentenceLength} sentences. Never: ${card.speechStyle.never.join('; ')}.`,
  ].join('\n');
}

/** The reminder for this turn, or undefined when this turn needs none. */
export function identityReminderFor(card: IdentityCard, turn: number): string | undefined {
  return needsIdentityReminder(turn) ? renderIdentityReminder(card) : undefined;
}
