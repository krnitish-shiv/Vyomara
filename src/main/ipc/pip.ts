/** IPC for Mini Vyom: on/off, state from the main window, and commands from the mini window. */
import { ipcMain } from 'electron';
import type { MainContext } from '../context.ts';
import type { PipWindow } from '../windows/pip-window.ts';

export function registerPipIpc(context: MainContext, pip: PipWindow, showMainWindow: () => void): void {
  ipcMain.handle('vyomara:pip-enabled-get', event => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Mini window request is invalid.');
    return pip.enabled;
  });

  ipcMain.handle('vyomara:pip-enabled-set', async (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Mini window request is invalid.');
    if (typeof input !== 'boolean') throw new Error('Choose on or off.');
    await pip.setEnabled(input);
    return pip.enabled;
  });

  ipcMain.on('vyomara:pip-state', (event, state: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) return;
    pip.sendState(state);
  });

  ipcMain.on('vyomara:pip-command', (event, command: unknown) => {
    const pipWindow = pip.window;
    if (!pipWindow || event.sender !== pipWindow.webContents) return;
    const mainWindow = context.mainWindow();
    if (typeof command !== 'object' || command === null || !('type' in command)) return;
    const type = (command as { type: unknown }).type;
    if (type === 'open-main') {
      showMainWindow();
      return;
    }
    if (type === 'hide-pip') {
      // Stays hidden until the main window is used again and then left.
      pipWindow.hide();
      return;
    }
    const id = (command as { id?: unknown }).id;
    if (type === 'dictation') {
      const recording = (command as { recording?: unknown }).recording;
      if (typeof recording === 'boolean') mainWindow?.webContents.send('vyomara:pip-command', { type, recording });
      return;
    }
    if (type === 'submit') {
      const text = (command as { text?: unknown }).text;
      if (typeof text === 'string' && text.trim() !== '' && text.length <= 32_000) {
        mainWindow?.webContents.send('vyomara:pip-command', { type, text });
      }
      return;
    }
    if (!['toggle-listening', 'approve', 'reject', 'stop'].includes(String(type))) return;
    if ((type === 'approve' || type === 'reject') && typeof id !== 'string') return;
    mainWindow?.webContents.send('vyomara:pip-command', type === 'approve' || type === 'reject' ? { type, id } : { type });
  });
}
