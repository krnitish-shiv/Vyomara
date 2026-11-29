/**
 * IPC for the Memories panel: the owner's view of everything both twins
 * remember (the owner may open both vaults), forget one item or everything
 * learned today (both cascade to what was derived from it), and export every
 * item to a new JSON file. Only the main window may ask.
 */
import { dialog, ipcMain, type SaveDialogOptions } from 'electron';
import { exportToSelectedFile } from '../../desktop/session-export.ts';
import { importLegacyMemories } from '../../empire/memory/twin-memory.ts';
import { MemoryItemStore } from '../../storage/memory-items.ts';
import { requireConfig, type MainContext } from '../context.ts';
import { publicErrorMessage } from '../errors.ts';

/** Upper bound on exported items; the file says when it was reached. */
const MAX_EXPORT_ITEMS = 50_000;

/** Local midnight today, as an ISO time (items store `learned_at` in UTC ISO). */
function startOfToday(now = new Date()): string {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
}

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

  ipcMain.handle('vyomara:memories-forget-today', event => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Memory request is invalid.');
    return withStore(store => {
      store.forgetLearnedSince(startOfToday());
      return list(store);
    });
  });

  ipcMain.handle('vyomara:memories-export', async event => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Memory request is invalid.');
    try {
      const items = withStore(store => store.all(MAX_EXPORT_ITEMS + 1));
      const contents = `${JSON.stringify({
        format: 'vyomara-memories',
        version: 1,
        exportedAt: new Date().toISOString(),
        truncated: items.length > MAX_EXPORT_ITEMS,
        items: items.slice(0, MAX_EXPORT_ITEMS),
      }, null, 2)}\n`;
      const options: SaveDialogOptions = {
        title: 'Export all Vyomara memories',
        buttonLabel: 'Export memories',
        defaultPath: `vyomara-memories-${new Date().toISOString().slice(0, 10)}.json`,
        filters: [{ name: 'JSON', extensions: ['json'] }],
      };
      const status = await exportToSelectedFile(contents, async () => {
        const window = context.mainWindow();
        const result = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options);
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

  ipcMain.handle('vyomara:memory-forget', (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Memory request is invalid.');
    if (typeof input !== 'string') throw new Error('Choose a memory to forget.');
    return withStore(store => {
      store.forget(input);
      return list(store);
    });
  });
}
