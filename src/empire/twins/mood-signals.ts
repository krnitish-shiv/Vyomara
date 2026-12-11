/**
 * What the owner's own words say about the moment (spec §5 event table):
 * thanks, praise, rudeness, sadness, good news, a laugh. Code, not the model,
 * in English and Roman Hinglish (Devanagari romanized first), first person or
 * aimed at the twin only. At most two events a turn (the mood step caps the
 * change anyway); the owner's distress never makes the twin sulk, it only
 * makes it gentler (the no-pressure rule holds).
 */
import { romanize } from '../../core/hinglish/roman.ts';
import type { MoodEvent } from './mood.ts';

const SIGNALS: readonly (readonly [MoodEvent, RegExp])[] = [
  ['user_rude', /\b(?:stupid|idiot|useless|dumb|shut up|bakwas|bekaar|bekar|pagal|bewakoof|chup kar|dimag kharab)\b/iu],
  ['user_sad', /\b(?:i(?:'m| am) (?:so |really |very )?(?:sad|down|low|lonely|upset|depressed)|feeling (?:sad|low|down|lonely)|(?:main|mai|mujhe) (?:bahut )?(?:udaas|udas|dukhi)|bura lag raha|mood (?:off|kharab))\b/iu],
  ['user_shared_good_news', /\b(?:i got (?:the |a )?(?:job|offer|promotion|admission)|got promoted|i passed|selected ho gaya|selection ho gaya|job lag gayi|naukri lag gayi|pass ho gaya|promotion mil gaya|offer mil gaya|good news)\b/iu],
  ['owner_praised_twin', /\b(?:great job|well done|awesome work|you(?:'re| are) (?:the best|amazing|awesome|brilliant)|bahut (?:badhiya|achha|accha) (?:kiya|kaam)|kamaal (?:kar diya|hai)|shabaash|zabardast)\b/iu],
  ['user_thanked', /\b(?:thanks|thank you|thank u|thx|shukriya|dhanyavaad|dhanyavaada|dhanyawad|thanku)\b/iu],
  ['joke_landed', /(?:\b(?:(?:ha){2,}|(?:he){2,}|lol|lmao|rofl)\b|😂|🤣)/iu],
];

export function moodSignals(utterance: string): readonly MoodEvent[] {
  const text = `${utterance.toLocaleLowerCase()} ${romanize(utterance).toLocaleLowerCase()}`;
  return SIGNALS.filter(([, pattern]) => pattern.test(text)).map(([event]) => event).slice(0, 2);
}
