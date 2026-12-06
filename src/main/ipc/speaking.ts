/** IPC for speaking: say a line, stop, wait for the live reply, and playback results from the window. */
import { ipcMain } from 'electron';
import { PERSONAS } from '../../core/persona.ts';
import type { MainContext } from '../context.ts';
import { publicErrorMessage } from '../errors.ts';
import type { Speaking } from '../services/speaking.ts';

/**
 * `textOnly`: true in Deep work (spec §9.2: no TTS, replies in text), so lines are not spoken and the big model keeps the memory.
 */
export function registerSpeakingIpc(context: MainContext, speaking: Speaking, textOnly: () => boolean = () => false): void {
  ipcMain.on('vyomara:audio-done', (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) return;
    if (typeof input !== 'object' || input === null) return;
    const { id, status } = input as { id?: unknown; status?: unknown };
    if (typeof id !== 'number') return;
    speaking.audioDone(id, status === 'failed' ? 'failed' : status === 'cancelled' ? 'cancelled' : 'completed');
  });

  ipcMain.handle('vyomara:speech-speak', async (_event, input: unknown, twin: unknown) => {
    // The renderer stops recording while the twin speaks, so the reply is not heard as a command.
    if (textOnly()) return { status: 'completed' };
    try {
      return await speaking.say(input, twin === 'vyom' || twin === 'vyomara' ? PERSONAS[twin].gender : undefined);
    } catch (error) {
      throw new Error(publicErrorMessage(error));
    }
  });

  ipcMain.handle('vyomara:speech-stop', () => speaking.stop());

  /** Resolves when the live spoken reply for this request has finished (or at once if none). */
  ipcMain.handle('vyomara:live-speech-done', async (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Speech request is invalid.');
    await speaking.liveDone(input);
  });
}
