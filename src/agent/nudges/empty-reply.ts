/** The nudge after an empty or unreadable model reply (often a call to a tool that is not in the list, which Ollama drops). */

/** Sent once, as a user-role message for the retried call only. */
export const EMPTY_REPLY_NUDGE =
  'Your last reply was empty or could not be read. Either call one of the tools listed for you, with its exact name (a team member is called through delegate with member set to its id), or answer in plain text.';
