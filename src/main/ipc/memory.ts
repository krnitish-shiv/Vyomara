/**
 * IPC for the Memories panel: the owner's view of everything both twins
 * remember (the owner may open both vaults), and forget (cascades to what was
 * derived from it). Only the main window may ask.
 */
import { ipcMain } from 'electron';
import { importLegacyMemories } from '../../empire/memory/twin-memory.ts';
import { MemoryItemStore } from '../../storage/memory-items.ts';
import { requireConfig, type MainContext } from '../context.ts';

export function registerMemoryIpc(context: MainContext): void {
  const withStore = <T>(use: (store: MemoryItemStore) => T): T => {
    const directory = requireConfig(context).dataDirectory;
    const store = new MemoryItemStore(directory);
    try {
      importLegacyMemories(store, directory);
      return use(store);
    } finally {
      store.close();
    }
  };
  const list = (store: MemoryItemStore) => store.all().map(item => ({
    id: item.id,
    text: item.text,
    ...(item.project ? { project: item.project } : {}),
    createdAt: item.learnedAt,
    ...(item.visibility === 'private' && item.owner !== 'shared' ? { vault: item.owner } : {}),
    ...(item.secretFrom && item.secretFrom.length > 0 ? { keptFrom: item.secretFrom } : {}),
  }));

  ipcMain.handle('vyomara:memories-list', event => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Memory request is invalid.');
    return withStore(list);
  });

  ipcMain.handle('vyomara:memory-forget', (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Memory request is invalid.');
    if (typeof input !== 'string') throw new Error('Choose a memory to forget.');
    return withStore(store => {
      store.forget(input);
      return list(store);
    });
  });
}
