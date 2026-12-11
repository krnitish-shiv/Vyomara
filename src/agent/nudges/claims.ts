/** Code-change requests and the nudge when a reply claims an action that no tool did. */

/** Whether the request asks for code to be changed (English or Hinglish). */
export function asksForCodeChange(prompt: string): boolean {
  return /\b(?:fix|bug|implement|change|update|add|refactor|rename|remove|replace|edit|modify|write|create|make)\b|\b(?:karo|kar do|kardo|banao|bana do|likho|likh do|sudhaaro|sudharo|hatao|badlo|badal do|thik karo|theek karo)\b/iu.test(prompt);
}

export const CLAIMED_ACTION_NUDGE =
  'You told the user the action is done, but no tool ran in this request, so nothing happened. Do it now with the right tool (open_application to open an app, open_url for a link, control_application for an open window, run_command for a command), then confirm in one short line. If you cannot do it, say so honestly.';

/**
 * A reply that says an action happened ("Chrome khol diya", "kholega",
 * "I've opened it", "ho gaya") although no tool ran.
 */
export function claimsActionDone(text: string): boolean {
  return /\b(?:khol(?: diya| di| diye|ega|egi|ta hoon|ti hoon| raha hoon| rahi hoon)|khole? rah[ai] h(?:oon|u|un)|khol(?:ne)? (?:ja )?rah[ai] h(?:oon|u|un)|open(?:ed)? kar (?:diya|di|raha|rahi)|open ho gaya|chala (?:diya|di)|chalu kar (?:diya|di)|band kar (?:diya|di)|bhej (?:diya|di)|play kar (?:diya|di|raha|rahi)|laga (?:diya|di))\b/iu.test(text) ||
    /\b(?:i(?:'ve| have)? (?:opened|launched|started|closed|played|sent)|(?:is|has been) (?:now )?(?:opened|open|launched|playing)|opening (?:it|chrome|the app) now)\b/iu.test(text) ||
    /(?:खोल दिया|खोल दी|खोलेगा|खोलेगी|चला दिया|बंद कर दिया|भेज दिया)/u.test(text);
}
