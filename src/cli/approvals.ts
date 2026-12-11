/** Approvals in the terminal: file changes with diffs, commands, apps, web, MCP. */
import { spawn } from 'node:child_process';
import type { AppConfig } from '../config/config.ts';
import { formatUnifiedDiff } from '../core/text/diff.ts';
import type { FileOperationApprovalPort } from '../desktop/contracts.ts';
import { FileOperationApprovalManager } from '../empire/governance/safety/file-operation-approval.ts';
import type { ActionApprovalPort } from '../tools/actions/index.ts';
import { bold, cyan, dim, green, red, terminal } from './terminal.ts';

export async function confirmAction(message: string, confirmation: string): Promise<boolean> {
  const answer = await terminal.ask(`${message}\nType ${confirmation} to continue: `);
  return answer?.trim() === confirmation;
}

async function askYesNo(question: string): Promise<boolean> {
  const answer = await terminal.ask(`${question} ${dim('[y/N]')} `);
  return /^(?:y|yes|haan|ha|han)$/iu.test(answer?.trim() ?? '');
}

function printDiff(before: string, after: string): void {
  const diff = formatUnifiedDiff(before, after);
  for (const line of diff.split('\n')) {
    process.stderr.write(`${line.startsWith('+') ? green(line) : line.startsWith('-') ? red(line) : line.startsWith('@@') ? cyan(line) : dim(line)}\n`);
  }
}

export function terminalFileApproval(config: AppConfig): FileOperationApprovalPort {
  const manager: FileOperationApprovalManager = new FileOperationApprovalManager({
    config,
    moveToTrash: path => moveToTrash(path),
    onProposal(proposal) {
      void (async () => {
        const title = proposal.operation === 'create-file'
          ? 'Create file'
          : proposal.operation === 'create-directory'
            ? 'Create folder'
            : proposal.operation === 'edit-file'
              ? 'Edit file'
              : 'Move to Trash';
        process.stderr.write(`\n${bold(`▶ ${title}:`)} ${proposal.path}\n`);
        if (proposal.operation === 'edit-file') {
          printDiff(proposal.currentContent ?? '', proposal.proposedContent ?? '');
        } else if (proposal.operation === 'create-file') {
          printDiff('', proposal.proposedContent ?? '');
        }
        try {
          if (proposal.operation === 'delete') {
            const answer = await terminal.ask('Type DELETE to move it to Trash (anything else rejects): ');
            if (answer?.trim() === 'DELETE') await manager.approve(proposal.id, 'DELETE');
            else manager.reject(proposal.id);
          } else if (await askYesNo('Apply this change?')) {
            await manager.approve(proposal.id);
          } else {
            manager.reject(proposal.id);
          }
        } catch (error) {
          process.stderr.write(`${red(error instanceof Error ? error.message : 'The change failed.')}\n`);
        }
      })();
    },
  });
  return manager;
}

function moveToTrash(path: string): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn('/usr/bin/osascript', [
      '-e',
      'on run argv',
      '-e',
      'tell application "Finder" to delete (POSIX file (item 1 of argv) as alias)',
      '-e',
      'end run',
      path,
    ], { stdio: 'ignore' });
    child.once('error', rejectPromise);
    child.once('close', code => code === 0 ? resolvePromise() : rejectPromise(new Error('Moving to Trash failed.')));
  });
}

export const terminalActionApproval: ActionApprovalPort = {
  async request(action) {
    if (action.kind === 'command') {
      process.stderr.write(`\n${bold('▶ Run command')} ${dim(`in ${action.cwd} (timeout ${action.timeoutSeconds}s)`)}\n  ${cyan(action.command)}\n`);
      const answer = (await terminal.ask(`Run it? ${dim('[y = once, a = always in this folder, N = no]')} `))?.trim() ?? '';
      if (/^(?:a|always)$/iu.test(answer)) return 'always';
      return /^(?:y|yes|haan|ha|han)$/iu.test(answer);
    }
    if (action.kind === 'application') {
      process.stderr.write(`\n${bold('▶ Open application')} ${action.application}${action.target ? ` with ${action.target}${action.line ? `:${action.line}` : ''}` : ''}\n`);
      return askYesNo('Open it?');
    }
    if (action.kind === 'app-control') {
      process.stderr.write(`\n${bold(`▶ ${action.action} ${action.application}`)}\n`);
      return askYesNo('Allow?');
    }
    if (action.kind === 'skill') {
      // ADR-0040: the whole skill, so the owner reads every word before it is kept.
      process.stderr.write(`\n${bold(`▶ ${action.replaces ? 'Replace' : 'Learn'} skill “${action.name}”`)} ${dim(`for ${action.ownerLabel}`)}\n  ${dim('When:')} ${action.when}\n${action.steps.map((step, index) => `  ${index + 1}. ${step}`).join('\n')}\n`);
      return askYesNo('Save it?');
    }
    if (action.kind === 'system') {
      process.stderr.write(`\n${bold('▶ Mac')} ${action.detail}\n`);
      return askYesNo('Allow?');
    }
    if (action.kind === 'mcp') {
      process.stderr.write(`\n${bold(`▶ MCP ${action.server}: ${action.tool}`)}\n${dim(action.arguments)}\n`);
      const answer = (await terminal.ask(`Allow? ${dim('[y = once, a = always this session, N = no]')} `))?.trim() ?? '';
      if (/^(?:a|always)$/iu.test(answer)) return 'always';
      return /^(?:y|yes|haan|ha|han)$/iu.test(answer);
    }
    if (action.kind === 'web') {
      process.stderr.write(action.operation === 'search'
        ? `\n${bold('▶ Search the web')} “${action.target}”\n${dim(`  ${action.host} receives these search words.`)}\n`
        : `\n${bold('▶ Read web page')} ${action.target}\n${dim(`  ${action.host} receives this request.`)}\n`);
      const answer = (await terminal.ask(`Allow? ${dim(`[y = once, a = always for ${action.host}, N = no]`)} `))?.trim() ?? '';
      if (/^(?:a|always)$/iu.test(answer)) return 'always';
      return /^(?:y|yes|haan|ha|han)$/iu.test(answer);
    }
    process.stderr.write(`\n${bold('▶ Open web page')} ${action.url}${action.application ? ` in ${action.application}` : ''}\n${dim('  The website receives this address (including any search query).')}\n`);
    return askYesNo('Open it?');
  },
};
