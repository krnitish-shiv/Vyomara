/**
 * One twin's view of the shared memory table, behind the same port the agent
 * and the remember tool already use. Reads go through the SQL access rule, so
 * the twin never sees the other twin's vault or anything kept from it. A fact
 * the owner says "sirf tumhe" or "Vyom ko mat batana" goes to this twin's
 * private vault, kept from the other twin; any other fact is shared.
 */
import { resolve } from 'node:path';
import { looksSecret, MAX_MEMORY_CHARS, MemoryStore, type MemoryEntry, type MemoryPort } from '../../storage/memory-store.ts';
import { MemoryItemStore, type MemoryItem, type TwinId } from '../../storage/memory-items.ts';
import { resolveDate } from './dates.ts';
import { retrieve, RETRIEVAL_BUDGET_CHARS } from './retrieve.ts';
import { secretFrom } from './secrets.ts';
import { SECRET_LIMIT_NOTE } from '../governance/crisis.ts';

/** Meta flag: the owner has been told once that a secret never overrides safety (spec §11). */
const SECRET_LIMIT_TOLD = 'secret-limit-told';

const LEGACY_IMPORTED = 'legacy-memories-imported';

/** What the model sees when it tries to remember in an incognito conversation. */
export const INCOGNITO_REFUSAL = 'Incognito is on: nothing is remembered in this conversation.';

/**
 * Labels what the twin recalls when it is not a plain fact: invented daily life
 * (spec §4.5: never stated as a fact about the owner's world) and its own diary.
 */
export function recalledText(item: Pick<MemoryItem, 'kind' | 'text' | 'owner'>): string {
  const whose = item.owner === 'vyom' ? 'Vyom' : item.owner === 'vyomara' ? 'Vyomara' : 'a twin';
  if (item.kind === 'fiction') return `Imagined daily life of ${whose} (made up, not a fact about the owner): ${item.text}`;
  if (item.kind === 'diary') return `From ${whose}'s diary: ${item.text}`;
  return item.text;
}

function toEntry(item: MemoryItem): MemoryEntry {
  return { id: item.id, text: recalledText(item), ...(item.project ? { project: item.project } : {}), createdAt: item.learnedAt };
}

/** Imports the old memories.json once as shared facts about the owner. The old file is left as it is. */
export function importLegacyMemories(store: MemoryItemStore, dataDirectory: string): number {
  if (store.getMeta(LEGACY_IMPORTED)) return 0;
  const legacy = new MemoryStore(dataDirectory).list();
  for (const entry of legacy) {
    store.add({
      kind: 'fact', owner: 'shared', subject: 'user', visibility: 'household', heardBy: ['vyom', 'vyomara'],
      source: 'user_said', text: entry.text, importance: 7, ...(entry.project ? { project: entry.project } : {}),
    });
  }
  store.setMeta(LEGACY_IMPORTED, new Date().toISOString());
  return legacy.length;
}

export interface TwinMemoryOptions {
  /** Incognito: read only. */
  readonly readOnly?: boolean;
  /** The request's embedding (knowledge index); absent = FTS-only retrieval. */
  readonly queryVector?: { readonly vector: Float32Array; readonly model: string };
}

export class TwinMemory implements MemoryPort {
  readonly #store: MemoryItemStore;
  readonly #twin: TwinId;
  /** What the owner said this turn: decides secrecy and dates of what is remembered. */
  readonly #utterance: string;
  /** Incognito: reading works, writing (remembering, access counts) does not. */
  readonly readOnly: boolean;
  /** This request's embedding and its model (knowledge index), when the embedder answered in time. */
  readonly #query: { readonly vector: Float32Array; readonly model: string } | undefined;

  constructor(store: MemoryItemStore, twin: TwinId, utterance = '', options: TwinMemoryOptions = {}) {
    this.#store = store;
    this.#twin = twin;
    this.#utterance = utterance;
    this.readOnly = options.readOnly === true;
    this.#query = options.queryVector;
  }

