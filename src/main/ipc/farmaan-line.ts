/**
 * IPC for the farmaan line (ADR-0040, "kai kaam, queue"): a farmaan sent
 * while one runs waits in line (at most five), shown in the Bahi-khata as
 * "line mein" with its place and a cancel button. The renderer starts the
 * head with chat-send `queuedTaskId` once the running request ends; main
 * checks it is the head. Cancelling a waiting farmaan never touches the
 * running one. Only the main window may ask.
 */
import { ipcMain, type WebContents } from 'electron';
import { FarmaanLineFullError, type FarmaanLine, type FarmaanLineEntry } from '../../app/application.ts';
import type { DesktopQueuedFarmaan, DesktopQueueRequest } from '../../desktop/contracts.ts';
import { parseDesktopQueueRequest, parseDesktopSessionId } from '../../desktop/validation.ts';
import { requireConfig, type MainContext } from '../context.ts';

export type QueuedOptions = Omit<DesktopQueueRequest, 'prompt'>;
export type DesktopFarmaanLine = FarmaanLine<QueuedOptions>;

/** The line as the renderer sees it, next first. */
export function lineView(entries: readonly FarmaanLineEntry<QueuedOptions>[]): readonly DesktopQueuedFarmaan[] {
  return entries.map((entry, index) => ({
    id: entry.id,
    prompt: entry.prompt,
    position: index + 1,
    submittedAt: entry.submittedAt,
    ...entry.options,
  }));
}

export function registerFarmaanLineIpc(context: MainContext, line: DesktopFarmaanLine): void {
  const fromMain = (sender: WebContents): boolean => sender === context.mainWindow()?.webContents;
  line.onChange(entries => {
    const window = context.mainWindow();
    if (window && !window.isDestroyed()) window.webContents.send('vyomara:farmaan-line-changed', lineView(entries));
  });

  ipcMain.handle('vyomara:farmaan-line', event => {
    if (!fromMain(event.sender)) throw new Error('Queue request is invalid.');
    return lineView(line.list());
  });

  ipcMain.handle('vyomara:farmaan-queue', (event, input: unknown) => {
    if (!fromMain(event.sender)) throw new Error('Queue request is invalid.');
    const { prompt, ...options } = parseDesktopQueueRequest(input, requireConfig(context).maxInputChars);
    try {
      line.add(prompt, options);
    } catch (error) {
      if (error instanceof FarmaanLineFullError) throw new Error(error.message);
      throw new Error('The farmaan could not join the line.');
    }
    return lineView(line.list());
  });

  ipcMain.handle('vyomara:farmaan-cancel', (event, input: unknown) => {
    if (!fromMain(event.sender)) throw new Error('Queue request is invalid.');
    // Only waiting farmaans are in the line; the running request stops with chat-cancel, never here.
    line.cancel(parseDesktopSessionId(input));
    return lineView(line.list());
  });
}
