/**
 * IPC for the Pehchaan panel: read, save and reset each twin's identity card
 * (spec §3.1). Only the main window may ask; edits wait while a request runs,
 * so a turn never sees half a change.
 */
import { ipcMain } from 'electron';
import type { MainContext } from '../context.ts';
import { isTwinId, type IdentityStore } from '../services/identity-store.ts';

export function registerIdentityIpc(context: MainContext, store: IdentityStore): void {
  const fromMainWindow = (sender: Electron.WebContents): void => {
    if (sender !== context.mainWindow()?.webContents) throw new Error('Identity request is invalid.');
  };
  const twin = (value: unknown) => {
    if (!isTwinId(value)) throw new Error('Choose Vyom or Vyomara.');
    return value;
  };

  ipcMain.handle('vyomara:identity-get', (event, id: unknown) => {
    fromMainWindow(event.sender);
    return store.get(twin(id));
  });

  ipcMain.handle('vyomara:identity-preview', (event, input: unknown) => {
    fromMainWindow(event.sender);
    const record = typeof input === 'object' && input !== null ? (input as { id?: unknown; card?: unknown }) : {};
    return store.preview(twin(record.id), record.card);
  });

  ipcMain.handle('vyomara:identity-save', (event, input: unknown) => {
    fromMainWindow(event.sender);
    const record = typeof input === 'object' && input !== null ? (input as { id?: unknown; card?: unknown }) : {};
    const id = twin(record.id);
    if (context.busy()) throw new Error('Wait for the current task to finish before changing an identity card.');
    return store.save(id, record.card);
  });

  ipcMain.handle('vyomara:identity-reset', (event, id: unknown) => {
    fromMainWindow(event.sender);
    const twinId = twin(id);
    if (context.busy()) throw new Error('Wait for the current task to finish before resetting an identity card.');
    return store.reset(twinId);
  });
}
