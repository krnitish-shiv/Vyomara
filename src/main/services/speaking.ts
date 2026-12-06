/**
 * Everything the twins say aloud: the voice engine (Maya 2, else Kokoro, else
 * macOS `say`), playback in the app window, one speaker at a time, the live
 * reply read while the model is still writing it, and the self-echo guard.
 *
 * Synthesized speech plays in the app window, not through afplay: the
 * microphone's echo canceller then knows what the speakers are playing, so
 * the owner can talk over the twin to interrupt (barge-in). If the window
 * cannot play it, afplay plays the file, so a reply is never silent.
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, rm } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { MacSpeechRunner, type PreparedSpeech } from '../../engines/tts/mac-speech.ts';
import { MAYA_ENGINE, NaturalVoice } from '../../engines/tts/natural-voice.ts';
import { SelfEchoGuard } from '../../voice/self-echo.ts';
import { ClauseStream } from '../../voice/shared/clause-stream.ts';
import { SpeechQueue } from '../../voice/speech-queue.ts';

type PlayStatus = 'completed' | 'cancelled' | 'failed';
const PLAYBACK_TIMEOUT_MS = 180_000;

/** The spoken reply being read while the model is still writing it (voice requests). */
export interface LiveSpeech {
  readonly requestId: string;
  readonly clauses: ClauseStream;
  readonly queue: SpeechQueue<PreparedSpeech>;
  /** Something was already said for this reply (text or an acknowledgement). */
  spoke: boolean;
  /** When the last line was queued, for spacing progress updates. */
  lastSpokenAt: number;
}

export interface SpeakingDeps {
  readonly dataFolder: string;
  readonly mainWindow: () => BrowserWindow | undefined;
  /** The active twin's grammatical gender (picks the voice). */
  readonly gender: () => 'male' | 'female';
}

export class Speaking {
  /** Maya 2 (much clearer Hindi) once set up with `pnpm setup:maya`; otherwise Kokoro. */
  readonly voice: NaturalVoice;
  readonly runner: MacSpeechRunner;
  /** Drops transcripts that are only the twin's own words coming back through the microphone. */
  readonly echo = new SelfEchoGuard();
  live: LiveSpeech | undefined;
  readonly #deps: SpeakingDeps;
  readonly #waiters = new Map<number, (status: PlayStatus) => void>();
  #sequence = 0;
  /** One speaker at a time: clauses of a live reply and one-off lines take turns. */
  #turn: Promise<unknown> = Promise.resolve();
  /** Fixed lines synthesized once ("Haan, ek second."), by "gender:text" → audio file. */
  readonly #cache = new Map<string, string>();

