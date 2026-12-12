/** The Conversations panel: projects, pinned first, then day groups. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { DesktopSessionSummary } from '../src/desktop/contracts.ts';
import { groupSessions, projectName, sessionProjects } from '../src/renderer/src/features/history/sessions.ts';

const NOW = new Date(2026, 11, 12, 15, 0, 0);
const daysAgo = (days: number, hour = 10) => new Date(2026, 11, 12 - days, hour, 0, 0).toISOString();

const session = (id: string, updatedAt: string, extra: Partial<DesktopSessionSummary> = {}): DesktopSessionSummary =>
  ({ id, createdAt: updatedAt, updatedAt, messageCount: 2, title: id, pinned: false, ...extra });

test('a project is shown by its folder name', () => {
  assert.equal(projectName('/Users/me/Projects/shop/'), 'shop');
  assert.equal(projectName('shop'), 'shop');
});

test('projects are listed with their conversation count, most recently used first', () => {
  const projects = sessionProjects([
    session('a', daysAgo(3), { project: '/p/shop' }),
    session('b', daysAgo(0), { project: '/p/blog' }),
    session('c', daysAgo(1), { project: '/p/shop' }),
    session('d', daysAgo(0)),
  ]);
  assert.deepEqual(projects.map(project => [project.name, project.count]), [['blog', 1], ['shop', 2]]);
  assert.equal(projects[1]!.updatedAt, daysAgo(1));
});

test('conversations are grouped pinned first, then by day, newest first', () => {
  const groups = groupSessions([
    session('old', daysAgo(20)),
    session('today-early', daysAgo(0, 8)),
    session('today', daysAgo(0)),
    session('pinned-old', daysAgo(30), { pinned: true }),
    session('yesterday', daysAgo(1, 23)),
    session('week', daysAgo(5)),
  ], NOW);
  assert.deepEqual(groups.map(group => [group.label, group.sessions.map(item => item.id)]), [
    ['Pinned', ['pinned-old']],
    ['Today', ['today', 'today-early']],
    ['Yesterday', ['yesterday']],
    ['This week', ['week']],
    ['Earlier', ['old']],
  ]);
});
