/**
 * Retrieval (spec §4.3): which memories go with this turn.
 *
 * score = recency + importance + relevance, each min-max normalised over the
 * candidates, all weights 1. Recency is 0.995^hours since the item was last
 * recalled (or learned). Relevance is Reciprocal Rank Fusion (k = 60) of the
 * ranked lists: the FTS list and, when the knowledge index is on, the vector
 * list (nearest items by embedding), fused without changing the scoring.
 * Pinned items and promises are always considered and picked first.
 * Every read goes through the store's SQL access rule.
 */
import { resolve } from 'node:path';
import type { MemoryItem, MemoryItemStore, TwinId } from '../../storage/memory-items.ts';

/** About 1.2k tokens of memory per turn (spec §4.3), at ~4 characters a token. */
export const RETRIEVAL_BUDGET_CHARS = 4_800;
/** Reciprocal Rank Fusion constant (spec §4.3). */
export const RRF_K = 60;
/** Top hits taken from each ranked list (spec §4.3: top 10 from each). */
export const RANKED_LIST_SIZE = 10;
const RECENCY_DECAY_PER_HOUR = 0.995;
const MAX_CANDIDATES = 200;

/** The store reads retrieval needs; all of them apply the access rule in SQL. */
export type RetrievalStore = Pick<MemoryItemStore, 'search' | 'visibleTo' | 'anchorsFor' | 'touch'>;

export interface RetrieveOptions {
  /** The request text; empty means no relevance signal. */
  readonly query?: string;
  /** Active project root: its items and general ones come first in the result. */
  readonly project?: string;
  readonly budgetChars?: number;
  readonly now?: Date;
  /** Bump access counts of the recalled items; false in incognito (read-only). */
  readonly touch?: boolean;
  /**
   * Items nearest to the request by embedding, best first (the knowledge
   * index; already filtered by the access rule); absent = FTS only.
   */
  readonly vectorHits?: readonly MemoryItem[];
}

export interface ScoredMemory {
  readonly item: MemoryItem;
  readonly recency: number;
  readonly importance: number;
  readonly relevance: number;
  readonly score: number;
  /** Pinned or a promise: always considered, picked first. */
  readonly anchor: boolean;
}

/**
 * Reciprocal Rank Fusion: each id scores the sum of 1 / (k + rank) over the
 * lists it appears in (rank from 1). Duplicates within a list count once, at
 * their best rank.
 */
export function rrf(lists: readonly (readonly string[])[], k = RRF_K): ReadonlyMap<string, number> {
  const scores = new Map<string, number>();
  for (const list of lists) {
    const seen = new Set<string>();
    list.forEach((id, index) => {
      if (seen.has(id)) return;
      seen.add(id);
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + index + 1));
    });
  }
  return scores;
}

/** Min-max normalisation to 0..1. When every value is equal the factor says nothing, so all become 0. */
export function minMax(values: readonly number[]): number[] {
  if (values.length === 0) return [];
  const low = Math.min(...values);
  const high = Math.max(...values);
  if (high === low) return values.map(() => 0);
  return values.map(value => (value - low) / (high - low));
}

/** 0.995^hours since last access, falling back to when it was learned. Future times count as now. */
export function recencyOf(item: MemoryItem, now: Date): number {
  const at = Date.parse(item.lastAccessedAt ?? item.learnedAt);
  if (Number.isNaN(at)) return 0;
  const hours = Math.max(0, now.getTime() - at) / 3_600_000;
  return RECENCY_DECAY_PER_HOUR ** hours;
}

/** Scores candidates on the three normalised factors; best first, ties to the newer item. */
export function scoreMemories(
  candidates: readonly MemoryItem[],
  relevance: ReadonlyMap<string, number>,
  now: Date,
): ScoredMemory[] {
  const recency = minMax(candidates.map(item => recencyOf(item, now)));
  const importance = minMax(candidates.map(item => item.importance));
  const relevant = minMax(candidates.map(item => relevance.get(item.id) ?? 0));
  return candidates
    .map((item, index) => {
      const factors = { recency: recency[index] ?? 0, importance: importance[index] ?? 0, relevance: relevant[index] ?? 0 };
      return {
        item, ...factors,
        score: factors.recency + factors.importance + factors.relevance,
        anchor: item.pinned || item.kind === 'promise',
      };
    })
    .sort((a, b) => b.score - a.score || b.item.learnedAt.localeCompare(a.item.learnedAt) || a.item.id.localeCompare(b.item.id));
}

/** Characters an item takes in the turn context (text, project label, list framing). */
export function memoryCost(item: MemoryItem): number {
  return item.text.length + (item.project?.length ?? 0) + 20;
}

function uniqueById(items: readonly MemoryItem[]): MemoryItem[] {
  const seen = new Set<string>();
  return items.filter(item => (seen.has(item.id) ? false : (seen.add(item.id), true)));
}

/**
 * Picks anchors first, then the best-scored items, skipping any that do not
 * fit the budget; returns them with the active project's and general items
 * ahead of other projects' (each group keeps its pick order).
 */
export function selectWithinBudget(scored: readonly ScoredMemory[], budgetChars: number, project?: string): ScoredMemory[] {
  const root = project === undefined ? undefined : resolve(project);
  const ordered = [...scored.filter(entry => entry.anchor), ...scored.filter(entry => !entry.anchor)];
  const picked: ScoredMemory[] = [];
  let used = 0;
  for (const entry of ordered) {
    const cost = memoryCost(entry.item);
    if (used + cost > budgetChars) continue;
    used += cost;
    picked.push(entry);
  }
  const here = (entry: ScoredMemory): boolean => entry.item.project === undefined || entry.item.project === root;
  return [...picked.filter(here), ...picked.filter(entry => !here(entry))];
}

/** The memories one twin brings to this turn, within the budget (spec §4.3). */
export function retrieve(store: RetrievalStore, twin: TwinId, options: RetrieveOptions = {}): ScoredMemory[] {
  const query = options.query?.trim() ?? '';
  const now = options.now ?? new Date();
  // Ranked lists for RRF: full-text hits, and the vector hits when the knowledge index answered.
  const ftsHits = query === '' ? [] : store.search(twin, query, RANKED_LIST_SIZE, false);
  const vectorHits = (options.vectorHits ?? []).slice(0, RANKED_LIST_SIZE);
  const relevance = rrf([ftsHits.map(item => item.id), vectorHits.map(item => item.id)]);
  const candidates = uniqueById([...store.anchorsFor(twin), ...ftsHits, ...vectorHits, ...store.visibleTo(twin, MAX_CANDIDATES)]);
  const chosen = selectWithinBudget(scoreMemories(candidates, relevance, now), options.budgetChars ?? RETRIEVAL_BUDGET_CHARS, options.project);
  if (options.touch === true) {
    // Only what the request actually recalled counts as an access; recency stays meaningful.
    store.touch(twin, chosen.filter(entry => relevance.has(entry.item.id)).map(entry => entry.item.id));
  }
  return chosen;
}
