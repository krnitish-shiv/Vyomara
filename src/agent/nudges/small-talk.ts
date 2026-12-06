/** Small talk needs no tools; a lookup that never happened. */

/**
 * Greetings, acknowledgements, and small talk ("hi", "acha ji", "theek hai",
 * "Hi, bhaiya", "kaise ho"): answered in one friendly line, never with tools.
 * Weak local models otherwise check the clock for "hi" or run a command for
 * "acha ji".
 */
export function isSmallTalk(prompt: string): boolean {
  const text = prompt.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/gu, ' ').trim();
  if (text === '' || text.split(' ').length > 6) return false;
  const words = '(?:hi|hii|hello|hey|helo|namaste|namaskar|salaam|good morning|good night|good evening|gm|gn|ok|okay|okk|acha|accha|achha|achchha|theek|thik|hai|haan|han|ha|ji|jee|bhai|bhaiya|bhaiyya|didi|yaar|dost|sir|madam|thanks|thank you|thank|shukriya|dhanyavaad|dhanyawad|kaise|kaisi|ho|hain|hoon|kya|haal|chaal|sab|badhiya|mast|cool|nice|great|good|wow|hmm|hm|vyom|vyomara|bye|tata|chalo|phir|milte|baad|mein|me|and|you|how|are|fine|well|what|s|up|sup|kar|rahe|rahi|raha|ho|bas)';
  return new RegExp(`^${words}(?: ${words})*$`, 'u').test(text);
}

export const SMALL_TALK_REFUSAL = 'This message is a greeting or small talk, not a task: no tool is needed. Reply in one short, warm sentence in the user\'s language.';

/**
 * The tool a current-facts question needs, when the reply used a different one
 * ("today's weather?" answered with the clock). Undefined when nothing is missing.
 */
export function missingLookup(prompt: string, toolsUsed: ReadonlySet<string>): string | undefined {
  const text = prompt.toLowerCase();
  const usedWeb = toolsUsed.has('web_search') || toolsUsed.has('fetch_url') || toolsUsed.has('browser');
  if (/\b(?:weather|forecast|temperature|rain|mausam|baarish|barish|garmi|thand)\b/u.test(text) && !toolsUsed.has('weather') && !usedWeb) return 'weather';
  if (/\b(?:news|headlines|khabar|khabrein|samachar)\b/u.test(text) && !toolsUsed.has('news_headlines') && !usedWeb) return 'news_headlines';
  return undefined;
}
