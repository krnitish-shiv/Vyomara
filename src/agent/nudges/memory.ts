/** When the owner asks to remember something and the reply claims it without calling remember. */

/** "yaad rakhna", "yaad rakho", "remember this", "note kar lo", "dhyan rakhna ki". */
export function asksToRemember(prompt: string): boolean {
  return /\b(yaad|yad)\s+(rakh|rakhna|rakhn[ae]|rakho|rakhiye|rakhiyo|kar\s+lo|kar\s+lena)\b|\bremember\s+(this|that|it|my|me|to)\b|\bplease\s+remember\b|\bnote\s+(kar\s+lo|kar\s+lena|this|that)\b|\bdhyan\s+rakhna\b/iu.test(prompt);
}

export const REMEMBER_NUDGE =
  'The user asked you to remember something, but you did not call remember, so nothing was saved. Call remember now with the fact (one short English sentence in the third person), then reply in one line.';
