/**
 * IPC for the Memories panel: the owner's view of everything both twins
 * remember (the owner may open both vaults), forget one item or everything
 * learned today (both cascade to what was derived from it), export every
 * item to a new JSON file, and hide or show a diary entry. Only the main window may ask.
 */
import { dialog, ipcMain, type SaveDialogOptions } from 'electron';
import { exportToSelectedFile } from '../../desktop/session-export.ts';
import { importLegacyMemories } from '../../empire/memory/twin-memory.ts';
import { MemoryItemStore } from '../../storage/memory-items.ts';
import { looksSecret, MAX_MEMORY_CHARS } from '../../storage/memory-store.ts';
import { requireConfig, type MainContext } from '../context.ts';
import { publicErrorMessage } from '../errors.ts';

/** Upper bound on exported items; the file says when it was reached. */
const MAX_EXPORT_ITEMS = 50_000;

/** Items shown in Yaad-khana, newest first. */
const MAX_LISTED = 2_000;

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
  const list = (store: MemoryItemStore) => {
    // Who can read each item comes from the SQL access rule itself, not a copy of it.
    const seenBy = (twin: 'vyom' | 'vyomara') => new Set(store.visibleTo(twin, MAX_LISTED).map(item => item.id));
    const byVyom = seenBy('vyom');
    const byVyomara = seenBy('vyomara');
    return store.all(MAX_LISTED).map(item => ({
    id: item.id,
    text: item.text,
    ...(item.project ? { project: item.project } : {}),
    createdAt: item.learnedAt,
    ...(item.visibility === 'private' && item.owner !== 'shared' ? { vault: item.owner } : {}),
    ...(item.secretFrom && item.secretFrom.length > 0 ? { keptFrom: item.secretFrom } : {}),
    subject: item.subject,
    heardBy: item.heardBy,
    source: item.source,
    pinned: item.pinned,
    visibleTo: [...(byVyom.has(item.id) ? ['vyom' as const] : []), ...(byVyomara.has(item.id) ? ['vyomara' as const] : [])],
    ...(item.kind === 'fact' ? {} : { kind: item.kind }),
    ...(item.hidden ? { hidden: true as const } : {}),
    }));
  };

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

  ipcMain.handle('vyomara:memory-edit', (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Memory request is invalid.');
    const { id, text } = (typeof input === 'object' && input !== null ? input : {}) as { id?: unknown; text?: unknown };
    if (typeof id !== 'string' || typeof text !== 'string') throw new Error('Choose a memory to edit.');
    const clean = text.replace(/\s+/gu, ' ').trim();
    if (clean === '') throw new Error('A memory cannot be empty. Use Forget to remove it.');
    if (clean.length > MAX_MEMORY_CHARS) throw new Error(`Keep a memory under ${MAX_MEMORY_CHARS} characters.`);
    if (looksSecret(clean)) throw new Error('Passwords, keys, and tokens are never remembered.');
    return withStore(store => {
      if (!store.edit(id, clean)) throw new Error('That memory is gone. Reopen Yaad-khana to see what is kept.');
      return list(store);
    });
  });

  ipcMain.handle('vyomara:memory-pin', (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Memory request is invalid.');
    const { id, pinned } = (typeof input === 'object' && input !== null ? input : {}) as { id?: unknown; pinned?: unknown };
    if (typeof id !== 'string' || typeof pinned !== 'boolean') throw new Error('Choose a memory to pin.');
    return withStore(store => {
      store.setPinned(id, pinned);
      return list(store);
    });
  });

  // Diary: the owner may hide an entry (folded away, and no twin recalls it) or show it again.
  ipcMain.handle('vyomara:memory-hide', (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Memory request is invalid.');
    const { id, hidden } = (typeof input === 'object' && input !== null ? input : {}) as { id?: unknown; hidden?: unknown };
    if (typeof id !== 'string' || typeof hidden !== 'boolean') throw new Error('Choose an entry to hide or show.');
    return withStore(store => {
      store.setHidden(id, hidden);
      return list(store);
    });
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
