/**
 * Runs one program with an argument array (never a shell), optional stdin,
 * a timeout, an AbortSignal, and a cap on what it may print.
 */
import { spawn } from 'node:child_process';

export interface ProcessResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
  /** stdout was longer than `maxBytes` and was cut. */
  readonly truncated: boolean;
}

export interface ProcessOptions {
  readonly timeoutMs: number;
  readonly maxBytes: number;
  readonly stdin?: string;
}

export type RunProcess = (file: string, args: readonly string[], signal: AbortSignal, options: ProcessOptions) => Promise<ProcessResult>;

export const runProcess: RunProcess = (file, args, signal, options) => new Promise((resolve, reject) => {
  if (signal.aborted) {
    reject(new Error('Cancelled.'));
    return;
  }
  const child = spawn(file, [...args], { shell: false, stdio: [options.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  let truncated = false;
  let settled = false;
  const finish = (action: () => void): void => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
    action();
  };
  const timer = setTimeout(() => {
    child.kill('SIGKILL');
    finish(() => reject(new Error('timed out')));
  }, options.timeoutMs);
  const onAbort = (): void => {
    child.kill('SIGTERM');
    finish(() => reject(new Error('Cancelled.')));
  };
  signal.addEventListener('abort', onAbort, { once: true });
  child.stdout?.on('data', chunk => {
    if (stdout.length >= options.maxBytes) {
      truncated = true;
      return;
    }
    stdout += String(chunk);
    if (stdout.length > options.maxBytes) {
      stdout = stdout.slice(0, options.maxBytes);
      truncated = true;
    }
  });
  child.stderr?.on('data', chunk => {
    if (stderr.length < 2_000) stderr += String(chunk).slice(0, 2_000 - stderr.length);
  });
  child.once('error', error => finish(() => reject(error)));
  child.once('close', code => finish(() => resolve({ code, stdout, stderr, truncated })));
  if (options.stdin !== undefined && child.stdin) child.stdin.end(options.stdin);
});
