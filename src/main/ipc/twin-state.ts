/**
 * IPC for each twin's living state: the mood indicator (words and cause,
 * never numbers; spec §5, §11) and the evolving self with its changelog
 * (spec §3.2: view, edit, revert). Only the main window may ask; edits wait
 * while a request runs, so a turn never sees half a change.
 */
import { ipcMain } from 'electron';
import { withTwinState } from '../../app/twin-state.ts';
import type { DesktopMoodView, DesktopSelfView } from '../../desktop/contracts.ts';
import { EVENT_LABELS, MAX_SELF_CHARS, SelfChangeError, type EvolvingSelf, type TwinMood } from '../../empire/twins/index.ts';
import type { TwinId } from '../../storage/memory-items.ts';
import { requireConfig, type MainContext } from '../context.ts';
import { isTwinId } from '../services/identity-store.ts';

function moodView(mood: TwinMood, twin: TwinId): DesktopMoodView {
  const view = mood.view(twin);
  return {
    twin,
    label: view.ownerLabel,
    ...(view.cause && view.causeEvent ? { cause: EVENT_LABELS[view.causeEvent].toLowerCase() } : {}),
    ...(view.causeAt ? { causeAt: view.causeAt } : {}),
    recent: view.recent.map(entry => ({ label: EVENT_LABELS[entry.event], at: entry.at })),
  };
}

function selfView(self: EvolvingSelf, twin: TwinId): DesktopSelfView {
  const view = self.view(twin);
  return {
    twin,
    text: view.text,
    isDefault: view.isDefault,
    maxChars: MAX_SELF_CHARS,
    changes: view.changes.map(change => ({
      id: change.id,
      at: change.at,
      by: change.by,
      summary: change.summary,
      before: change.before,
      after: change.after,
      reverted: change.revertedBy !== undefined,
    })),
  };
}

export function registerTwinStateIpc(context: MainContext): void {
  const fromMainWindow = (sender: Electron.WebContents): void => {
    if (sender !== context.mainWindow()?.webContents) throw new Error('Twin state request is invalid.');
  };
  const twin = (value: unknown): TwinId => {
    if (!isTwinId(value)) throw new Error('Choose Vyom or Vyomara.');
    return value;
  };
  const directory = (): string => requireConfig(context).dataDirectory;
  /** Only SelfChangeError messages are written for the owner; anything else gets a safe line. */
  const safely = <T>(use: () => T): T => {
    try {
      return use();
    } catch (error) {
      if (error instanceof SelfChangeError) throw new Error(error.message);
      throw new Error('The twin’s state could not be read or saved.');
    }
  };

  ipcMain.handle('vyomara:mood-get', (event, id: unknown) => {
    fromMainWindow(event.sender);
    const twinId = twin(id);
    return safely(() => withTwinState(directory(), ({ mood }) => moodView(mood, twinId)));
  });

  ipcMain.handle('vyomara:self-get', (event, id: unknown) => {
    fromMainWindow(event.sender);
    const twinId = twin(id);
    return safely(() => withTwinState(directory(), ({ self }) => selfView(self, twinId)));
  });

  ipcMain.handle('vyomara:self-save', (event, input: unknown) => {
    fromMainWindow(event.sender);
    const record = typeof input === 'object' && input !== null ? (input as { id?: unknown; text?: unknown }) : {};
    const twinId = twin(record.id);
    if (typeof record.text !== 'string') throw new Error('Write the self note first.');
    const text = record.text;
    if (context.busy()) throw new Error('Wait for the current task to finish before changing the self note.');
    return safely(() => withTwinState(directory(), ({ self }) => {
      self.ownerEdit(twinId, text);
      return selfView(self, twinId);
    }));
  });

  ipcMain.handle('vyomara:self-revert', (event, input: unknown) => {
    fromMainWindow(event.sender);
    const record = typeof input === 'object' && input !== null ? (input as { id?: unknown; changeId?: unknown }) : {};
    const twinId = twin(record.id);
    if (typeof record.changeId !== 'string' || record.changeId.length > 64) throw new Error('Choose a change to revert.');
    const changeId = record.changeId;
    if (context.busy()) throw new Error('Wait for the current task to finish before reverting the self note.');
    return safely(() => withTwinState(directory(), ({ self }) => {
      self.revert(twinId, changeId);
      return selfView(self, twinId);
    }));
  });
}
