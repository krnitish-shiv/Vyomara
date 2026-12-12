/** Pure helpers for the Conversations panel: friendly times, projects, pinned and day groups, search. */
import type { DesktopSessionSummary } from '../../../../desktop/contracts.ts';

/** "just now", "5 min ago", "2:40 PM", "Yesterday", "Mon", "3 Nov". */
export function relativeTime(iso: string, now = new Date()): string {
  const then = new Date(iso);
  const minutes = Math.round((now.getTime() - then.getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const time = then.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (then.getTime() >= startOfToday) return time;
  if (then.getTime() >= startOfToday - 86_400_000) return `Yesterday, ${time}`;
  if (then.getTime() >= startOfToday - 6 * 86_400_000) return then.toLocaleDateString([], { weekday: 'long' });
  return then.toLocaleDateString([], { day: 'numeric', month: 'short', year: then.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

export interface SessionProject {
  readonly path: string;
  /** The folder name shown on the chip. */
  readonly name: string;
  readonly count: number;
  /** The newest conversation in it, for ordering. */
  readonly updatedAt: string;
}

export function projectName(path: string): string {
  return path.split('/').filter(Boolean).at(-1) ?? path;
}

/** Projects that have conversations, most recently used first. */
export function sessionProjects(sessions: readonly DesktopSessionSummary[]): readonly SessionProject[] {
  const byPath = new Map<string, { count: number; updatedAt: string }>();
  for (const session of sessions) {
    if (!session.project) continue;
    const entry = byPath.get(session.project);
    byPath.set(session.project, {
      count: (entry?.count ?? 0) + 1,
      updatedAt: entry && entry.updatedAt > session.updatedAt ? entry.updatedAt : session.updatedAt,
    });
  }
  return [...byPath.entries()]
    .map(([path, entry]) => ({ path, name: projectName(path), ...entry }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** Conversations grouped as Pinned, then Today, Yesterday, This week, Earlier (newest first). */
export function groupSessions(sessions: readonly DesktopSessionSummary[], now = new Date()): { label: string; sessions: DesktopSessionSummary[] }[] {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const pinned = { label: 'Pinned', sessions: [] as DesktopSessionSummary[] };
  const groups = [
    { label: 'Today', from: startOfToday, sessions: [] as DesktopSessionSummary[] },
    { label: 'Yesterday', from: startOfToday - 86_400_000, sessions: [] as DesktopSessionSummary[] },
    { label: 'This week', from: startOfToday - 6 * 86_400_000, sessions: [] as DesktopSessionSummary[] },
    { label: 'Earlier', from: -Infinity, sessions: [] as DesktopSessionSummary[] },
  ];
  for (const session of [...sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
    if (session.pinned) { pinned.sessions.push(session); continue; }
    const time = new Date(session.updatedAt).getTime();
    groups.find(group => time >= group.from)?.sessions.push(session);
  }
  return [pinned, ...groups].filter(group => group.sessions.length > 0);
}

export function matchesSearch(session: DesktopSessionSummary, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return needle === '' || `${session.title ?? ''} ${session.preview ?? ''}`.toLowerCase().includes(needle);
}
