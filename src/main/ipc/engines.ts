/** IPC for the Saltanat page's engine status (read-only). Only the main window may ask. */
import { ipcMain } from 'electron';
import { requireConfig, type MainContext } from '../context.ts';
import { engineStatus } from '../services/engine-status.ts';

export function registerEnginesIpc(context: MainContext): void {
  ipcMain.handle('vyomara:engines-status', event => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Engine request is invalid.');
    return engineStatus(requireConfig(context));
  });
}
