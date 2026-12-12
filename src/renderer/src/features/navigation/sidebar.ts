/** Pure helpers for the sidebar's conversation list: projects, pinned first, day groups, a project filter. */
import type { DesktopSessionSummary } from '../../../../desktop/contracts.ts';

export interface SidebarProject {
  readonly path: string;
  /** The folder name shown in the sidebar. */
  readonly name: string;
  readonly count: number;
  /** The newest conversation in it, for ordering. */
  readonly updatedAt: string;
}

export interface SidebarGroup {
  readonly label: string;
  readonly sessions: readonly DesktopSessionSummary[];
}

/** Most conversations listed in the sidebar; the rest are in All history. */
export const SIDEBAR_CONVERSATIONS = 40;

export function projectName(path: string): string {
  const parts = path.split('/').filter(Boolean);
  return parts.at(-1) ?? path;
}

/** Projects that have conversations, most recently used first. */
export function sidebarProjects(sessions: readonly DesktopSessionSummary[]): readonly SidebarProject[] {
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

/** Pinned first, then Today, Yesterday, Previous 7 days, Older; limited to the newest SIDEBAR_CONVERSATIONS. */
export function sidebarGroups(sessions: readonly DesktopSessionSummary[], project: string | undefined, now = new Date()): readonly SidebarGroup[] {
  const shown = sessions
    .filter(session => project === undefined || session.project === project)
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, SIDEBAR_CONVERSATIONS);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const groups = [
    { label: 'Pinned', test: (session: DesktopSessionSummary) => session.pinned },
    { label: 'Today', test: (session: DesktopSessionSummary) => Date.parse(session.updatedAt) >= startOfToday },
    { label: 'Yesterday', test: (session: DesktopSessionSummary) => Date.parse(session.updatedAt) >= startOfToday - 86_400_000 },
    { label: 'Previous 7 days', test: (session: DesktopSessionSummary) => Date.parse(session.updatedAt) >= startOfToday - 7 * 86_400_000 },
    { label: 'Older', test: () => true },
  ];
  const result: { label: string; sessions: DesktopSessionSummary[] }[] = groups.map(group => ({ label: group.label, sessions: [] }));
  for (const session of shown) {
    const index = groups.findIndex(group => group.test(session));
    result[index]!.sessions.push(session);
  }
  return result.filter(group => group.sessions.length > 0);
}
