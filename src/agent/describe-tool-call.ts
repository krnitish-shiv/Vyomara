/** Short human labels for tool calls ("Reading cart.js"). */
import { homedir } from 'node:os';
import { findRosterEntry, type DeskRosterEntry } from '../tools/agent/delegate.ts';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Readable path for labels: `~` for home, and only the last segments of long paths. */
export function shortPath(path: unknown): string {
  if (typeof path !== 'string') return '';
  const home = homedir();
  const display = path === home ? '~' : path.startsWith(`${home}/`) ? `~/${path.slice(home.length + 1)}` : path;
  if (display.length <= 60) return display;
  return `…/${display.split('/').filter(Boolean).slice(-3).join('/')}`;
}

export function clip(text: string, max = 80): string {
  const single = text.replace(/\s+/gu, ' ').trim();
  return single.length > max ? `${single.slice(0, max - 1)}…` : single;
}

/** Human-readable label for a tool call, e.g. "Reading ~/Projects/app/src/index.ts". */
export function describeToolCall(toolId: string, args: Readonly<Record<string, unknown>>, team?: readonly DeskRosterEntry[]): string {
  switch (toolId) {
    case 'read_file': {
      const range = typeof args.offset === 'number' ? ` (from line ${args.offset})` : '';
      return `Reading ${shortPath(args.path)}${range}`;
    }
    case 'list_directory':
      return `Listing ${shortPath(args.path)}`;
    case 'directory_tree':
      return `Mapping ${shortPath(args.path)}`;
    case 'find_files':
      return `Finding “${clip(String(args.query ?? ''), 40)}”${args.path ? ` in ${shortPath(args.path)}` : ''}`;
    case 'search_text':
      return `Searching “${clip(String(args.pattern ?? ''), 40)}” in ${shortPath(args.path)}`;
    case 'edit_file':
      return `Editing ${shortPath(args.path)}`;
    case 'notebook_edit':
      return `${args.action === 'delete' ? 'Deleting' : args.action === 'insert' ? 'Adding' : 'Editing'} cell ${String(args.cell ?? '')} in ${shortPath(args.path)}`;
    case 'multi_edit':
      return `Editing ${shortPath(args.path)} (several changes)`;
    case 'write_file':
      return `Writing ${shortPath(args.path)}`;
    case 'create_directory':
      return `Creating folder ${shortPath(args.path)}`;
    case 'delete_path':
      return `Moving ${shortPath(args.path)} to Trash`;
    case 'run_command':
      return `${args.background === true ? 'Starting in the background' : 'Running'} \`${clip(String(args.command ?? ''), 60)}\``;
    case 'open_application':
      return `Opening ${String(args.application ?? 'app')}${args.path ? ` with ${shortPath(args.path)}` : ''}`;
    case 'open_url':
      return `Opening ${clip(String(args.url ?? ''), 60)}`;
    case 'update_plan': {
      const steps = String(args.plan ?? '').split('\n').filter(line => line.trim() !== '');
      const done = steps.filter(line => /\[[xX]\]/u.test(line)).length;
      return `Updating plan (${done}/${steps.length} done)`;
    }
    case 'control_application':
      return `${String(args.action ?? 'Control').replace(/^./u, letter => letter.toUpperCase())} ${String(args.application ?? 'app')}`;
    case 'fetch_url':
      return `Reading ${clip(String(args.url ?? ''), 60)}`;
    case 'web_search':
      return `Searching the web for “${clip(String(args.query ?? ''), 50)}”`;
    case 'git_info':
      return `Git ${String(args.action ?? 'status')}${args.target ? ` ${clip(String(args.target), 40)}` : ''} in ${shortPath(args.path)}`;
    case 'learn_skill':
      return `Learning the skill “${clip(String(args.name ?? ''), 40)}”`;
    case 'open_skill':
      return `Opening the skill “${clip(String(args.name ?? ''), 40)}”`;
    case 'explore':
      return `Asking a helper: ${clip(String(args.task ?? ''), 60)}`;
    case 'delegate': {
      const member = findRosterEntry(team, args.member)?.name ?? 'the team';
      return `Handing to ${member}: ${clip(String(args.task ?? ''), 60)}`;
    }
    case 'command_output':
      return args.action === 'stop' ? `Stopping background command ${String(args.id ?? '')}` : args.action === 'list' ? 'Listing background commands' : `Reading output of ${String(args.id ?? '')}`;
    case 'check_problems':
      return `Checking ${shortPath(args.path)} for problems`;
    case 'git_branch':
      return `Git ${String(args.action ?? 'list').replace('_', ' ')}${args.name ? ` ${clip(String(args.name), 40)}` : ''}`;
    case 'git_sync':
      return `Git ${String(args.action ?? 'fetch')}${args.branch ? ` ${clip(String(args.branch), 40)}` : ''}`;
    case 'github':
      return `GitHub: ${String(args.action ?? '').replace('_', ' ')}${args.number ? ` #${String(args.number)}` : ''}`;
    case 'git_commit':
      return `Committing “${clip(String(args.message ?? '').split('\n')[0] ?? '', 50)}”`;
    case 'current_time':
      return args.timezone ? `Checking the time in ${clip(String(args.timezone), 30)}` : 'Checking the time';
    case 'calculate':
      return `Calculating ${clip(String(args.expression ?? ''), 50)}`;
    case 'convert_units':
      return `Converting ${clip(String(args.value ?? ''), 15)} ${clip(String(args.from ?? ''), 12)} to ${clip(String(args.to ?? ''), 12)}`;
    case 'date_math':
      return 'Working out dates';
    case 'system_info':
      return 'Checking this Mac';
    case 'weather':
      return `Getting the weather for ${clip(String(args.place ?? ''), 40)}`;
    case 'currency_convert':
      return `Converting ${clip(String(args.amount ?? ''), 15)} ${String(args.from ?? '').toUpperCase()} to ${String(args.to ?? '').toUpperCase()}`;
    case 'software_version':
      return `Checking the latest version of ${clip(String(args.name ?? ''), 40)}`;
    case 'news_headlines':
      return `Getting the news${args.topic ? ` about “${clip(String(args.topic), 40)}”` : ''}`;
    case 'browser': {
      const action = String(args.action ?? 'read');
      if (action === 'search') return `Searching Google in Chrome for “${clip(String(args.query ?? ''), 45)}”`;
      if (action === 'open') return `Opening ${clip(String(args.url ?? ''), 55)} in Chrome`;
      if (action === 'click') return `Clicking link ${String(args.link ?? '')} in Chrome`;
      if (action === 'scroll') return `Scrolling ${String(args.direction ?? 'down')} in Chrome`;
      if (action === 'back') return 'Going back in Chrome';
      return 'Reading the page in Chrome';
    }
    default:
      return toolId.startsWith('mcp_') ? `Using ${toolId.slice(4).replace(/_/u, ': ').replace(/_/gu, ' ')} (MCP)` : `Using ${toolId}`;
  }
}
