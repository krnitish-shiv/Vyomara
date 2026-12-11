/**
 * Pure helpers for Yaad-khana (docs/code-organisation.md §5): which items a
 * twin's tab shows, how they are grouped, and the provenance line under each.
 * Who can read an item comes from the main process (the SQL access rule), so
 * nothing here re-implements privacy.
 */
import type { DesktopMemory } from '../../../../desktop/contracts.ts';

export type Twin = 'vyom' | 'vyomara';

export const TWIN_NAME: Readonly<Record<Twin, string>> = { vyom: 'Vyom', vyomara: 'Vyomara' };

export interface MemoryGroup {
  readonly key: string;
  readonly title: string;
  /** Full project path, as a tooltip. */
  readonly hint?: string;
  /** The twin's private vault (shown with a lock). */
  readonly vault?: boolean;
  readonly items: readonly DesktopMemory[];
}

const other = (twin: Twin): Twin => (twin === 'vyom' ? 'vyomara' : 'vyom');

/** Pinned first, then newest first. */
function ordered(items: readonly DesktopMemory[]): DesktopMemory[] {
  return [...items].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt));
}

/**
 * One twin's tab: Niji (its private vault), About the twin, About you, About
 * the other twin, the world, then one group per project. Empty groups are left out.
 */
export function groupsFor(twin: Twin, memories: readonly DesktopMemory[]): MemoryGroup[] {
  // Diary entries have their own view (diaryFor).
  const mine = memories.filter(memory => memory.visibleTo.includes(twin) && memory.kind !== 'diary');
  const niji = mine.filter(memory => memory.vault === twin);
  const rest = mine.filter(memory => memory.vault !== twin);
  const general = rest.filter(memory => memory.project === undefined);
  const byProject = new Map<string, DesktopMemory[]>();
  for (const memory of rest) {
    if (memory.project === undefined) continue;
    byProject.set(memory.project, [...(byProject.get(memory.project) ?? []), memory]);
  }
  const groups: MemoryGroup[] = [
    { key: 'niji', title: 'Niji (private)', vault: true, items: ordered(niji) },
    { key: 'twin', title: `About ${TWIN_NAME[twin]}`, items: ordered(general.filter(memory => memory.subject === twin)) },
    { key: 'you', title: 'About you', items: ordered(general.filter(memory => memory.subject === 'user')) },
    { key: 'other', title: `About ${TWIN_NAME[other(twin)]}`, items: ordered(general.filter(memory => memory.subject === other(twin))) },
    { key: 'world', title: 'The world', items: ordered(general.filter(memory => memory.subject === 'world')) },
    ...[...byProject.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([project, items]) => ({ key: `project:${project}`, title: project.split('/').at(-1) || project, hint: project, items: ordered(items) })),
  ];
  return groups.filter(group => group.items.length > 0);
}

const SOURCE_LABEL: Readonly<Record<string, string>> = {
  user_said: 'you said',
  user_edited: 'you edited',
  twin_said: 'a twin said',
  twin_observed: 'noticed',
  inferred: 'inferred',
  reflection: 'reflection',
  fiction: 'imagined (not a fact)',
};

/** "heard by Vyom · 3 Dec 2026 · you said · kept from Vyomara" */
export function provenance(memory: DesktopMemory, locale?: string): string {
  const heard = memory.heardBy.length === 0 ? undefined : `heard by ${memory.heardBy.map(twin => TWIN_NAME[twin]).join(' and ')}`;
  const date = new Date(memory.createdAt);
  const when = Number.isNaN(date.getTime()) ? undefined : date.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  const kept = memory.keptFrom && memory.keptFrom.length > 0 ? `kept from ${memory.keptFrom.map(twin => TWIN_NAME[twin]).join(' and ')}` : undefined;
  return [heard, when, SOURCE_LABEL[memory.source] ?? memory.source, kept].filter(Boolean).join(' · ');
}

/**
 * One twin's diary (spec §4.5, §11 "read or hide the diary"): its own entries,
 * newest first, hidden ones included (the owner may open them again). Entries
 * live in the twin's vault, so `vault` names the twin who wrote them.
 */
export function diaryFor(twin: Twin, memories: readonly DesktopMemory[]): DesktopMemory[] {
  return memories
    .filter(memory => memory.kind === 'diary' && memory.vault === twin)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** The heading of a diary entry: its date, e.g. "Sat, 5 Dec 2026". */
export function diaryDate(memory: DesktopMemory, locale?: string): string {
  const date = new Date(memory.createdAt);
  return Number.isNaN(date.getTime())
    ? memory.createdAt
    : date.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}
