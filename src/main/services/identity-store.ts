/**
 * The owner's edits to each twin's identity card (spec §3.1), kept in
 * `<dataFolder>/twins/<id>.json` (written atomically, mode 600). Requests read
 * the same file through `loadIdentity`, so a saved card is used from the next
 * turn. The model can never reach this store; only the editor panel can.
 */
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  defaultIdentity,
  isIdentityCard,
  loadIdentity,
  renderIdentity,
  type IdentityCard,
} from '../../empire/twins/index.ts';
import type { TwinId } from '../../storage/memory-items.ts';

export interface IdentityView {
  readonly card: IdentityCard;
  /** True when the owner's edited copy is in use (Reset brings back the default). */
  readonly edited: boolean;
  /** The card as the twin reads it each turn. */
  readonly preview: string;
}

export function isTwinId(value: unknown): value is TwinId {
  return value === 'vyom' || value === 'vyomara';
}

const MAX_LIST = 10;
const MAX_TEXT = 200;

/**
 * A field-level reason the card cannot be saved, in words the owner can act
 * on, or undefined when it is fine. `isIdentityCard` stays the final gate.
 */
export function identityProblem(value: unknown, id: TwinId): string | undefined {
  if (typeof value !== 'object' || value === null) return 'The identity card is missing.';
  const card = value as Record<string, unknown>;
  const text = (field: unknown, label: string, max = MAX_TEXT): string | undefined =>
    typeof field !== 'string' || field.trim() === ''
      ? `${label} cannot be empty.`
      : field.length > max ? `Keep ${label.toLowerCase()} under ${max} characters.` : undefined;
  const list = (field: unknown, label: string): string | undefined => {
    if (!Array.isArray(field)) return `${label} must be a list.`;
    if (field.length > MAX_LIST) return `${label}: at most ${MAX_LIST} lines.`;
    for (const item of field) {
      const problem = text(item, `A line in ${label.toLowerCase()}`);
      if (problem) return problem;
    }
    return undefined;
  };
  const style = (typeof card.speechStyle === 'object' && card.speechStyle !== null ? card.speechStyle : {}) as Record<string, unknown>;
  const tastes = typeof card.tastes === 'object' && card.tastes !== null ? Object.entries(card.tastes) : undefined;
  const fewShot = card.fewShot;
  const problem = (card.id === id ? undefined : 'This card belongs to the other twin.')
    ?? text(card.ageFeel, 'Age feel', 40)
    ?? list(card.backstoryAnchors, 'Backstory anchors')
    ?? list(card.coreValues, 'Values')
    ?? list(card.strengths, 'Strengths')
    ?? (tastes === undefined || Array.isArray(card.tastes) ? 'Tastes must be named lines.' : undefined)
    ?? ((tastes?.length ?? 0) > MAX_LIST ? `Tastes: at most ${MAX_LIST} lines.` : undefined)
    ?? tastes?.map(([kind, items]) => text(kind, 'A taste name', 40) ?? list(items, `Tastes (${kind})`)).find(Boolean)
    ?? list(style.markers, 'Speech markers')
    ?? text(style.sentenceLength, 'Sentence length', 40)
    ?? (Array.isArray(fewShot) ? undefined : 'Example exchanges must be a list.')
    ?? (Array.isArray(fewShot) && fewShot.length > MAX_LIST ? `Example exchanges: at most ${MAX_LIST}.` : undefined)
    ?? (Array.isArray(fewShot)
      ? fewShot.map(shot => {
        const pair = (typeof shot === 'object' && shot !== null ? shot : {}) as { user?: unknown; twin?: unknown };
        return text(pair.user, 'The owner line of an example') ?? text(pair.twin, 'The twin line of an example');
      }).find(Boolean)
      : undefined);
  if (problem) return problem;
  return isIdentityCard(composeCard(id, value as IdentityCard), id) ? undefined : 'The identity card is incomplete.';
}

/**
 * The card to keep: who the twin is (id, name, gender, voice) and the honesty
 * rails (`speechStyle.never`) always come from the default card; the editor
 * shapes personality, not those.
 */
function composeCard(id: TwinId, input: IdentityCard): IdentityCard {
  const base = defaultIdentity(id);
  const trimmed = (lines: readonly string[]) => lines.map(line => line.trim());
  return {
    id: base.id,
    name: base.name,
    gender: base.gender,
    ageFeel: input.ageFeel.trim(),
    voice: base.voice,
    backstoryAnchors: trimmed(input.backstoryAnchors),
    coreValues: trimmed(input.coreValues),
    tastes: Object.fromEntries(Object.entries(input.tastes).map(([kind, items]) => [kind.trim(), trimmed(items)])),
    strengths: trimmed(input.strengths),
    speechStyle: {
      markers: trimmed(input.speechStyle.markers),
      sentenceLength: input.speechStyle.sentenceLength.trim(),
      never: base.speechStyle.never,
    },
    fewShot: input.fewShot.map(shot => ({ user: shot.user.trim(), twin: shot.twin.trim() })),
  };
}

export class IdentityStore {
  readonly #dataFolder: string;

  constructor(dataFolder: string) {
    this.#dataFolder = dataFolder;
  }

  #path(id: TwinId): string {
    return join(this.#dataFolder, 'twins', `${id}.json`);
  }

  async #edited(id: TwinId): Promise<boolean> {
    try {
      return (await stat(this.#path(id))).isFile() && loadIdentity(id, this.#dataFolder) !== defaultIdentity(id);
    } catch {
      return false;
    }
  }

  /** The card in use: the owner's valid edited copy, else the default. */
  async get(id: TwinId): Promise<IdentityView> {
    const card = loadIdentity(id, this.#dataFolder);
    return { card, edited: await this.#edited(id), preview: renderIdentity(card) };
  }

  /** Validate and save the owner's card (see `composeCard` for what stays fixed). */
  async save(id: TwinId, value: unknown): Promise<IdentityView> {
    const problem = identityProblem(value, id);
    if (problem) throw new Error(problem);
    const card = composeCard(id, value as IdentityCard);
    const path = this.#path(id);
    await mkdir(join(this.#dataFolder, 'twins'), { recursive: true, mode: 0o700 });
    const temporaryPath = `${path}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(card, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await rename(temporaryPath, path);
    return this.get(id);
  }

  /** Drop the owner's edited copy; the default card is used again. */
  async reset(id: TwinId): Promise<IdentityView> {
    await rm(this.#path(id), { force: true });
    return this.get(id);
  }

  /** The text a draft card would render to, for the editor's live preview. */
  preview(id: TwinId, value: unknown): { readonly preview?: string; readonly problem?: string } {
    const problem = identityProblem(value, id);
    if (problem) return { problem };
    return { preview: renderIdentity(composeCard(id, value as IdentityCard)) };
  }
}
