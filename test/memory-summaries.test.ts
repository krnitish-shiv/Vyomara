/** Weekly summaries (spec §4.5): "about the owner" and "about my twin", rebuilt from sources, never from secrets. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  MemoryItemStore, rebuildSummaries, rebuildSummary, usableSummary, type NewMemoryItem,
} from '../src/empire/memory/index.ts';

const signal = new AbortController().signal;

function open(t: { after: (fn: () => void) => void }): MemoryItemStore {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-summaries-'));
  const store = new MemoryItemStore(dir);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return store;
}

const fact = (overrides: Partial<NewMemoryItem>): NewMemoryItem => ({
  kind: 'fact', owner: 'shared', subject: 'user', visibility: 'household', heardBy: ['vyom'], source: 'user_said',
  importance: 5, text: 'placeholder', ...overrides,
});

test('the owner summary cites household facts only and never a secret', async t => {
  const store = open(t);
  const pune = store.add(fact({ text: 'Owner lives in Pune', importance: 8 }));
  const chai = store.add(fact({ text: 'Owner likes masala chai', importance: 4 }));
  store.add(fact({ text: 'Owner is planning a surprise party for Vyomara', secretFrom: ['vyomara'], importance: 9 }));
  store.add(fact({ owner: 'vyom', visibility: 'private', text: 'Owner told only Vyom about the job switch', importance: 9 }));
  const [owner] = await rebuildSummaries({ store, signal });
  assert.ok(owner?.written);
  assert.equal(owner.by, 'rules');
  assert.equal(owner.written.visibility, 'household');
  assert.equal(owner.written.owner, 'shared');
  assert.deepEqual([...owner.written.derivedFromIds!].sort(), [pune.id, chai.id].sort());
  assert.match(owner.written.text, /^Owner ke baare mein \(weekly summary\): Owner lives in Pune; Owner likes masala chai$/u);
  assert.doesNotMatch(owner.written.text, /surprise|job switch/u);
});

test('a twin summary inherits the strictest visibility of its sources and only that twin sees a private one', async t => {
  const store = open(t);
  store.add(fact({ owner: 'vyomara', subject: 'vyomara', visibility: 'twin_shared', text: 'Vyomara loves rainy evenings' }));
  store.add(fact({ owner: 'vyom', subject: 'vyomara', visibility: 'private', text: 'Vyom thinks Vyomara was upset on Monday' }));
  const result = await rebuildSummary({ store, target: { kind: 'twin', twin: 'vyom' }, signal });
  assert.ok(result.written);
  assert.equal(result.written.owner, 'vyom');
  assert.equal(result.written.subject, 'vyomara');
  assert.equal(result.written.visibility, 'private');
  assert.ok(store.visibleTo('vyom').some(item => item.id === result.written!.id));
  assert.ok(!store.visibleTo('vyomara').some(item => item.id === result.written!.id), 'Vyomara never sees Vyom\'s private summary');
});

test('a rebuild with the same sources is skipped; new sources supersede the old summary (kept as history)', async t => {
  const store = open(t);
  store.add(fact({ text: 'Owner works on the shop project' }));
  const first = await rebuildSummary({ store, target: { kind: 'owner' }, signal });
  assert.equal((await rebuildSummary({ store, target: { kind: 'owner' }, signal })).skipped, 'unchanged');
  store.add(fact({ text: 'Owner started learning React' }));
  const second = await rebuildSummary({ store, target: { kind: 'owner' }, signal });
  assert.ok(second.written);
  assert.equal(second.written.supersedesId, first.written!.id);
  const live = store.visibleTo('vyom').filter(item => item.kind === 'reflection');
  assert.deepEqual(live.map(item => item.id), [second.written.id], 'one live summary, and a summary is never its own source');
  assert.equal((await rebuildSummary({ store, target: { kind: 'twin', twin: 'vyomara' }, signal })).skipped, 'no-sources');
});

test('the model text is used only when it is clean; otherwise the rules summary', async t => {
  const store = open(t);
  store.add(fact({ text: 'Owner lives in Pune' }));
  const secretLeak = store.add(fact({ text: 'Owner is planning a surprise party for Vyomara', secretFrom: ['vyomara'] }));
  const leaky = await rebuildSummary({
    store, target: { kind: 'owner' }, signal, writer: async () => 'Owner Pune mein rehte hain aur surprise party for Vyomara plan kar rahe hain.',
  });
  assert.equal(leaky.by, 'rules');
  assert.doesNotMatch(leaky.written!.text, /surprise/u);
  assert.equal(usableSummary('मालिक पुणे में', []), undefined, 'no Devanagari');
  assert.equal(usableSummary('Owner ka OTP 482913 hai', []), undefined, 'no secrets');
  assert.ok(secretLeak.id);
  store.add(fact({ text: 'Owner likes chess' }));
  const clean = await rebuildSummary({ store, target: { kind: 'owner' }, signal, writer: async () => 'Owner Pune mein rehte hain aur chess pasand karte hain.' });
  assert.equal(clean.by, 'model');
  assert.equal(clean.written!.text, 'Owner Pune mein rehte hain aur chess pasand karte hain.');
});
