/** The sidebar's conversation list: projects, pinned first, day groups, the project filter. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { DesktopSessionSummary } from '../src/desktop/contracts.ts';
import { projectName, SIDEBAR_CONVERSATIONS, sidebarGroups, sidebarProjects } from '../src/renderer/src/features/navigation/sidebar.ts';

const NOW = new Date(2026, 11, 12, 15, 0, 0);
const daysAgo = (days: number, hour = 10) => new Date(2026, 11, 12 - days, hour, 0, 0).toISOString();

const session = (id: string, updatedAt: string, extra: Partial<DesktopSessionSummary> = {}): DesktopSessionSummary =>
  ({ id, createdAt: updatedAt, updatedAt, messageCount: 2, title: id, pinned: false, ...extra });

test('a project is shown by its folder name', () => {
  assert.equal(projectName('/Users/me/Projects/shop/'), 'shop');
  assert.equal(projectName('shop'), 'shop');
});

test('projects are listed with their conversation count, most recently used first', () => {
  const projects = sidebarProjects([
    session('a', daysAgo(3), { project: '/p/shop' }),
    session('b', daysAgo(0), { project: '/p/blog' }),
    session('c', daysAgo(1), { project: '/p/shop' }),
    session('d', daysAgo(0)),
  ]);
  assert.deepEqual(projects.map(p => [p.name, p.count]), [['blog', 1], ['shop', 2]]);
  assert.equal(projects[1]!.updatedAt, daysAgo(1));
});

test('conversations are grouped pinned first, then by day', () => {
  const groups = sidebarGroups([
    session('old', daysAgo(20)),
    session('today', daysAgo(0)),
    session('pinned-old', daysAgo(30), { pinned: true }),
    session('yesterday', daysAgo(1, 23)),
    session('week', daysAgo(5)),
  ], undefined, NOW);
  assert.deepEqual(groups.map(g => [g.label, g.sessions.map(s => s.id)]), [
    ['Pinned', ['pinned-old']],
    ['Today', ['today']],
    ['Yesterday', ['yesterday']],
    ['Previous 7 days', ['week']],
    ['Older', ['old']],
  ]);
});

test('a project filter keeps only its conversations, and the list is capped', () => {
  const many = Array.from({ length: SIDEBAR_CONVERSATIONS + 5 }, (_, i) => session(`s${i}`, daysAgo(i % 3), { project: i % 2 ? '/p/shop' : '/p/blog' }));
  const all = sidebarGroups(many, undefined, NOW).flatMap(g => g.sessions);
  assert.equal(all.length, SIDEBAR_CONVERSATIONS);
  const shop = sidebarGroups(many, '/p/shop', NOW).flatMap(g => g.sessions);
  assert.ok(shop.length > 0 && shop.every(s => s.project === '/p/shop'));
});
