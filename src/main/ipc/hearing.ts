/** IPC for hearing: speech setup status, model choice and download, listening on/off, dictation, transcribe. */
import { ipcMain } from 'electron';
import { isSpeechModelId } from '../../engines/stt/local-whisper.ts';
import type { MainContext } from '../context.ts';
import { publicErrorMessage } from '../errors.ts';
import type { Hearing } from '../services/hearing.ts';
import type { Speaking } from '../services/speaking.ts';

export function registerHearingIpc(context: MainContext, hearing: Hearing, speaking: Speaking): void {
  ipcMain.handle('vyomara:speech-setup-status', () => hearing.status());

  ipcMain.handle('vyomara:speech-model-select', async (_event, input: unknown) => {
    if (!isSpeechModelId(input)) throw new Error('Choose a known speech model.');
    await hearing.selectModel(input);
    return hearing.status();
  });

  ipcMain.handle('vyomara:speech-model-download', async () => {
    if (hearing.listening) throw new Error('Turn voice listening off before downloading the speech model.');
    try {
      await hearing.runner().downloadModel(event => hearing.emit(event));
    } catch (error) {
      console.error(JSON.stringify({
        event: 'speech.model-download-failed',
        message: error instanceof Error ? error.message : 'Unknown native speech startup error.',
      }));
      throw new Error(publicErrorMessage(error));
    }
  });

  ipcMain.handle('vyomara:speech-listening-set', async (_event, input: unknown) => {
    if (typeof input !== 'boolean') throw new Error('Voice listening must be explicitly enabled or disabled.');
    if (input) {
      try {
        // The renderer records phrases; the server keeps the model loaded to transcribe them.
        await hearing.ensureServer();
        hearing.listening = true;
        await hearing.savePreference();
        hearing.emit({ type: 'listening' });
      } catch (error) {
        hearing.listening = false;
        hearing.release();
        throw new Error(publicErrorMessage(error));
      }
    } else {
      hearing.listening = false;
      hearing.release();
      speaking.runner.stop();
      await hearing.savePreference();
      hearing.emit({ type: 'stopped' });
    }
    return hearing.status();
  });

  /** Tap-to-dictate: record into the message box, independent of hands-free listening. */
  ipcMain.handle('vyomara:speech-dictation', async (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Speech request is invalid.');
    if (typeof input !== 'boolean') throw new Error('Dictation must be explicitly started or stopped.');
    if (input) {
      try {
        hearing.dictating = true;
        await hearing.ensureServer();
      } catch (error) {
        hearing.dictating = false;
        hearing.release();
        throw new Error(publicErrorMessage(error));
      }
    } else {
      hearing.dictating = false;
      hearing.release();
    }
  });

  ipcMain.handle('vyomara:speech-transcribe', async (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Speech request is invalid.');
    if (!hearing.listening && !hearing.dictating) throw new Error('The microphone is off.');
    if (!(input instanceof Uint8Array)) throw new Error('Recorded audio is invalid.');
    try {
      const text = await hearing.transcribe(input);
      // The twin's own voice coming back through the microphone is never taken as a request.
      if (text && speaking.echo.isEcho(text)) {
        console.error(JSON.stringify({ event: 'speech.self-echo-dropped', chars: text.length }));
        return '';
      }
      return text;
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : 'The phrase could not be transcribed.');
    }
  });
}
