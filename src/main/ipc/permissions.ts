/** IPC for Permissions: list standing grants, grant/revoke one, switch full control. */
import { ipcMain } from 'electron';
import { grantId, parseGrantId } from '../../tools/actions/index.ts';
import type { MainContext } from '../context.ts';
import type { PermissionsService } from '../services/permissions.ts';

export function registerPermissionIpc(context: MainContext, permissions: PermissionsService): void {
  ipcMain.handle('vyomara:permissions-list', () => permissions.view());

  ipcMain.handle('vyomara:full-control-set', async (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Permission request is invalid.');
    if (typeof input !== 'boolean') throw new Error('Full control must be turned on or off.');
    await permissions.setFullControl(input);
    return permissions.view();
  });

  ipcMain.handle('vyomara:permission-grant', (_event, input: unknown) => {
    const grant = typeof input === 'string' ? parseGrantId(input) : undefined;
    if (!grant) throw new Error('This permission is not valid.');
    permissions.memory.grant(grant);
    return permissions.view();
  });

  ipcMain.handle('vyomara:permission-revoke', (_event, input: unknown) => {
    const grant = typeof input === 'string' ? parseGrantId(input) : undefined;
    if (!grant) throw new Error('This permission is not valid.');
    permissions.memory.revoke(grantId(grant));
    return permissions.view();
  });
}