  /**
   * This project's and general memories first, then other projects', picked by
   * recency + importance + relevance to the request within a size budget (spec §4.3).
   */
  relevant(project: string | undefined, maxChars = RETRIEVAL_BUDGET_CHARS, query = ''): MemoryEntry[] {
    const vectorHits = this.#query
      ? this.#store.nearest(this.#twin, this.#query.model, this.#query.vector).flatMap(id => this.#store.get(id) ?? [])
      : undefined;
    return retrieve(this.#store, this.#twin, {
      query, budgetChars: maxChars, touch: !this.readOnly,
      ...(project === undefined ? {} : { project }),
      ...(vectorHits ? { vectorHits } : {}),
    }).map(entry => toEntry(entry.item));
  }

  add(text: string, project?: string): { readonly entry: MemoryEntry; readonly duplicate: boolean; readonly notice?: string } {
    if (this.readOnly) throw new Error(INCOGNITO_REFUSAL);
    const clean = text.replace(/\s+/gu, ' ').trim();
    if (clean === '') throw new Error('Nothing to remember.');
    if (clean.length > MAX_MEMORY_CHARS) throw new Error(`Keep a memory under ${MAX_MEMORY_CHARS} characters.`);
    if (looksSecret(clean) || looksSecret(this.#utterance)) throw new Error('Passwords, keys, and tokens are never remembered.');
    const root = project === undefined ? undefined : resolve(project);
    const existing = this.#store.visibleTo(this.#twin)
      .find(item => item.text.toLowerCase() === clean.toLowerCase() && item.project === root);
    if (existing) return { entry: toEntry(existing), duplicate: true };
    const keptFrom = secretFrom(this.#utterance, this.#twin);
    const validFrom = resolveDate(this.#utterance);
    const item = this.#store.add({
      kind: 'fact',
      owner: keptFrom.length > 0 ? this.#twin : 'shared',
      subject: 'user',
      visibility: keptFrom.length > 0 ? 'private' : 'household',
      heardBy: [this.#twin],
      source: 'user_said',
      ...(keptFrom.length > 0 ? { secretFrom: keptFrom } : {}),
      text: clean,
      ...(this.#utterance.trim() !== '' ? { textRaw: this.#utterance.slice(0, 1_000) } : {}),
      importance: 7,
      ...(root === undefined ? {} : { project: root }),
      ...(validFrom ? { validFrom } : {}),
    });
    // Spec §11: the first kept secret ever comes with one honest line about its limit.
    if (keptFrom.length > 0 && !this.#store.getMeta(SECRET_LIMIT_TOLD)) {
      this.#store.setMeta(SECRET_LIMIT_TOLD, new Date().toISOString());
      return { entry: toEntry(item), duplicate: false, notice: SECRET_LIMIT_NOTE };
    }
    return { entry: toEntry(item), duplicate: false };
  }

  list(): MemoryEntry[] {
    return this.#store.visibleTo(this.#twin).map(toEntry);
  }

  remove(id: string): boolean {
    if (this.readOnly) throw new Error(INCOGNITO_REFUSAL);
    if (!this.#store.visibleTo(this.#twin).some(item => item.id === id)) return false;
    return this.#store.forget(id).length > 0;
  }
}

/**
 * Opens the memory for one twin and one request; close the returned store when the request ends.
 * `readOnly` (incognito) lets the twin read what it knows but remember nothing new.
 */
export function openTwinMemory(dataDirectory: string, twin: TwinId, utterance = '', options: TwinMemoryOptions = {}): { readonly memory: TwinMemory; readonly store: MemoryItemStore; readonly close: () => void } {
  const store = new MemoryItemStore(dataDirectory);
  try {
    importLegacyMemories(store, dataDirectory);
  } catch {
    // The old file is unreadable: start without it rather than block the request.
  }
  return { memory: new TwinMemory(store, twin, utterance, options), store, close: () => store.close() };
}
