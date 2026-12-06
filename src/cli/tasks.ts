/**
 * `pnpm dev -- --tasks [all]` lists ledger tasks (unfinished by default);
 * `pnpm dev -- --traces` lists recent request traces (spec §13);
 * `pnpm dev -- --trace <task-or-trace-id>` prints the request's span tree with
 * timings (when traced) and the ledger task with its step events.
 */
import { buildSpanTree, flattenSpanTree, formatDuration } from '../core/trace-tree.ts';
import { LedgerStore, type LedgerTask } from '../empire/ledger/index.ts';
import { TraceStore, type StoredTrace, type TraceRecord } from '../empire/tracing/index.ts';

export const TASK_COMMANDS = new Set(['--tasks', '--trace', '--traces']);

function line(task: LedgerTask): string {
  const request = task.request.length > 70 ? `${task.request.slice(0, 70)}…` : task.request;
  return `${task.createdAt}  ${task.state.padEnd(10)}  ${task.twin.padEnd(8)}  ${String(task.spent.toolCalls).padStart(3)} tools  ${task.id}  ${request}`;
}

function traceLine(trace: TraceRecord): string {
  return `${trace.startedAt}  ${trace.outcome.padEnd(10)}  ${trace.twin.padEnd(8)}  ${trace.route.padEnd(6)}  ${formatDuration(trace.durationMs).padStart(8)}  ${trace.taskId ?? trace.id}  ${trace.preview}`;
}

/** The span tree, one line per span: offset, duration, kind, name and attributes. */
export function formatTrace(stored: StoredTrace): string {
  const lines = [traceLine(stored.trace)];
  for (const { span, depth } of flattenSpanTree(buildSpanTree(stored.spans))) {
    const mark = span.status === 'ok' ? ' ' : span.status === 'canceled' ? '■' : '!';
    const attrs = Object.entries(span.attrs).map(([key, value]) => `${key}=${String(value)}`).join(' ');
    const timing = `+${formatDuration(span.startMs)}`.padStart(10) + (span.durationMs > 0 ? `  ${formatDuration(span.durationMs).padStart(8)}` : '          ');
    lines.push(`${mark}${timing}  ${'  '.repeat(depth)}${span.kind.padEnd(8)} ${span.name}${attrs ? `  ${attrs}` : ''}`);
  }
  if (stored.trace.dropped > 0) lines.push(`  (${stored.trace.dropped} more spans not kept)`);
  return lines.join('\n');
}

function withTraces<T>(dataDirectory: string, use: (store: TraceStore) => T): T {
  const store = new TraceStore(dataDirectory);
  try {
    return use(store);
  } finally {
    store.close();
  }
}

/** Returns false when the arguments are not a valid task command (caller prints usage). */
export function runTaskCommand(args: readonly string[], dataDirectory: string): boolean {
  const [command, value, ...rest] = args;
  if (rest.length > 0) return false;
  if (command === '--traces' && value === undefined) {
    const traces = withTraces(dataDirectory, store => store.recent(30));
    console.log(traces.length === 0 ? 'No traces yet.' : traces.map(traceLine).join('\n'));
    return true;
  }
  const store = new LedgerStore(dataDirectory);
  try {
    if (command === '--tasks' && (value === undefined || value === 'all')) {
      const tasks = value === 'all' ? store.recent(50) : store.unfinished();
      console.log(tasks.length === 0 ? (value === 'all' ? 'No tasks yet.' : 'No unfinished tasks.') : tasks.map(line).join('\n'));
      return true;
    }
    if (command === '--trace' && value !== undefined) {
      const traced = withTraces(dataDirectory, traces => traces.get(value));
      if (traced) console.log(formatTrace(traced));
      const task = store.getTask(traced?.trace.taskId ?? value);
      if (!task) {
        if (!traced) console.log(`No task or trace ${value}.`);
        return true;
      }
      if (traced) console.log('\nLedger:');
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
