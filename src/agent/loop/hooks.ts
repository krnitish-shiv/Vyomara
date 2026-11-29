/** The project's after-edit hook. */
import { hooksFor } from '../project-extras.ts';
import { ToolExecutor } from '../../tools/executor.ts';
import { isRecord } from '../describe-tool-call.ts';

export const EDIT_TOOLS = new Set(['edit_file', 'multi_edit', 'write_file', 'notebook_edit']);

/** Run the project's afterEdit hook via run_command (approval and "always allow" apply) and report briefly. */
export async function runAfterEditHook(path: string, tools: ToolExecutor, signal: AbortSignal, context: Parameters<ToolExecutor['execute']>[3]): Promise<Record<string, unknown> | undefined> {
  const found = await hooksFor(path);
  const command = found?.hooks.afterEdit;
  if (!found || !command) return undefined;
  try {
    const result = await tools.execute('run_command', { command, cwd: found.root }, signal, context);
    if (!isRecord(result) || result.status !== 'completed') return { command, status: 'not run (declined)' };
    return {
      command,
      exitCode: result.exitCode,
      ...(result.exitCode === 0 ? {} : { output: String(result.output ?? '').slice(-3_000), note: 'The project hook failed after this edit: fix what it reports.' }),
    };
  } catch {
    return { command, status: 'could not run' };
  }
}
