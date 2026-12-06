/**
 * The image engine (spec §9.1, §9.2 "Image job"): `mflux` (FLUX schnell on
 * MLX, Apple Silicon) run as a program, never a shell. Pictures take 6–12 GB,
 * so each one is an exclusive job: one at a time, the talker unloaded first
 * (`before`) and brought back after (`after`). Off unless VYOM_IMAGE_ENGINE=mflux.
 */
import { execFile } from 'node:child_process';
import type { ImageEnginePort, ImageRequest } from '../core/image.ts';

export type RunImageProgram = (file: string, args: readonly string[], signal: AbortSignal) => Promise<void>;

const runProgram: RunImageProgram = (file, args, signal) => new Promise((resolve, reject) => {
  const child = execFile(file, [...args], { timeout: 10 * 60_000, maxBuffer: 4 * 1024 * 1024 }, error => (error ? reject(error) : resolve()));
  signal.addEventListener('abort', () => child.kill('SIGTERM'), { once: true });
});

export class MfluxImageEngine implements ImageEnginePort {
  readonly name = 'mflux';
  readonly #run: RunImageProgram;
  readonly #model: string;

  constructor(options: { readonly model?: string; readonly run?: RunImageProgram } = {}) {
    this.#model = options.model ?? 'schnell';
    this.#run = options.run ?? runProgram;
  }

  generate(request: ImageRequest, signal: AbortSignal): Promise<void> {
    return this.#run('mflux-generate', [
      '--model', this.#model, '--prompt', request.prompt, '--steps', this.#model === 'schnell' ? '4' : '20',
      '--width', String(request.width), '--height', String(request.height), '--quantize', '4', '--output', request.output,
    ], signal);
  }
}

/** Runs image jobs one at a time, freeing memory before each and restoring it after. */
export class ExclusiveImageJobs implements ImageEnginePort {
  readonly name: string;
  readonly #engine: ImageEnginePort;
  readonly #before: () => Promise<void>;
  readonly #after: () => Promise<void>;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(engine: ImageEnginePort, hooks: { readonly before?: () => Promise<void>; readonly after?: () => Promise<void> } = {}) {
    this.name = engine.name;
    this.#engine = engine;
    this.#before = hooks.before ?? (async () => undefined);
    this.#after = hooks.after ?? (async () => undefined);
  }

  generate(request: ImageRequest, signal: AbortSignal): Promise<void> {
    const job = this.#queue.catch(() => undefined).then(async () => {
      await this.#before().catch(() => undefined);
      try {
        await this.#engine.generate(request, signal);
      } finally {
        await this.#after().catch(() => undefined);
      }
    });
    this.#queue = job;
    return job;
  }
}
