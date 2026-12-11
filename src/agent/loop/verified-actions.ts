/** Side effects confirmed by tool results, and the footer that lists them. */
import { clip, isRecord, shortPath } from '../describe-tool-call.ts';

/** A side effect confirmed (or refused) by a tool result — the only source for "done" claims. */
export interface VerifiedAction {
  readonly ok: boolean;
  readonly text: string;
}

export function verifiedAction(
  toolId: string,
  args: Readonly<Record<string, unknown>>,
  result: unknown,
): VerifiedAction | undefined {
  if (!isRecord(result)) return undefined;
  const path = `\`${shortPath(result.path ?? args.path)}\``;
  if (toolId === 'edit_file' || toolId === 'multi_edit' || toolId === 'notebook_edit' || toolId === 'write_file' || toolId === 'create_directory' || toolId === 'delete_path') {
    const verb = result.operation === 'create-file'
      ? 'Created'
      : result.operation === 'create-directory'
        ? 'Created folder'
        : result.operation === 'delete'
          ? 'Moved to Trash'
          : 'Edited';
    return result.status === 'applied'
      ? { ok: true, text: `${verb} ${path}` }
      : { ok: false, text: `You rejected: ${verb.toLowerCase()} ${path} (not changed)` };
  }
  if (toolId === 'remember' && result.ok === true) {
    return { ok: true, text: `Remembered: “${clip(String(result.remembered ?? ''), 120)}”` };
  }
  if (toolId === 'learn_skill') {
    const name = `“${clip(String(result.name ?? args.name ?? ''), 40)}”`;
    if (result.status === 'saved') return { ok: true, text: `Learned the skill ${name} for ${clip(String(result.owner ?? ''), 30)}` };
    if (result.status === 'rejected') return { ok: false, text: `You did not approve the skill ${name} (not saved)` };
  }
  if (toolId === 'run_command') {
    const command = `\`${clip(String(result.command ?? args.command ?? ''), 70)}\``;
    if (result.status === 'rejected') return { ok: false, text: `You rejected running ${command}` };
    if (result.timedOut === true) return { ok: false, text: `Ran ${command} — timed out` };
    if (result.background === true) return { ok: result.state === 'running', text: `Started ${command} in the background (${String(result.id)})${result.state === 'running' ? '' : ' — it exited'}` };
    const remembered = result.approval === 'remembered' ? ' (always-allowed)' : '';
    return { ok: result.exitCode === 0, text: `Ran ${command}${remembered} — exit code ${String(result.exitCode)}` };
  }
  if (toolId === 'check_problems') {
    if (result.status === 'rejected') return { ok: false, text: `You rejected running \`${clip(String(result.command ?? ''), 60)}\`` };
    return { ok: result.exitCode === 0, text: `Checked for problems with \`${clip(String(result.command ?? ''), 60)}\` — ${String(result.summary ?? '')}` };
  }
  if (toolId.startsWith('mcp_')) {
    const what = `${String(result.tool ?? toolId)} on ${String(result.server ?? 'MCP')}`;
    if (result.status === 'rejected') return { ok: false, text: `You rejected ${what}` };
    return { ok: result.status === 'done', text: `Used ${what} (MCP)${result.status === 'error' ? ' — it reported an error' : ''}` };
  }
  if ((toolId === 'git_branch' || toolId === 'git_sync' || toolId === 'github') && typeof result.command === 'string') {
    const command = `\`${clip(result.command, 80)}\``;
    if (result.status === 'rejected') return { ok: false, text: `You rejected ${command}` };
    return { ok: result.status === 'done', text: `Ran ${command}${result.status === 'done' ? '' : ` — exit code ${String(result.exitCode)}`}` };
  }
  if (toolId === 'git_commit') {
    if (result.status === 'rejected') return { ok: false, text: 'You rejected the commit' };
    return result.status === 'committed'
      ? { ok: true, text: `Committed ${clip(String(result.commit ?? ''), 90)}` }
      : { ok: false, text: `Commit failed — exit code ${String(result.exitCode)}` };
  }
  if (toolId === 'open_application') {
    const name = `${String(result.application)}${result.path ? ` (${shortPath(result.path)})` : ''}`;
    return result.status === 'opened'
      ? { ok: true, text: `Opened ${name}${result.approval === 'remembered' ? ' (always-allowed)' : ''}` }
      : { ok: false, text: `You rejected opening ${name}` };
  }
  if (toolId === 'open_url') {
    const url = clip(String(result.url), 90);
    return result.status === 'opened'
      ? { ok: true, text: `Opened ${url}${result.browser ? ` in ${String(result.browser)}` : ''}${result.approval === 'remembered' ? ' (always-allowed)' : ''}` }
      : { ok: false, text: `You rejected opening ${url}` };
  }
  if (toolId === 'control_application') {
    const what = `${String(result.action ?? args.action)} ${String(result.application ?? args.application)}`;
    return result.status === 'done'
      ? { ok: true, text: `Did ${what}${result.approval === 'remembered' ? ' (always-allowed)' : ''}` }
      : { ok: false, text: `You rejected: ${what}` };
  }
  if (toolId === 'fetch_url') {
    const url = clip(String(result.url ?? args.url), 90);
    return result.status === 'fetched'
      ? { ok: true, text: `Read ${url}` }
      : { ok: false, text: `You rejected reading ${url}` };
  }
  if (toolId === 'web_search') {
    const query = `“${clip(String(result.query ?? args.query), 60)}”`;
    return result.status === 'searched'
      ? { ok: true, text: `Searched the web for ${query}` }
      : { ok: false, text: `You rejected searching for ${query}` };
  }
  if (toolId === 'news_headlines') {
    return result.status === 'fetched'
      ? { ok: true, text: `Read the news${args.topic ? ` about “${clip(String(args.topic), 40)}”` : ''} (Google News)` }
      : { ok: false, text: 'You rejected reading the news' };
  }
  if (toolId === 'browser') {
    if (result.status !== 'done') return { ok: false, text: `You rejected using Chrome (${String(args.action ?? '')})` };
    const where = clip(String(result.title || result.url || ''), 70);
    const verb = args.action === 'search' ? `Searched Google for “${clip(String(args.query ?? ''), 40)}”` : args.action === 'open' ? 'Opened' : args.action === 'click' ? 'Clicked to' : args.action === 'scroll' ? 'Scrolled' : args.action === 'back' ? 'Went back to' : 'Read';
    return { ok: true, text: `${verb} ${where} in Chrome` };
  }
  return undefined;
}


/**
 * Remove footers that only the app may write ("Verified actions", the
 * chat-only notice). Models imitate them from history, which could fake
 * evidence of work, so they are stripped from model output and from history.
 */
export function stripAppFooters(text: string): string {
  const markers = [/\n*\s*(?:-{3,}\s*\n+\s*)?\**Verified actions\**[\s\S]*$/iu, /\n*\s*(?:-{3,}\s*\n+\s*)?⚠️\s*\**Chat-only model:[\s\S]*$/u];
  let result = text;
  for (const marker of markers) result = result.replace(marker, '');
  return result.trimEnd();
}

export function actionsFooter(actions: readonly VerifiedAction[]): string {
  if (actions.length === 0) return '';
  return `\n\n---\n**Verified actions**\n${actions.map(action => `- ${action.ok ? '✅' : '⛔'} ${action.text}`).join('\n')}`;
}
