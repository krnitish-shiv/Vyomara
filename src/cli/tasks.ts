/**
 * `pnpm dev -- --tasks [all]` lists ledger tasks (unfinished by default);
 * `pnpm dev -- --trace <task-id>` prints one task and its step events.
 */
import { LedgerStore, type LedgerTask } from '../empire/ledger/index.ts';

export const TASK_COMMANDS = new Set(['--tasks', '--trace']);

function line(task: LedgerTask): string {
  const request = task.request.length > 70 ? `${task.request.slice(0, 70)}…` : task.request;
  return `${task.createdAt}  ${task.state.padEnd(10)}  ${task.twin.padEnd(8)}  ${String(task.spent.toolCalls).padStart(3)} tools  ${task.id}  ${request}`;
}

/** Returns false when the arguments are not a valid task command (caller prints usage). */
export function runTaskCommand(args: readonly string[], dataDirectory: string): boolean {
  const [command, value, ...rest] = args;
  if (rest.length > 0) return false;
  const store = new LedgerStore(dataDirectory);
  try {
    if (command === '--tasks' && (value === undefined || value === 'all')) {
      const tasks = value === 'all' ? store.recent(50) : store.unfinished();
      console.log(tasks.length === 0 ? (value === 'all' ? 'No tasks yet.' : 'No unfinished tasks.') : tasks.map(line).join('\n'));
      return true;
    }
    if (command === '--trace' && value !== undefined) {
      const task = store.getTask(value);
      if (!task) {
        console.log(`No task ${value}.`);
        return true;
      }
      console.log(line(task));
      const started = Date.parse(task.createdAt);
      for (const event of store.events(task.id)) {
        const offset = ((Date.parse(event.at) - started) / 1000).toFixed(1).padStart(6);
        const detail = typeof event.payload.label === 'string' ? event.payload.label : JSON.stringify(event.payload);
        console.log(`  +${offset}s  ${event.kind.padEnd(14)}  ${detail}`);
      }
      console.log(`  spent: ${task.spent.toolCalls} tool calls, ${task.spent.wallSeconds}s`);
      return true;
    }
    return false;
  } finally {
    store.close();
  }
}
