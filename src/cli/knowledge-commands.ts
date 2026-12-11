/** --index-files and --search-files: the file knowledge index from the terminal (the desktop builds it in idle time). */
import { fileKnowledgePort, indexFiles } from '../app/application.ts';
import type { AppConfig } from '../config/config.ts';

export const FILE_INDEX_COMMANDS: ReadonlySet<string> = new Set(['--index-files', '--search-files']);

/** Bounded runs in one command, so a huge folder still ends; run it again to continue. */
const MAX_RUNS = 30;

/** Runs the command; returns the exit code. */
export async function runFileIndexCommand(args: readonly string[], config: AppConfig): Promise<number> {
  if (!config.knowledgeFolders || config.knowledgeFolders.length === 0) {
    console.error('The file knowledge index is off. Set VYOM_KNOWLEDGE_FOLDERS to a JSON array of folders, e.g. \'["~/Documents/Notes"]\'.');
    return 1;
  }
  const controller = new AbortController();
  const stop = (): void => controller.abort();
  process.once('SIGINT', stop);
  try {
    if (args[0] === '--search-files') {
      const query = args.slice(1).join(' ').trim();
      if (query === '' || query.length > 300) {
        console.error('Usage: pnpm dev -- --search-files "a few words"');
        return 1;
      }
      const result = await fileKnowledgePort(config).search(query, 5, controller.signal);
      console.log(JSON.stringify(result, null, 2));
      return 0;
    }
    for (let run = 1; run <= MAX_RUNS && !controller.signal.aborted; run += 1) {
      const result = await indexFiles(config, controller.signal);
      if (!result) return 1;
      console.log(JSON.stringify({ run, ...result }));
      const progressed = result.indexed + result.skipped + result.removed + result.embedded > 0;
      if (!progressed || (result.pending === 0 && result.embedded === 0)) break;
    }
    return 0;
  } catch {
    console.error(controller.signal.aborted ? 'Stopped.' : 'The file index run failed safely.');
    return 1;
  } finally {
    process.off('SIGINT', stop);
  }
}
