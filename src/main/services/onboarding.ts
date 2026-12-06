/**
 * Whether the first-run introduction (code-organisation §5.3, onboarding) was
 * finished or skipped, kept in `onboarding.json` in the app's user data. A
 * missing or unreadable file means "not yet", so the twins introduce
 * themselves once more rather than never.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export class OnboardingStore {
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  async done(): Promise<boolean> {
    try {
      const value: unknown = JSON.parse(await readFile(this.#path, 'utf8'));
      return typeof value === 'object' && value !== null && typeof (value as { finishedAt?: unknown }).finishedAt === 'string';
    } catch {
      return false;
    }
  }

  async finish(now = new Date()): Promise<void> {
    await mkdir(dirname(this.#path), { recursive: true });
    await writeFile(this.#path, `${JSON.stringify({ finishedAt: now.toISOString() })}\n`, { mode: 0o600 });
  }
}
