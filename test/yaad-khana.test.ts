/** Yaad-khana (docs/code-organisation.md §5): owner edits and pins, and how each twin's tab is grouped. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { DesktopMemory } from '../src/desktop/contracts.ts';
import { diaryFor, groupsFor, provenance } from '../src/renderer/src/features/memory/yaad-khana.ts';
import { MemoryItemStore } from '../src/storage/memory-items.ts';

test('an owner edit replaces the wording, marks the source, and search finds only the new words', t => {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-yaad-'));
  const store = new MemoryItemStore(dir);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const item = store.add({
    kind: 'fact', owner: 'shared', subject: 'user', visibility: 'household', heardBy: ['vyom'], source: 'user_said',
    text: 'Owner lives in Pune', textRaw: 'main Pune mein rehta hoon', importance: 7,
  });
  const edited = store.edit(item.id, 'Owner lives in Bengaluru');
  assert.equal(edited?.text, 'Owner lives in Bengaluru');
  assert.equal(edited?.source, 'user_edited');
  assert.equal(edited?.textRaw, undefined);
  assert.deepEqual(store.search('vyom', 'Bengaluru', 10, false).map(hit => hit.id), [item.id]);
  assert.deepEqual(store.search('vyom', 'Pune', 10, false), []);

  store.setPinned(item.id, true);
  assert.equal(store.get(item.id)?.pinned, true);
  store.forget(item.id);
  assert.equal(store.edit(item.id, 'too late'), undefined, 'a forgotten item cannot be edited back');
});

const memory = (fields: Partial<DesktopMemory> & Pick<DesktopMemory, 'id' | 'text'>): DesktopMemory => ({
  createdAt: '2026-12-01T10:00:00.000Z', subject: 'user', heardBy: ['vyom'], source: 'user_said', pinned: false, visibleTo: ['vyom', 'vyomara'],
  ...fields,
});

test('each twin tab shows only what that twin can read, vault first, pinned first', () => {
  const items = [
    memory({ id: 'a', text: 'Owner likes chai' }),
    memory({ id: 'b', text: 'Owner likes trains', pinned: true, createdAt: '2026-11-01T00:00:00.000Z' }),
    memory({ id: 'c', text: 'Surprise gift for Vyomara', vault: 'vyom', keptFrom: ['vyomara'], visibleTo: ['vyom'] }),
    memory({ id: 'd', text: 'Vyomara prefers short answers', subject: 'vyomara', heardBy: ['vyomara'] }),
    memory({ id: 'e', text: 'Cart tests use vitest', project: '/Users/me/shop' }),
  ];
  const vyom = groupsFor('vyom', items);
  assert.deepEqual(vyom.map(group => group.title), ['Niji (private)', 'About you', 'About Vyomara', 'shop']);
  assert.deepEqual(vyom.find(group => group.key === 'you')?.items.map(item => item.id), ['b', 'a'], 'pinned first, then newest');

  const vyomara = groupsFor('vyomara', items);
  assert.ok(!vyomara.some(group => group.items.some(item => item.id === 'c')), 'Vyomara’s tab never shows what is kept from her');
  assert.deepEqual(vyomara.map(group => group.title), ['About Vyomara', 'About you', 'shop']);
});

test('provenance says who heard it, when, how, and who it is kept from', () => {
  const line = provenance(memory({ id: 'c', text: 'x', keptFrom: ['vyomara'], source: 'user_edited' }), 'en-GB');
  assert.equal(line, 'heard by Vyom · 1 Dec 2026 · you edited · kept from Vyomara');
});

test('diary entries leave the memory groups and show in their twin’s Diary view, newest first, hidden ones too', () => {
  const entries = [
    memory({ id: 'd1', text: 'old entry', kind: 'diary', vault: 'vyom', subject: 'vyom', visibleTo: ['vyom'], createdAt: '2026-12-01T22:00:00.000Z' }),
    memory({ id: 'd2', text: 'new entry', kind: 'diary', vault: 'vyom', subject: 'vyom', visibleTo: [], hidden: true, createdAt: '2026-12-02T22:00:00.000Z' }),
    memory({ id: 'd3', text: 'her entry', kind: 'diary', vault: 'vyomara', subject: 'vyomara', visibleTo: ['vyomara'] }),
    memory({ id: 'f1', text: 'a fact' }),
  ];
  assert.deepEqual(groupsFor('vyom', entries).flatMap(group => group.items.map(item => item.id)), ['f1']);
  assert.deepEqual(diaryFor('vyom', entries).map(item => item.id), ['d2', 'd1']);
  assert.deepEqual(diaryFor('vyomara', entries).map(item => item.id), ['d3']);
});
