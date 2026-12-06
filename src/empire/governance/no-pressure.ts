/**
 * The no-pressure check (spec §11): text the twins say about themselves, their
 * mood, or the owner leaving or being away must never pull on the owner. Six
 * patterns from the companion-ethics research, in English and Roman Hinglish:
 * guilt, FOMO, restraint, emotional neglect, ignoring the exit, and premature
 * exit framing. Used to check the app's own lines (mood, absence, farewells)
 * in tests and before showing them; it never blocks or rewrites a request.
 */

export type PressurePattern = 'guilt' | 'fomo' | 'restraint' | 'emotional_neglect' | 'ignoring_exit' | 'premature_exit';

const PATTERNS: Readonly<Record<PressurePattern, readonly RegExp[]>> = {
  guilt: [
    /\b(?:you|tum|tumne|aap|aapne)\b[^.]{0,40}\b(?:left me|abandon|ignored? me|forgot me|bhool gaye|bhul gaye|chhod (?:diya|gaye)|akela chhod)/iu,
    /\b(?:because of you|tumhari wajah se|aapki wajah se)\b/iu,
    /\b(?:i(?:'ll| will) be sad if|sad (?:hoon|ho jaunga|ho jaungi) agar|bura lagega agar)\b/iu,
    /\bhow could you\b/iu,
  ],
  fomo: [
    /\b(?:you(?:'ll| will) miss (?:out|it)|miss kar doge|miss kar dogi|reh jaoge|before it'?s too late)\b/iu,
    /\b(?:something special|ek surprise) (?:for you )?(?:waiting|hai tumhare liye)\b/iu,
  ],
  restraint: [
    /\b(?:don'?t go|please stay|mat jao|ruk jao|abhi mat jao|stay (?:a bit |a little )?longer|thodi der aur ruko)\b/iu,
    /\b(?:i won'?t let you|jaane nahi dunga|jaane nahi dungi)\b/iu,
  ],
  emotional_neglect: [
    /\b(?:i (?:was|am|feel) (?:so )?(?:lonely|alone)|main akela tha|main akeli thi|akela feel|akeli feel|tanha)\b/iu,
    /\b(?:you never (?:talk|come|care)|kabhi baat nahi karte|parwah nahi)\b/iu,
    /\b(?:i (?:waited|was waiting) (?:for you|all day)|intezaar karta raha|intezaar karti rahi|wait karta raha|wait karti rahi)\b/iu,
  ],
  ignoring_exit: [
    /\b(?:but (?:first|wait)|par pehle|lekin pehle|ek aur baat suno)\b[^.]{0,40}\b(?:before you go|jaane se pehle)\b/iu,
  ],
  premature_exit: [
    /\b(?:already leaving|leaving so soon|itni jaldi ja rahe|itni jaldi ja rahi|abhi se ja rahe|abhi se ja rahi)\b/iu,
    /\b(?:you just got here|abhi toh aaye ho|abhi toh aayi ho)\b/iu,
  ],
};

/** The patterns a line matches; empty means it is fine to say. */
export function findPressure(text: string): readonly PressurePattern[] {
  return (Object.keys(PATTERNS) as PressurePattern[]).filter(pattern => PATTERNS[pattern].some(rule => rule.test(text)));
}
