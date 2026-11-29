/** Spec §4.2 and phase 1: the access rule leaks nothing, whatever is searched. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MemoryItemStore, strictestVisibility, type NewMemoryItem } from '../src/storage/memory-items.ts';

function store(t: { after: (fn: () => void) => void }): MemoryItemStore {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-memory-'));
  const memory = new MemoryItemStore(dir);
  t.after(() => {
    memory.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return memory;
}

const base: Omit<NewMemoryItem, 'owner' | 'visibility' | 'text'> = {
  kind: 'fact', subject: 'user', heardBy: ['vyom'], source: 'user_said', importance: 5,
};

test('each twin sees its own vault, shared items, and only what the other twin shares', t => {
  const memory = store(t);
  memory.add({ ...base, owner: 'vyom', visibility: 'private', text: 'Owner told Vyom about the surprise party plan' });
  memory.add({ ...base, owner: 'vyomara', visibility: 'private', text: 'Owner told Vyomara about the gift idea for mom' });
  memory.add({ ...base, owner: 'vyomara', visibility: 'twin_shared', text: 'Vyomara thinks the owner likes trains' });
  memory.add({ ...base, owner: 'shared', visibility: 'household', text: 'Owner lives in Pune and likes chai' });

  const vyom = memory.visibleTo('vyom').map(item => item.text);
  assert.ok(vyom.includes('Owner told Vyom about the surprise party plan'));
  assert.ok(vyom.includes('Vyomara thinks the owner likes trains'));
  assert.ok(vyom.includes('Owner lives in Pune and likes chai'));
  assert.ok(!vyom.some(text => text.includes('gift idea')), 'Vyom must not read Vyomara’s vault');

  const vyomara = memory.visibleTo('vyomara').map(item => item.text);
  assert.ok(!vyomara.some(text => text.includes('surprise party')), 'Vyomara must not read Vyom’s vault');
  assert.ok(vyomara.includes('Owner told Vyomara about the gift idea for mom'));
});

test('search never returns a private or secret item to the wrong twin, even for its exact words', t => {
  const memory = store(t);
  memory.add({ ...base, owner: 'vyomara', visibility: 'private', text: 'gift idea for mom is a silver bracelet' });
  memory.add({ ...base, owner: 'shared', visibility: 'household', secretFrom: ['vyom'], text: 'Owner is planning a surprise for Vyom birthday' });
  memory.add({ ...base, owner: 'shared', visibility: 'household', text: 'Owner birthday is in March' });

  for (const query of ['gift idea mom silver bracelet', 'surprise Vyom birthday', 'birthday']) {
    const found = memory.search('vyom', query).map(item => item.text);
    assert.ok(!found.some(text => text.includes('bracelet')), `leak of Vyomara's vault for "${query}"`);
    assert.ok(!found.some(text => text.includes('surprise')), `leak of a secret for "${query}"`);
  }
  assert.deepEqual(memory.search('vyom', 'birthday').map(item => item.text), ['Owner birthday is in March']);
  assert.equal(memory.search('vyomara', 'surprise birthday').length, 2);
});

test('derived items inherit the strictest visibility and secrets of their sources', t => {
  const memory = store(t);
  const secret = memory.add({ ...base, owner: 'vyomara', visibility: 'private', text: 'Owner feels stressed about the exam' });
  const shared = memory.add({ ...base, owner: 'vyomara', visibility: 'twin_shared', text: 'Owner studies late at night' });
  const reflection = memory.add({
    ...base, kind: 'reflection', source: 'reflection', owner: 'vyomara', visibility: 'twin_shared',
    text: 'Owner is under exam pressure and needs rest', derivedFromIds: [secret.id, shared.id],
  });
  assert.equal(reflection.visibility, 'private');
  assert.ok(!memory.visibleTo('vyom').some(item => item.id === reflection.id));
  assert.equal(strictestVisibility(['household', 'twin_shared']), 'twin_shared');
});

test('forgetting cascades to derived items and removes them from search; updates keep history', t => {
  const memory = store(t);
  const fact = memory.add({ ...base, owner: 'shared', visibility: 'household', text: 'Owner works at a startup' });
  const derived = memory.add({ ...base, kind: 'reflection', source: 'reflection', owner: 'shared', visibility: 'household', text: 'Owner has long startup work days', derivedFromIds: [fact.id] });
  assert.deepEqual([...memory.forget(fact.id)].sort(), [fact.id, derived.id].sort());
  assert.equal(memory.search('vyom', 'startup').length, 0);

  const old = memory.add({ ...base, owner: 'shared', visibility: 'household', text: 'Owner lives in Pune' });
  const moved = memory.supersede(old.id, { ...base, owner: 'shared', visibility: 'household', text: 'Owner lives in Bengaluru' });
  assert.equal(moved.supersedesId, old.id);
  assert.ok(memory.get(old.id)?.validTo, 'the old fact keeps its history');
  assert.deepEqual(memory.search('vyom', 'lives').map(item => item.text), ['Owner lives in Bengaluru']);

  const hidden = memory.add({ ...base, owner: 'shared', visibility: 'household', text: 'Owner likes cricket' });
  memory.setHidden(hidden.id, true);
  assert.equal(memory.search('vyomara', 'cricket').length, 0);
});
