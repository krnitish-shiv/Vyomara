/** IPC for proactive messages (spec §11): read and change the settings (on/off, cap, calendar heads-up). */
import { ipcMain } from 'electron';
import type { MainContext } from '../context.ts';
import type { ProactiveService } from '../services/proactive.ts';

export function registerProactiveIpc(context: MainContext, proactive: ProactiveService): void {
  ipcMain.handle('vyomara:proactive-get', event => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Proactive request is invalid.');
    return proactive.view();
  });
  ipcMain.handle('vyomara:proactive-set', (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Proactive request is invalid.');
    const change = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
    return proactive.update({
      ...(typeof change.enabled === 'boolean' ? { enabled: change.enabled } : {}),
      ...(typeof change.cap === 'number' ? { cap: change.cap } : {}),
      ...(typeof change.calendar === 'boolean' ? { calendar: change.calendar } : {}),
    });
  });
}
