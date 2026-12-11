/** Loop constants about tool calls and changes, and the nudges to continue or apply a change. */

export const INVALID_CALL_CODES = new Set(['invalid-input', 'input-too-large', 'unknown-tool', 'policy-denied']);

export const MUTATING_TOOLS = new Set([
  'edit_file', 'multi_edit', 'notebook_edit', 'git_commit', 'git_branch', 'git_sync', 'github', 'check_problems', 'write_file', 'create_directory', 'delete_path', 'run_command', 'open_application', 'open_url',
  'fetch_url', 'web_search', 'control_application', 'news_headlines',
  // Scrolling or reading again is a real step, not a repeated mistake.
  'browser',
]);

export const CONTINUE_NUDGE =
  'Continue the task now: call the tool for the step you just described. If the task is already complete, give your final answer instead.';

export const APPLY_CHANGE_NUDGE =
  'You described a code change but did not apply it. Do not ask the user to paste code: make the change yourself with edit_file (the user reviews it before it is written), then verify it. If you have not reproduced the problem yet, do that first.';

/** Tools that change files; refused when the user asked for no changes (they stay listed so the cached prompt matches). */
export const FILE_CHANGE_TOOLS = new Set(['edit_file', 'multi_edit', 'notebook_edit', 'git_branch', 'git_sync', 'write_file', 'create_directory', 'delete_path', 'git_commit']);

/**
 * "don't change anything", "just tell me", "kuch mat badlo", "sirf batao":
 * the user wants an answer, not edits. Such a request gets no file-changing
 * tools at all, so a model that ignores the instruction still cannot edit.
 */
export function forbidsChanges(prompt: string): boolean {
  const text = prompt.toLowerCase();
  return /\b(?:don'?t|do not|dont|never|without)\s+(?:change|changing|edit|editing|modify|modifying|touch|touching|fix|fixing|write|writing)\b/u.test(text) ||
    /\b(?:no|without)\s+(?:changes|edits)\b|\bread[- ]only\b|\bjust\s+(?:tell|explain|show)\b/u.test(text) ||
    /\bmat\s+(?:badlo|badalna|chhedo|chhuo|chhuna|chhona|karo\s+change|change\s+karo|edit\s+karo|fix\s+karo)\b|\b(?:change|edit|fix)\s+mat\s+karo\b|\b(?:sirf|bas|bus)\s+batao\b/u.test(text);
}
