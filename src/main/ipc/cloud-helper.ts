/** IPC for the cloud helper switch (ADR-0035): read it, and turn it on or off. */
import { ipcMain } from 'electron';
import type { MainContext } from '../context.ts';
import type { CloudHelperService } from '../services/cloud-helper.ts';

export function registerCloudHelperIpc(context: MainContext, cloud: CloudHelperService, onChanged: () => void): void {
  ipcMain.handle('vyomara:cloud-helper-get', () => cloud.view());

  ipcMain.handle('vyomara:cloud-helper-set', async (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Cloud helper request is invalid.');
    if (typeof input !== 'boolean') throw new Error('The cloud helper must be turned on or off.');
    if (context.busy()) throw new Error('Wait for the current task to finish before changing the cloud helper.');
    const changed = cloud.enabled !== input;
    await cloud.setEnabled(input);
    // The roster (and so the tool text) changed: prime the model again, like a model switch.
    if (changed) onChanged();
    return cloud.view();
  });
}
