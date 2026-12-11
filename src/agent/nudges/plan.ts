/** Plan mode limits and the nudge when a reply stops at an unfinished plan. */

/** Tools that read the web in the background. */
export const WEB_TOOLS = new Set(['web_search', 'fetch_url', 'news_headlines', 'browser', 'weather', 'currency_convert', 'software_version']);

export const PLAN_MODE_NOTE =
  '(Plan mode: do not change, run, or open anything yet. Investigate with read-only tools as much as needed, then reply with a short numbered plan: each step names the file or command and what will change and why, followed by risks or questions. Then stop; the user will say go ahead.)';

/** Tools with side effects, refused in plan mode (they stay in the tool list so the cached prompt matches). */
export const PLAN_MODE_BLOCKED = new Set([
  'edit_file', 'multi_edit', 'notebook_edit', 'write_file', 'create_directory', 'delete_path', 'git_commit', 'git_branch', 'git_sync', 'run_command',
  'check_problems', 'open_application', 'open_url', 'control_application', 'browser', 'remember',
]);


export const UNFINISHED_PLAN_NUDGE =
  'Your reply is a checklist with steps still open. Do not stop at the plan: carry out the next open step now with tools, then keep going until every step is done, and only then give your final answer.';

/**
 * True when a final answer is mostly a checklist with open steps ("- [ ] Fix
 * cartTotal") rather than a report of finished work.
 */
export function isUnfinishedPlan(text: string): boolean {
  const lines = text.trim().split(/\n+/u).filter(line => line.trim() !== '');
  const open = lines.filter(line => /^\s*(?:[-*]\s*)?\[\s*(?:>\s*)?\]/u.test(line)).length;
  return open >= 2 && open >= lines.length / 2;
}

/** True when a final answer only announces a next step ("Let me search…") instead of finishing. */
export function announcesNextStep(text: string): boolean {
  const tail = text.trim().split(/\n+/u).slice(-2).join(' ');
  // Offers to the user ("Let me know if…", "if you want I can…") are genuine endings.
  if (/\blet me know\b|\bif you (?:want|like|need|'d like)\b|\bshould i\b|\?\s*$/iu.test(tail)) return false;
  const intent = /\b(?:let me|let's|i'll|i will|i am going to|i'm going to|next,? i|now i(?:'ll| will)?)\b.{0,160}\b(?:search|check|look|read|open|run|try|find|inspect|examine|edit|fix|update|list|explore|verify|test|add|create|write|implement|change|modify|rename|refactor|apply|make|remove|install|build)\b/iu;
  const hinglishIntent = /\b(?:main|mai|ab main|ab mai)\b.{0,80}\b(?:dekhta|check karta|search karta|dhundhta|dhoondhta|padhta|chalata|karta|fix karta) (?:hoon|hu|hun|hu)\b/iu;
  return intent.test(tail) || hinglishIntent.test(tail);
}
