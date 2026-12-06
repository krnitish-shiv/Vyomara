/**
 * Forgetting (spec §4.5), run weekly by the scheduler, deterministic only:
 * - **archive:** episodes older than 90 days with importance <= 3 that were
 *   never recalled are folded into one summary per vault and topic, which
 *   cites them (so it keeps their visibility); the episodes are retired.
 * - **merge near-duplicates:** two live facts in the same vault with almost the
 *   same words (Jaccard >= 0.85 on content words) keep only the newer one.
 * Never auto-forgotten: pinned items, promises, secrets and importance >= 8
 * (enforced in the store's SQL). Retiring does not cascade: what was derived
 * from a retired item stays. Rebuilding the "about the owner" and "about my
 * twin" summaries needs the model and is not done here yet.
 */
import type { MemoryItem, MemoryItemStore, MemoryOwner } from '../../storage/memory-items.ts';
import { leakTokens } from './leak-check.ts';

export const ARCHIVE_AFTER_DAYS = 90;
export const ARCHIVE_MAX_IMPORTANCE = 3;
export const DUPLICATE_JACCARD = 0.85;
/** Episodes folded into one summary at most (the summary cites each one). */
const MAX_PER_SUMMARY = 50;
const MAX_SUMMARY_CHARS = 300;

export interface ForgetResult {
  readonly archived: number;
  readonly summaries: number;
  readonly merged: number;
}

function contentWords(text: string): Set<string> {
  return new Set(leakTokens(text).filter(token => token.length >= 3));
}

/** Jaccard similarity of two texts' content words (0 when either has none). */
export function jaccard(a: string, b: string): number {
  const left = contentWords(a);
  const right = contentWords(b);
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / (left.size + right.size - shared);
}

/** Same vault, same visibility, same secrets, same subject and project: only these may be folded together. */
function groupKey(item: MemoryItem): string {
  return JSON.stringify([item.owner, item.visibility, item.subject, item.project ?? '', [...(item.secretFrom ?? [])].sort()]);
}

function summaryText(items: readonly MemoryItem[]): string {
  const first = items[0]!.learnedAt.slice(0, 10);
  const last = items.at(-1)!.learnedAt.slice(0, 10);
  const head = `Purani baatein (${first}${first === last ? '' : ` se ${last}`}, ${items.length}): `;
  let body = '';
  for (const item of items) {
    const next = `${body === '' ? '' : '; '}${item.text.replace(/\s+/gu, ' ').trim()}`;
    if (head.length + body.length + next.length > MAX_SUMMARY_CHARS) {
      body += '; …';
      break;
    }
    body += next;
  }
  return `${head}${body}`;
}

/** Folds old, unimportant, never-recalled episodes into summaries. */
export function archiveOldEpisodes(store: MemoryItemStore, now: Date): { readonly archived: number; readonly summaries: number } {
  const before = new Date(now.getTime() - ARCHIVE_AFTER_DAYS * 86_400_000).toISOString();
  const groups = new Map<string, MemoryItem[]>();
  for (const item of store.archiveCandidates(before, ARCHIVE_MAX_IMPORTANCE)) {
    groups.set(groupKey(item), [...(groups.get(groupKey(item)) ?? []), item]);
  }
  let archived = 0;
  let summaries = 0;
  for (const items of groups.values()) {
    for (let start = 0; start < items.length; start += MAX_PER_SUMMARY) {
      const chunk = items.slice(start, start + MAX_PER_SUMMARY);
      const sample = chunk[0]!;
      store.add({
        kind: 'episode',
        owner: sample.owner,
        subject: sample.subject,
        visibility: sample.visibility,
        heardBy: [...new Set(chunk.flatMap(item => item.heardBy))],
        source: 'reflection',
        text: summaryText(chunk),
        // Above the archive line, so a summary is never folded again.
        importance: ARCHIVE_MAX_IMPORTANCE + 1,
        ...(sample.project ? { project: sample.project } : {}),
        derivedFromIds: chunk.map(item => item.id),
      });
      store.retire(chunk.map(item => item.id));
      archived += chunk.length;
      summaries += 1;
    }
  }
  return { archived, summaries };
}

/** Keeps the newer of two near-duplicate facts in the same vault; returns how many were retired. */
export function mergeNearDuplicates(store: MemoryItemStore): number {
  const owners: readonly MemoryOwner[] = ['shared', 'vyom', 'vyomara'];
  let merged = 0;
  for (const owner of owners) {
    const facts = store.mergeCandidates(owner); // newest first
    const retired = new Set<string>();
    for (let newer = 0; newer < facts.length; newer += 1) {
      const keep = facts[newer]!;
      if (retired.has(keep.id)) continue;
      for (let older = newer + 1; older < facts.length; older += 1) {
        const candidate = facts[older]!;
        if (retired.has(candidate.id) || groupKey(candidate) !== groupKey(keep)) continue;
        if (jaccard(keep.text, candidate.text) >= DUPLICATE_JACCARD) retired.add(candidate.id);
      }
    }
    store.retire([...retired]);
    merged += retired.size;
  }
  return merged;
}

/** The weekly forgetting pass. */
export function weeklyForget(store: MemoryItemStore, now: Date): ForgetResult {
  const { archived, summaries } = archiveOldEpisodes(store, now);
  return { archived, summaries, merged: mergeNearDuplicates(store) };
}
