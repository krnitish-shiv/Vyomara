/**
 * IPC for approvals during a request: file changes (approve, approve all,
 * reject, open the diff in VS Code), actions (approve, always, reject), undo
 * of the last request's file changes, and opening a link the owner clicked.
 */
import { ipcMain, shell } from 'electron';
import type { VSCodeDiffPreview } from '../../connectors/vscode/diff.ts';
import { ActionApprovalError, type ActionApprovalManager } from '../../empire/governance/safety/action-approval.ts';
import type { ChangeJournal } from '../../empire/governance/safety/change-journal.ts';
import type { DesktopFileOperationProposal, DesktopUndoResult, DesktopUndoStatus } from '../../desktop/contracts.ts';
import type { FileOperationApprovalManager } from '../../empire/governance/safety/file-operation-approval.ts';
import { parseDesktopFileOperationApprovalRequest, parseDesktopSessionId } from '../../desktop/validation.ts';
import type { MainContext } from '../context.ts';
import { publicErrorMessage } from '../errors.ts';

export interface ApprovalDeps {
  /** The file-change approvals of the running request, if any. */
  readonly fileApproval: () => FileOperationApprovalManager | undefined;
  readonly actionApproval: () => ActionApprovalManager | undefined;
  /** File changes waiting for review, by id (for the VS Code diff). */
  readonly proposals: ReadonlyMap<string, DesktopFileOperationProposal>;
  readonly diffPreview: () => VSCodeDiffPreview | undefined;
  readonly changeJournal: ChangeJournal;
  /** Notes for the model's next turn after an undo, by session. */
  readonly undoNotes: Map<string, string>;
}

export function registerApprovalIpc(context: MainContext, deps: ApprovalDeps): void {
  ipcMain.handle('vyomara:file-operation-approve-all', async (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('File review request is invalid.');
    if (!context.busy() || !deps.fileApproval()) throw new Error('There is no active file operation to approve.');
    if (typeof input !== 'string') throw new Error('File review request is invalid.');
    try {
      await deps.fileApproval()!.approveAllEdits(input);
    } catch (error) {
      throw new Error(publicErrorMessage(error));
    }
  });

  ipcMain.handle('vyomara:file-diff-open', async (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Diff request is invalid.');
    const proposal = typeof input === 'string' ? deps.proposals.get(input) : undefined;
    if (!proposal) throw new Error('This change is no longer waiting for review.');
    const diffPreview = deps.diffPreview();
    if (!diffPreview) throw new Error('VS Code diffs are not available yet.');
    try {
      await diffPreview.open(proposal);
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : 'VS Code could not show the diff.');
    }
  });

  ipcMain.handle('vyomara:undo-status', (event): DesktopUndoStatus => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Undo request is invalid.');
    const group = deps.changeJournal.last();
    return group
      ? { available: true, requestId: group.requestId, paths: group.entries.map(entry => entry.path) }
      : { available: false, paths: [] };
  });

  ipcMain.handle('vyomara:undo-last', async (event): Promise<DesktopUndoResult> => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Undo request is invalid.');
    if (context.busy()) throw new Error('Wait for the current task to finish, then undo.');
    const result = await deps.changeJournal.undoLast();
    const sessionId = result.group?.sessionId;
    if (sessionId !== undefined && result.restored.length > 0) {
      const restored = result.restored.map(path => path.split('/').at(-1) ?? path).join(', ');
      const skipped = result.skipped.map(item => `${item.path.split('/').at(-1) ?? item.path} (${item.reason})`).join('; ');
      deps.undoNotes.set(sessionId, `[Note from the Vyomara app: the user undid your file changes from the previous request. `
        + `These are back to how they were before your changes: ${restored}.${skipped ? ` Not restored: ${skipped}.` : ''} `
        + `Read files again before changing them.]`);
    }
    return { restored: result.restored, movedToTrash: result.movedToTrash, skipped: result.skipped };
  });

  ipcMain.handle('vyomara:file-operation-approve', async (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('File review request is invalid.');
    if (!context.busy() || !deps.fileApproval()) {
      throw new Error('There is no active file operation to approve.');
    }
    try {
      const approval = parseDesktopFileOperationApprovalRequest(input);
      await deps.fileApproval()!.approve(approval.id, approval.confirmation);
    } catch (error) {
      throw new Error(publicErrorMessage(error));
    }
  });

  ipcMain.handle('vyomara:file-operation-reject', (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('File review request is invalid.');
    if (!context.busy() || !deps.fileApproval()) {
      throw new Error('There is no active file operation to reject.');
    }
    try {
      deps.fileApproval()!.reject(parseDesktopSessionId(input));
    } catch (error) {
      throw new Error(publicErrorMessage(error));
    }
  });

  ipcMain.handle('vyomara:open-link', async (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Link request is invalid.');
    if (typeof input !== 'string' || input.length > 8_192) throw new Error('This link is not valid.');
    let url: URL;
    try {
      url = new URL(input);
    } catch {
      throw new Error('This link is not valid.');
    }
    // The user clicked it; only ordinary web links open, in their own browser.
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only web links can be opened.');
    await shell.openExternal(url.href);
  });

  ipcMain.handle('vyomara:action-approve', (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Approval request is invalid.');
    if (!context.busy() || !deps.actionApproval()) throw new Error('There is no pending action to approve.');
    try {
      const request = typeof input === 'object' && input !== null && !Array.isArray(input)
        ? input as { readonly id?: unknown; readonly always?: unknown }
        : { id: input };
      if (request.always !== undefined && typeof request.always !== 'boolean') {
        throw new ActionApprovalError('The approval request is invalid.');
      }
      deps.actionApproval()!.approve(parseDesktopSessionId(request.id), request.always === true);
    } catch (error) {
      throw new Error(publicErrorMessage(error));
    }
  });

  ipcMain.handle('vyomara:action-reject', (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Approval request is invalid.');
    if (!context.busy() || !deps.actionApproval()) throw new Error('There is no pending action to reject.');
    try {
      deps.actionApproval()!.reject(parseDesktopSessionId(input));
    } catch (error) {
      throw new Error(publicErrorMessage(error));
    }
  });
}
