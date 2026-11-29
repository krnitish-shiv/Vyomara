/** When a request needs the web or the browser, and the nudges when the model will not look. */

export const LOOK_IT_UP_NUDGE =
  'This question needs current information, and your own knowledge is out of date. Do not answer from memory: look it up now with the right tool (software_version for the latest version of a library or tool, weather, currency_convert, current_time, news_headlines, or web_search then fetch_url), then answer from what it returns, in the language of the user\'s message.';

export const DO_NOT_ASK_NUDGE =
  'Do not ask the user whether to fetch, read, or search: they already asked for the answer. Do it now (fetch_url the most relevant result, or search again with better words), then answer with the facts and the source link.';

/** Questions whose answer changes over time: never answer them from the model's memory. */
export function asksForCurrentInfo(prompt: string): boolean {
  // The time and date: "kitne baje hain", "time kya hua", "aaj kya date hai".
  if (/\b(?:kitne baje|kitna baja|kya time|time kya|kya samay|samay kya|what time|what's the time|whats the time|which day|what day|aaj kya date|aaj ki date|aaj kaun sa din|aaj kya din|tarikh|tareekh)\b/iu.test(prompt)) return true;
  return /\b(?:latest|newest|recent(?:ly)?|today|tonight|right now|this (?:week|month|year)|current (?:version|price|rate|news|time|weather|score)|price|prices|(?:exchange|interest|gold|silver|petrol|diesel|dollar|share|stock) rates?|version|(?:live|match|cricket) score|weather|forecast|news|aaj|abhi ka|kal ka|mausam|daam|bhav|keemat)\b/iu.test(prompt);
}

/** "Would you like me to fetch/read/check…?" after the user already asked for the answer. */
export function offersToLookItUp(text: string): boolean {
  const tail = text.trim().split(/\n+/u).slice(-3).join(' ');
  if (/chrome|browser/iu.test(tail)) return false; // Offering the visible browser is intended; it needs the user's go-ahead.
  return /\b(?:would you like me to|do you want me to|shall i|should i|i can (?:also )?(?:attempt to |try to )?|if you(?:'d| would)? like,? i can|let me know if you(?:'d| would)? like me to)\s*(?:fetch|read|check|look|search|get|find|open the (?:article|page|link))/iu.test(tail)
    || /\b(?:kya main|main aapke liye)\b.{0,40}\b(?:fetch|padh|check|search|dhoondh)/iu.test(tail);
}

export const USE_THE_WEB_NUDGE =
  'You do have web access without the browser: call web_search (or news_headlines for news, fetch_url for a known page) now, then answer the user\'s question from what you find. Do not repeat earlier errors. Reply in the language of the user\'s message.';

/**
 * True when a reply says it cannot reach the internet or current data
 * ("I'm not able to access real-time data", "internet access nahi hai").
 */
export function claimsNoWebAccess(text: string): boolean {
  return /\b(?:not able to|unable to|can(?:'|’)?t|cannot|don(?:'|’)?t have|do not have|no)\s+(?:directly\s+)?(?:access|browse|search|check|look up|retrieve|get|see|view|read)[^.?!]{0,60}\b(?:real[- ]time|internet|web|online|youtube|current|latest|live|browser|tabs?|chrome|screen)\b/iu.test(text) ||
    /\breal[- ]time (?:data|information)\b[^.?!]{0,40}\b(?:not|unable|can(?:'|’)?t|cannot)\b/iu.test(text) ||
    /\b(?:internet|real[- ]time|live data)\b[^.?!]{0,40}\b(?:access nahi|nahi hai|nahi kar sakta|nahi kar sakti|nahi dekh sakta|nahi dekh sakti)\b/iu.test(text) ||
    // Repeating an earlier browser error instead of searching another way.
    /Allow JavaScript from Apple Events|JavaScript (?:ko )?enable|enable JavaScript/iu.test(text);
}

/** Tools that open or drive the user's browser; refused unless the user asks for that (they stay listed so the cached prompt matches). */
export const BROWSER_TOOLS = new Set(['browser', 'open_url']);

/**
 * Whether the user asked to use, open, show, search, or act in the browser
 * ("Chrome mein dekho", "YouTube kholo", "google karo", "jo khula hai padho",
 * "scroll karo"). A plain question ("trending song kya hai?") is answered in
 * the background instead, without touching the user's browser.
 */
export function asksForBrowser(prompt: string): boolean {
  const text = prompt.toLowerCase();
  return /\b(?:chrome|browser|safari|tab|tabs|website|site)\b/u.test(text) ||
    /\b(?:open|show me|show|visit|go to|navigate|play|scroll|click|browse)\b/u.test(text) ||
    // "google karo", "search for X", "google pe dekho": a search the user wants done in the browser.
    /\b(?:google|search)\s+(?:karo|kar do|kardo|kar|kijiye|for|it|this|up|pe|par|mein|me)\b/u.test(text) ||
    /\b(?:kholo|khol do|kholiye|kholna|dikhao|dikha do|dikhaiye|chalao|chala do|bajao|baja do|scroll|click|khula|khuli|khule|dhoondo|dhundo|dhundho|dhoondho|khojo)\b/u.test(text) ||
    /(?:खोलो|खोल दो|दिखाओ|चलाओ|बजाओ|खुला|खुली)/u.test(text);
}