  constructor(deps: SpeakingDeps) {
    this.#deps = deps;
    const maya = new NaturalVoice(join(deps.dataFolder, 'maya-voice'), MAYA_ENGINE);
    this.voice = maya.ready ? maya : new NaturalVoice(join(deps.dataFolder, 'natural-voice'));
    this.runner = new MacSpeechRunner(undefined, undefined, this.voice);
    this.runner.setFilePlayer(file => this.#playInWindow(file));
  }

  /** The renderer reports how a clip it was asked to play ended. */
  audioDone(id: number, status: PlayStatus): void {
    this.#waiters.get(id)?.(status);
  }

  inTurn<T>(speak: () => Promise<T>): Promise<T> {
    const run = this.#turn.then(speak, speak);
    this.#turn = run.catch(() => undefined);
    return run;
  }

  /** Says one line now (after whoever is speaking), noting it for the echo guard. */
  /** Says one line in the active twin's voice, or in `gender`'s voice when given (onboarding: both twins speak). */
  async say(text: unknown, gender: 'male' | 'female' = this.#deps.gender()): Promise<unknown> {
    if (typeof text === 'string') this.echo.noteSpoken(text);
    try {
      return await this.inTurn(() => this.runner.speak(text, gender));
    } finally {
      this.echo.noteEnded();
    }
  }

  startLive(requestId: string): LiveSpeech {
    void this.live?.queue.cancel();
    const gender = this.#deps.gender();
    const live: LiveSpeech = {
      requestId,
      spoke: false,
      lastSpokenAt: 0,
      clauses: new ClauseStream(),
      queue: new SpeechQueue<PreparedSpeech>({
        prepare: text => this.#prepare(text, gender),
        play: prepared => this.inTurn(() => this.runner.play(prepared)),
        discard: prepared => this.runner.discard(prepared),
      }, speaking => {
        if (!speaking) this.echo.noteEnded();
        const window = this.#deps.mainWindow();
        if (window && !window.isDestroyed()) window.webContents.send('vyomara:live-speech', { requestId, speaking });
      }),
    };
    this.live = live;
    return live;
  }

  finishLive(live: LiveSpeech): void {
    for (const clause of live.clauses.end()) {
      this.echo.noteSpoken(clause);
      live.queue.enqueue(clause);
    }
    void live.queue.close().finally(() => {
      if (this.live === live) this.live = undefined;
    });
  }

  /** Stops whatever is being said; true if anything was. */
  stop(): boolean {
    const live = this.live;
    if (live) void live.queue.cancel();
    return this.runner.stop() || live !== undefined;
  }

  /** Resolves when the live reply for `requestId` has been spoken (at once if none). */
  async liveDone(requestId: unknown): Promise<void> {
    const live = this.live;
    if (live && live.requestId === requestId) await live.queue.close();
  }

  /**
   * Synthesizes fixed lines once, so saying them later costs a file copy
   * instead of ~0.8 s of synthesis (the spoken acknowledgement must start
   * within a second). Best effort: a line that fails is synthesized live.
   */
  async warmLines(lines: readonly string[]): Promise<void> {
    if (!this.voice.ready) return;
    const folder = join(this.#deps.dataFolder, 'speech-cache');
    // Last launch's files are stale (names are random per launch).
    await rm(folder, { recursive: true, force: true });
    await mkdir(folder, { recursive: true, mode: 0o700 });
    for (const gender of ['female', 'male'] as const) {
      for (const text of lines) {
        const prepared = await this.runner.prepare(text, gender).catch(() => undefined);
        if (prepared?.kind !== 'file') continue;
        const kept = join(folder, `${gender}-${randomUUID()}${extname(prepared.file)}`);
        await rename(prepared.file, kept).then(() => this.#cache.set(`${gender}:${text}`, kept)).catch(() => undefined);
      }
    }
  }

  /** A copy of a cached line (play deletes what it plays), or a fresh synthesis. */
  async #prepare(text: string, gender: 'male' | 'female'): Promise<PreparedSpeech | undefined> {
    const cached = this.#cache.get(`${gender}:${text}`);
    if (cached) {
      const copy = `${cached}.${randomUUID()}${extname(cached)}`;
      const copied = await copyFile(cached, copy).then(() => true, () => false);
      if (copied) return { kind: 'file', file: copy };
    }
    return this.runner.prepare(text, gender);
  }

  #playInWindow(file: string): { done: Promise<{ status: 'completed' | 'cancelled' }>; stop: () => void } | undefined {
    const window = this.#deps.mainWindow();
    if (!window || window.isDestroyed()) return undefined;
    const id = this.#sequence += 1;
    let settle!: (result: { status: 'completed' | 'cancelled' }) => void;
    const done = new Promise<{ status: 'completed' | 'cancelled' }>(resolve => { settle = resolve; });
    const timeout = setTimeout(() => this.#waiters.get(id)?.('completed'), PLAYBACK_TIMEOUT_MS);
    this.#waiters.set(id, status => {
      this.#waiters.delete(id);
      clearTimeout(timeout);
      if (status !== 'failed') {
        settle({ status });
        return;
      }
      // The window could not play it: afplay instead.
      const child = spawn('/usr/bin/afplay', [file], { stdio: 'ignore', shell: false });
      child.once('error', () => settle({ status: 'completed' }));
      child.once('close', () => settle({ status: 'completed' }));
    });
    void readFile(file)
      .then(bytes => {
        if (window.isDestroyed()) this.#waiters.get(id)?.('failed');
        else window.webContents.send('vyomara:audio-play', { id, bytes });
      })
      .catch(() => this.#waiters.get(id)?.('failed'));
    return {
      done,
      stop: () => {
        if (!window.isDestroyed()) window.webContents.send('vyomara:audio-stop', { id });
        this.#waiters.get(id)?.('cancelled');
      },
    };
  }
}
