/** IPC for the owner's saved memories: list and forget. Only the main window may ask. */
import { ipcMain } from 'electron';
import { MemoryStore } from '../../storage/memory-store.ts';
import { requireConfig, type MainContext } from '../context.ts';

export function registerMemoryIpc(context: MainContext): void {
  const memoryStore = (): MemoryStore => new MemoryStore(requireConfig(context).dataDirectory);

  ipcMain.handle('vyomara:memories-list', event => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Memory request is invalid.');
    return memoryStore().list();
  });

  ipcMain.handle('vyomara:memory-forget', (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Memory request is invalid.');
    if (typeof input !== 'string') throw new Error('Choose a memory to forget.');
    const store = memoryStore();
    store.remove(input);
    return store.list();
  });
}
