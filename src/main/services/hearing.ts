/**
 * Everything the twins hear: the local whisper speech model and server,
 * hands-free listening, tap-to-dictate, and the saved speech-model choice
 * (`voice-preferences.json`). Listening never resumes on launch: it starts
 * only when the owner presses the orb.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { systemPreferences, type BrowserWindow } from 'electron';
import {
  isSpeechModelId,
  LocalSpeechError,
  LocalWhisperRunner,
  resolveWhisperBinary,
  SPEECH_MODEL_IDS,
  SPEECH_MODELS,
  type LocalWhisperEvent,
  type SpeechModelId,
} from '../../engines/stt/local-whisper.ts';
import { LocalWhisperServer, resolveWhisperServer } from '../../engines/stt/whisper-server.ts';

export interface HearingDeps {
  readonly dataFolder: string;
  readonly mainWindow: () => BrowserWindow | undefined;
}

export class Hearing {
  /** Hands-free listening is on. */
  listening = false;
  /** Tap-to-dictate recording into a message box is in progress. */
  dictating = false;
  /** Speech-recognition model in use; "best" handles Hindi, English, and mixed speech. */
  model: SpeechModelId = 'fast';
  /** Keeps the speech model loaded while listening or dictation needs it. */
  readonly server = new LocalWhisperServer();
  readonly #deps: HearingDeps;
  #runner: LocalWhisperRunner | undefined;

  constructor(deps: HearingDeps) {
    this.#deps = deps;
  }

  get #modelDirectory(): string {
    return join(this.#deps.dataFolder, 'speech-models');
  }

  get #preferencePath(): string {
    return join(this.#deps.dataFolder, 'voice-preferences.json');
  }

  runner(): LocalWhisperRunner {
    const binaryPath = resolveWhisperBinary();
    if (this.#runner && this.#runner.model.id !== this.model && !this.#runner.isListening) this.#runner = undefined;
    this.#runner ??= new LocalWhisperRunner({
      modelDirectory: this.#modelDirectory,
      model: this.model,
      ...(binaryPath === undefined ? {} : { binaryPath }),
    });
    return this.#runner;
  }

  async status() {
    const runner = this.runner();
    const models = await Promise.all(SPEECH_MODEL_IDS.map(id => SPEECH_MODELS[id]).map(async model => ({
      id: model.id,
      label: model.label,
      approxMegabytes: model.approxMegabytes,
      ready: await new LocalWhisperRunner({ modelDirectory: this.#modelDirectory, model: model.id }).modelAvailable(),
    })));
    return {
      modelReady: await runner.modelAvailable(),
      runtimeAvailable: resolveWhisperServer() !== undefined,
      listeningEnabled: this.listening,
      model: this.model,
      models,
    };
  }

  emit(event: LocalWhisperEvent): void {
    const window = this.#deps.mainWindow();
    if (window && !window.isDestroyed()) window.webContents.send('vyomara:speech-recognition-event', event);
  }

  /** Restores the chosen speech model (not listening itself). */
  async loadPreference(): Promise<void> {
    let saved: { enabled?: unknown; model?: unknown; chosenWithHinglish?: unknown } = {};
    try {
      const value: unknown = JSON.parse(await readFile(this.#preferencePath, 'utf8'));
      if (typeof value !== 'object' || value === null || !('enabled' in value) || typeof value.enabled !== 'boolean') {
        throw new Error('Saved voice-listening preference is invalid.');
      }
      saved = value as { enabled?: unknown; model?: unknown; chosenWithHinglish?: unknown };
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    }
    if (isSpeechModelId(saved.model)) this.model = saved.model;
    // The Hinglish model hears Hindi and mixed speech far better (and ~5x faster)
    // than the others: use it whenever it is installed, unless the owner picked
    // it away after it was installed.
    const hinglish = new LocalWhisperRunner({ modelDirectory: this.#modelDirectory, model: 'hinglish' });
    if (saved.model !== 'hinglish' && saved.chosenWithHinglish !== true && await hinglish.modelAvailable().catch(() => false)) this.model = 'hinglish';
    else if (!isSpeechModelId(saved.model)) {
      // No choice saved yet: prefer the multilingual model when it is installed.
      const best = new LocalWhisperRunner({ modelDirectory: this.#modelDirectory, model: 'best' });
      if (await best.modelAvailable().catch(() => false)) this.model = 'best';
    }
  }

  async savePreference(): Promise<void> {
    await mkdir(this.#deps.dataFolder, { recursive: true, mode: 0o700 });
    const temporaryPath = `${this.#preferencePath}.tmp`;
    // Remember whether this choice was made with the Hinglish model available, so it is not switched back automatically.
    const chosenWithHinglish = await new LocalWhisperRunner({ modelDirectory: this.#modelDirectory, model: 'hinglish' }).modelAvailable().catch(() => false);
    await writeFile(temporaryPath, JSON.stringify({ enabled: this.listening, model: this.model, chosenWithHinglish }), { encoding: 'utf8', mode: 0o600 });
    await rename(temporaryPath, this.#preferencePath);
  }

  /** Check the model, runtime, and microphone, then make sure the speech server is running. */
  async ensureServer(): Promise<void> {
    const runner = this.runner();
    if (!await runner.modelAvailable()) throw new LocalSpeechError('Download the selected speech model (Models panel → Voice) first.');
    if (!resolveWhisperServer()) throw new LocalSpeechError('Install the local whisper.cpp runtime with `brew install whisper.cpp`, then restart Vyomara.');
    const microphoneStatus = systemPreferences.getMediaAccessStatus('microphone');
    const microphoneGranted = microphoneStatus === 'granted' ||
      (microphoneStatus === 'not-determined' && await systemPreferences.askForMediaAccess('microphone'));
    if (!microphoneGranted) {
      throw new LocalSpeechError(
        microphoneStatus === 'denied' || microphoneStatus === 'restricted'
          ? 'Microphone access is blocked. Enable it for Vyomara in System Settings > Privacy & Security > Microphone, then restart Vyomara.'
          : 'Microphone access was not granted. Allow it in the macOS prompt to use voice.',
      );
    }
    // VAD removes hallucinated words from noise; without it (download failed), voice still works.
    await this.server.start(runner.modelPath, runner.model.language, undefined, await runner.ensureVadModel());
  }

  /** Stop the speech server when neither hands-free listening nor dictation needs it. */
  release(): void {
    if (!this.listening && !this.dictating) this.server.stop();
  }

  async selectModel(model: SpeechModelId): Promise<void> {
    if (model === this.model) return;
    this.model = model;
    this.#runner = undefined;
    const runner = this.runner();
    if (this.listening) {
      if (await runner.modelAvailable()) {
        await this.server.start(runner.modelPath, runner.model.language, undefined, await runner.ensureVadModel());
      } else {
        this.listening = false;
        this.server.stop();
        this.emit({ type: 'stopped' });
      }
    }
    await this.savePreference();
  }

  /** "Best" (hi) tries auto-detect first so English stays English, then Hindi; "fast" (en) keeps its language. */
  transcribe(audio: Uint8Array): Promise<string> {
    const languages = this.runner().model.language === 'hi' ? ['auto', 'hi'] : [];
    return this.server.transcribe(audio, languages);
  }

  stop(): void {
    this.server.stop();
    void this.#runner?.stop();
  }
}
