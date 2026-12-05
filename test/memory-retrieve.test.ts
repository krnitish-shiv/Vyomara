/** Spec §4.3: retrieval scores recency + importance + relevance, keeps anchors, and fits the budget. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import {
  minMax, recencyOf, retrieve, rrf, scoreMemories, RETRIEVAL_BUDGET_CHARS,
} from '../src/empire/memory/retrieve.ts';
import { TwinMemory } from '../src/empire/memory/twin-memory.ts';
import { MemoryItemStore, type MemoryItem, type NewMemoryItem } from '../src/storage/memory-items.ts';

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-retrieve-'));
  let clock = new Date('2026-12-01T00:00:00Z');
  const store = new MemoryItemStore(dir, () => clock);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const add = (text: string, extra: Partial<NewMemoryItem> = {}): MemoryItem => store.add({
    kind: 'fact', owner: 'shared', subject: 'user', visibility: 'household', heardBy: ['vyom'],
    source: 'user_said', text, importance: 5, ...extra,
  });
  const advance = (hours: number): void => {
    clock = new Date(clock.getTime() + hours * 3_600_000);
  };
  return { store, add, advance, now: () => clock };
}

const texts = (entries: readonly { readonly item: MemoryItem }[]): string[] => entries.map(entry => entry.item.text);

test('rrf: 1/(k + rank) summed over lists, duplicates counted once', () => {
  const single = rrf([['a', 'b', 'a']]);
  assert.equal(single.get('a'), 1 / 61);
  assert.equal(single.get('b'), 1 / 62);
  const fused = rrf([['a', 'b'], ['b', 'c']], 60);
  assert.equal(fused.get('b'), 1 / 62 + 1 / 61);
  assert.equal(fused.get('c'), 1 / 62);
  assert.ok(fused.get('b')! > fused.get('a')!, 'found by both lists beats first in one');
  assert.equal(rrf([['x']], 0).get('x'), 1);
  assert.equal(rrf([]).size, 0);
});

test('minMax: all equal and a single value become 0; otherwise 0..1', () => {
  assert.deepEqual(minMax([]), []);
  assert.deepEqual(minMax([7]), [0]);
  assert.deepEqual(minMax([3, 3, 3]), [0, 0, 0]);
  assert.deepEqual(minMax([2, 4, 6]), [0, 0.5, 1]);
});

test('recency: 0.995^hours since last access, else since learned', t => {
  const { add, advance, now } = setup(t);
  const item = add('Fresh fact');
  assert.equal(recencyOf(item, now()), 1);
  advance(10);
  assert.equal(recencyOf(item, now()), 0.995 ** 10);
  assert.equal(recencyOf({ ...item, lastAccessedAt: now().toISOString() }, now()), 1);
});

test('ordering by recency: with equal importance and no query, the newer item wins', t => {
  const { store, add, advance, now } = setup(t);
  add('Old fact');
  advance(100);
  add('New fact');
  assert.deepEqual(texts(retrieve(store, 'vyom', { now: now() })), ['New fact', 'Old fact']);
});

test('ordering by recency: a recalled item counts from its last access', t => {
  const { store, add, advance, now } = setup(t);
  add('Learned first, about tabla');
  advance(10);
  add('Learned second');
  advance(10);
  retrieve(store, 'vyom', { now: now(), query: 'tabla', touch: true });
  const tabla = store.visibleTo('vyom').find(item => item.text.includes('tabla'))!;
  assert.equal(tabla.accessCount, 1);
  assert.equal(tabla.lastAccessedAt, now().toISOString());
  assert.equal(store.visibleTo('vyom').find(item => item.text === 'Learned second')!.accessCount, 0, 'only recalled items are touched');
  assert.deepEqual(texts(retrieve(store, 'vyom', { now: now() })), ['Learned first, about tabla', 'Learned second']);
});

test('ordering by importance: same age, the more important item wins', t => {
  const { store, add, now } = setup(t);
  add('Minor detail', { importance: 2 });
  add('Major detail', { importance: 9 });
  add('Middle detail', { importance: 5 });
  assert.deepEqual(texts(retrieve(store, 'vyom', { now: now() })), ['Major detail', 'Middle detail', 'Minor detail']);
});

test('ordering by relevance: with equal age and importance, matches win in FTS rank order', t => {
  const { store, add, now } = setup(t);
  add('The user drinks chai');
  add('The user plays the sitar on weekends, sitar lessons on Sunday');
  add('The user lives in Pune');
  add('The user bought a sitar case');
  const result = retrieve(store, 'vyom', { now: now(), query: 'sitar kab bajate ho?' });
  assert.deepEqual(texts(result).slice(0, 2), ['The user plays the sitar on weekends, sitar lessons on Sunday', 'The user bought a sitar case']);
  assert.equal(result[0]!.relevance, 1);
  assert.ok(result[1]!.relevance > 0.9 && result[1]!.relevance < 1, 'rank 2 sits just below rank 1');
  assert.equal(result[2]!.relevance, 0);
});

test('relevance is one factor of three: an old, unimportant match does not beat a fresh, important fact', t => {
  const { store, add, advance, now } = setup(t);
  add('The user plays the sitar', { importance: 2 });
  advance(48);
  add('The user is moving house next week', { importance: 9 });
  assert.deepEqual(texts(retrieve(store, 'vyom', { now: now(), query: 'sitar' })), [
    'The user is moving house next week', 'The user plays the sitar',
  ]);
});

test('scoreMemories: a single candidate and all-equal candidates score 0 without NaN', t => {
  const { add, now } = setup(t);
  const one = add('Only fact');
  assert.deepEqual(scoreMemories([one], new Map(), now()).map(entry => entry.score), [0]);
  const two = add('Another fact');
  const scored = scoreMemories([one, two], new Map(), now());
  assert.ok(scored.every(entry => entry.score === 0 && !Number.isNaN(entry.score)));
  assert.equal(scored[0]!.item.id, [one, two].sort((a, b) => b.learnedAt.localeCompare(a.learnedAt) || a.id.localeCompare(b.id))[0]!.id);
});

test('pinned items and promises are always included, even when the budget is tight', t => {
  const { store, add, advance, now } = setup(t);
  const pinned = add('Pinned: old note', { importance: 1 });
  store.setPinned(pinned.id, true);
  add('Promise: call Maa on Sunday', { kind: 'promise', importance: 1 });
  advance(500);
  for (let index = 0; index < 30; index += 1) add(`Fresh important fact number ${index} about cricket`, { importance: 10 });
  const tight = retrieve(store, 'vyom', { now: now(), query: 'cricket', budgetChars: 120 });
  assert.deepEqual(texts(tight).slice(0, 2).sort(), ['Pinned: old note', 'Promise: call Maa on Sunday']);
  assert.ok(tight.every(entry => entry.item.text.length + 20 <= 120));
});

test('anchors are found beyond the newest-200 window', t => {
  const { store, add, advance, now } = setup(t);
  const pinned = add('Pinned long ago');
  store.setPinned(pinned.id, true);
  for (let index = 0; index < 205; index += 1) {
    advance(1);
    add(`Filler ${index}`);
  }
  assert.ok(texts(retrieve(store, 'vyom', { now: now() })).includes('Pinned long ago'));
});

test('budget: the result never exceeds it, and items that do not fit are skipped for ones that do', t => {
  const { store, add, now } = setup(t);
  add('x'.repeat(200), { importance: 10 });
  add('Short fact', { importance: 1 });
  const result = retrieve(store, 'vyom', { now: now(), budgetChars: 100 });
  assert.deepEqual(texts(result), ['Short fact']);
  for (let index = 0; index < 400; index += 1) add(`Fact ${index}: ${'detail '.repeat(5)}`);
  const all = retrieve(store, 'vyom', { now: now() });
  const used = all.reduce((sum, entry) => sum + entry.item.text.length + (entry.item.project?.length ?? 0) + 20, 0);
  assert.ok(used <= RETRIEVAL_BUDGET_CHARS && all.length > 0);
});

test('project-first: the active project and general items come before other projects', t => {
  const { store, add, now } = setup(t);
  add('Other project uses yarn', { project: '/p/other', importance: 10 });
  add('Shop runs pnpm check', { project: '/p/shop', importance: 3 });
  add('General: Hinglish replies', { importance: 2 });
  assert.deepEqual(texts(retrieve(store, 'vyom', { now: now(), project: '/p/shop' })), [
    'Shop runs pnpm check', 'General: Hinglish replies', 'Other project uses yarn',
  ]);
});

test('privacy unchanged: retrieval never returns another twin’s vault or a secret kept from me', t => {
  const { store, add, now } = setup(t);
  add('Vyomara private: gift for Vyom', { owner: 'vyomara', visibility: 'private' });
  add('Shared secret: surprise for Vyom', { secretFrom: ['vyom'] });
  const pinnedSecret = add('Pinned private promise', { owner: 'vyomara', visibility: 'private', kind: 'promise' });
  store.setPinned(pinnedSecret.id, true);
  add('Plain fact about gift');
  const seen = texts(retrieve(store, 'vyom', { now: now(), query: 'gift surprise promise', touch: true }));
  assert.deepEqual(seen, ['Plain fact about gift']);
  store.touch('vyom', [pinnedSecret.id]);
  assert.equal(store.get(pinnedSecret.id)!.accessCount, 0, 'touch honours the access rule');
});

test('TwinMemory.relevant in read-only mode touches nothing', t => {
  const { store, add, now } = setup(t);
  add('The user likes chai');
  const before = store.all();
  const memory = new TwinMemory(store, 'vyom', '', { readOnly: true });
  assert.deepEqual(memory.relevant(undefined, undefined, 'chai').map(entry => entry.text), ['The user likes chai']);
  assert.deepEqual(store.all(), before);
  new TwinMemory(store, 'vyom').relevant(undefined, undefined, 'chai');
  assert.equal(store.all()[0]!.accessCount, 1);
  assert.equal(store.all()[0]!.lastAccessedAt, now().toISOString());
});
