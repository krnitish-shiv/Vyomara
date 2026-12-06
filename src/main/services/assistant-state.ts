/**
 * Which twin is answering and each twin's owner-written character, kept in
 * `assistant.json` in the app's data folder (written atomically, mode 600).
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { DEFAULT_PERSONA, isPersonaId, type PersonaId } from '../../core/persona.ts';

export const MAX_CHARACTER_CHARS = 500;

export function sanitizeCharacter(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/gu, ' ').trim().slice(0, MAX_CHARACTER_CHARS);
  return text === '' ? undefined : text;
}

export class AssistantState {
  persona: PersonaId = DEFAULT_PERSONA;
  characters: Partial<Record<PersonaId, string>> = {};
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  /** The character the owner wrote for the active twin, if any. */
  get character(): string | undefined {
    return this.characters[this.persona];
  }

  async load(): Promise<void> {
    try {
      const value: unknown = JSON.parse(await readFile(this.#path, 'utf8'));
      const record = typeof value === 'object' && value !== null
        ? (value as { persona?: unknown; characters?: unknown })
        : {};
      const stored: Partial<Record<PersonaId, string>> = {};
      if (typeof record.characters === 'object' && record.characters !== null) {
        for (const [key, text] of Object.entries(record.characters)) {
          const clean = sanitizeCharacter(text);
          if (isPersonaId(key) && clean !== undefined) stored[key] = clean;
        }
      }
      this.persona = isPersonaId(record.persona) ? record.persona : DEFAULT_PERSONA;
      this.characters = stored;
    } catch {
      this.persona = DEFAULT_PERSONA;
      this.characters = {};
    }
  }

  async save(): Promise<void> {
    await mkdir(dirname(this.#path), { recursive: true, mode: 0o700 });
    const temporaryPath = `${this.#path}.tmp`;
    await writeFile(temporaryPath, JSON.stringify({ persona: this.persona, characters: this.characters }), { encoding: 'utf8', mode: 0o600 });
    await rename(temporaryPath, this.#path);
  }
}
