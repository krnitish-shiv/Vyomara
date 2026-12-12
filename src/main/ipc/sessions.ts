/** IPC for saved conversations: list, open, pin, rename, export to a file, delete. */
import { dialog, ipcMain, type SaveDialogOptions } from 'electron';
import { deleteDesktopSession, exportDesktopSession, pinDesktopSession, readDesktopSession, readDesktopSessions, renameDesktopSession } from '../../app/application.ts';
import { exportToSelectedFile } from '../../desktop/session-export.ts';
import { DesktopValidationError, parseDesktopSessionDeleteRequest, parseDesktopSessionId, parseDesktopSessionPin, parseDesktopSessionRename } from '../../desktop/validation.ts';
import { requireConfig, type MainContext } from '../context.ts';
import { publicErrorMessage } from '../errors.ts';

export function registerSessionIpc(context: MainContext): void {
  ipcMain.handle('vyomara:sessions-list', () => {
    const config = requireConfig(context);
    try {
      return readDesktopSessions(config);
    } catch (error) {
      throw new Error(publicErrorMessage(error));
    }
  });

  ipcMain.handle('vyomara:session-pin', (_event, input: unknown) => {
    const config = requireConfig(context);
    try {
      const request = parseDesktopSessionPin(input);
      return pinDesktopSession(config, request.id, request.pinned);
    } catch (error) {
      throw new Error(publicErrorMessage(error));
    }
  });

  ipcMain.handle('vyomara:session-rename', (_event, input: unknown) => {
    const config = requireConfig(context);
    try {
      const request = parseDesktopSessionRename(input);
      return renameDesktopSession(config, request.id, request.title);
    } catch (error) {
      throw new Error(publicErrorMessage(error));
    }
  });

  ipcMain.handle('vyomara:session-load', (_event, input: unknown) => {
    const config = requireConfig(context);
    try {
      const sessionId = parseDesktopSessionId(input);
      return readDesktopSession(config, sessionId);
    } catch (error) {
      throw new Error(publicErrorMessage(error));
    }
  });

  ipcMain.handle('vyomara:session-export', async (_event, input: unknown) => {
    const config = requireConfig(context);
    if (context.busy()) {
      throw new Error('Wait for the active operation to finish before exporting a conversation.');
    }

    try {
      const sessionId = parseDesktopSessionId(input);
      const contents = exportDesktopSession(config, sessionId);
      const options: SaveDialogOptions = {
        title: 'Export complete Vyomara conversation',
        buttonLabel: 'Export conversation',
        defaultPath: `vyomara-session-${sessionId}.json`,
        filters: [{ name: 'JSON', extensions: ['json'] }],
      };
      const status = await exportToSelectedFile(contents, async () => {
        const window = context.mainWindow();
        const result = window
          ? await dialog.showSaveDialog(window, options)
          : await dialog.showSaveDialog(options);
        return result.canceled ? undefined : result.filePath;
      });
      return { status };
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'EEXIST') {
        throw new Error('That file already exists. Choose a new name; Vyomara will not overwrite exports.');
      }
      throw new Error(publicErrorMessage(error));
    }
  });

  ipcMain.handle('vyomara:session-delete', (_event, input: unknown) => {
    const config = requireConfig(context);
    if (context.busy()) {
      throw new Error('Wait for the active operation to finish before deleting a conversation.');
    }
    try {
      const request = parseDesktopSessionDeleteRequest(input);
      return deleteDesktopSession(config, request.id);
    } catch (error) {
      if (error instanceof DesktopValidationError) throw new Error(error.message);
      throw new Error(publicErrorMessage(error));
    }
  });
}
