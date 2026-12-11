/** --sessions and --memory commands, and the usage text. */
import { PersistenceError, SqliteStore } from '../storage/sqlite-store.ts';
import { confirmAction } from './approvals.ts';

export function printStorageUsage(): void {
  console.log([
    'Usage:',
    '  pnpm dev                       (interactive chat)',
    '  pnpm dev -- "your request"',
    '  pnpm dev -- --model qwen3:14b "your request"',
    '  pnpm dev -- --agent vyom|vyomara "your request"',
    '  pnpm dev -- --session <session-id> "your next turn"',
    '  pnpm dev -- --sessions list|show <session-id>|delete <session-id> [--confirm]',
    '  pnpm dev -- --memory list|show <memory-id>|save "content" --confirm|delete <memory-id> --confirm',
    '  pnpm dev -- --tasks [all]       (unfinished tasks, or the last 50)',
    '  pnpm dev -- --traces            (recent request traces)',
    '  pnpm dev -- --trace <task-id>   (one request: span tree with timings, then its ledger steps)',
    '  pnpm dev -- --index-files       (build the file knowledge index now; needs VYOM_KNOWLEDGE_FOLDERS)',
    '  pnpm dev -- --search-files "query"  (search the file knowledge index)',
  ].join('\n'));
}

export async function runStorageCommand(args: string[], dataDirectory: string): Promise<void> {
  const [group, action, id, ...remaining] = args;
  const store = new SqliteStore(dataDirectory);
  try {
    if (group === '--sessions' && action === 'list' && id === undefined) {
      const sessions = store.listSessions();
      console.log(JSON.stringify(sessions, null, 2));
      return;
    }
    if (group === '--sessions' && action === 'show' && id !== undefined && remaining.length === 0) {
      console.log(JSON.stringify(store.getSession(id).messages(), null, 2));
      return;
    }
    if (group === '--sessions' && action === 'delete' && id !== undefined) {
      if (remaining.length !== 1 || remaining[0] !== '--confirm') {
        throw new PersistenceError(
          'Session deletion requires --confirm after reviewing the session ID.',
          'invalid-data',
        );
      }
      if (!await confirmAction(`Delete session ${id}?`, 'DELETE')) {
        console.log('Session was not deleted.');
        process.exitCode = 1;
        return;
      }
      if (!store.deleteSession(id)) {
        throw new PersistenceError('The requested session was not found.', 'not-found');
      }
      console.log(`Deleted session ${id}.`);
      return;
    }
    if (group === '--memory' && action === 'list' && id === undefined) {
      console.log(JSON.stringify(store.listMemories(), null, 2));
      return;
    }
    if (group === '--memory' && action === 'show' && id !== undefined && remaining.length === 0) {
      console.log(JSON.stringify(store.getMemory(id)));
      return;
    }
    if (group === '--memory' && action === 'save' && id !== undefined) {
      const confirmed = remaining.at(-1) === '--confirm';
      const contentParts = confirmed ? [id, ...remaining.slice(0, -1)] : [id, ...remaining];
      const content = contentParts.join(' ').trim();
      console.log(`Memory content to save:\n${JSON.stringify(content)}`);
      if (!confirmed) {
        throw new PersistenceError(
          'Memory was not saved. Review the content above and repeat the command with --confirm.',
          'invalid-data',
        );
      }
      if (!await confirmAction('Review the memory content above.', 'SAVE')) {
        console.log('Memory was not saved.');
        process.exitCode = 1;
        return;
      }
      const memoryId = store.saveMemory(content);
      console.log(`Saved explicit memory ${memoryId}.`);
      return;
    }
    if (group === '--memory' && action === 'delete' && id !== undefined) {
      if (remaining.length !== 1 || remaining[0] !== '--confirm') {
        throw new PersistenceError(
          'Memory deletion requires --confirm after reviewing the memory ID.',
          'invalid-data',
        );
      }
      if (!await confirmAction(`Delete memory ${id}?`, 'DELETE')) {
        console.log('Memory was not deleted.');
        process.exitCode = 1;
        return;
      }
      if (!store.deleteMemory(id)) {
        throw new PersistenceError('The requested memory was not found.', 'not-found');
      }
      console.log(`Deleted memory ${id}.`);
      return;
    }
    printStorageUsage();
    process.exitCode = 2;
  } finally {
    store.close();
  }
}
