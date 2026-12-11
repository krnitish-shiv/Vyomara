import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { INCOGNITO_REFUSAL, openTwinMemory } from '../src/empire/memory/twin-memory.ts';
import { MemoryItemStore } from '../src/storage/memory-items.ts';

test('remember: a plain fact is shared, "Vyom ko mat batana" stays in Vyomara’s vault', t => {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-twin-memory-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const plain = openTwinMemory(dir, 'vyomara', 'yaad rakhna, mujhe chai pasand hai');
  plain.memory.add('The user likes chai.');
  plain.close();

  const secret = openTwinMemory(dir, 'vyomara', 'Vyom ko mat batana, main uske liye kal gift laane wala hoon');
  secret.memory.add('The user is buying a gift for Vyom.');
  assert.throws(() => secret.memory.add('The user password is hunter2'), /never remembered/u);
  secret.close();

  const vyom = openTwinMemory(dir, 'vyom', 'mujhe kya pasand hai?');
  const vyomSees = vyom.memory.relevant(undefined, undefined, 'gift chai').map(entry => entry.text);
  vyom.close();
  assert.deepEqual(vyomSees, ['The user likes chai.']);

  const vyomara = openTwinMemory(dir, 'vyomara', 'gift ka kya hua?');
  assert.deepEqual(vyomara.memory.relevant(undefined, undefined, 'gift').map(entry => entry.text)[0], 'The user is buying a gift for Vyom.');
  vyomara.close();
});

test('old memories.json is imported once as shared facts, and the file is kept', t => {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-twin-memory-legacy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'memories.json'), JSON.stringify([{ id: 'a', text: 'The user runs tests with pnpm check.', createdAt: '2026-11-01T00:00:00Z' }]));

  const first = openTwinMemory(dir, 'vyom');
  assert.deepEqual(first.memory.list().map(entry => entry.text), ['The user runs tests with pnpm check.']);
  first.memory.remove(first.memory.list()[0]!.id);
  first.close();

  const second = openTwinMemory(dir, 'vyomara');
  assert.deepEqual(second.memory.list(), [], 'a forgotten import does not come back');
  second.close();
});

test('incognito: the twin reads what it knows but remembers nothing and touches nothing', t => {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-twin-memory-incognito-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const normal = openTwinMemory(dir, 'vyom', 'yaad rakhna, mujhe chai pasand hai');
  normal.memory.add('The user likes chai.');
  const before = normal.store.all();
  normal.close();

  const incognito = openTwinMemory(dir, 'vyom', 'yaad rakhna, mujhe coffee pasand hai', { readOnly: true });
  assert.equal(incognito.memory.readOnly, true);
  assert.deepEqual(incognito.memory.relevant(undefined, undefined, 'chai').map(entry => entry.text), ['The user likes chai.']);
  assert.throws(() => incognito.memory.add('The user likes coffee.'), { message: INCOGNITO_REFUSAL });
  assert.throws(() => incognito.memory.remove(before[0]!.id), { message: INCOGNITO_REFUSAL });
  assert.deepEqual(incognito.store.all(), before, 'no new item and no access count bumped');
  incognito.close();
});

test('forget today removes only what was learned since the given time, with the cascade', t => {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-twin-memory-today-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let now = new Date('2026-11-28T10:00:00Z');
  const store = new MemoryItemStore(dir, () => now);
  t.after(() => store.close());
  const base = {
    kind: 'fact', owner: 'shared', subject: 'user', visibility: 'household',
    heardBy: ['vyom'], source: 'user_said', importance: 5,
  } as const;
  const old = store.add({ ...base, text: 'Yesterday fact.' });
  now = new Date('2026-11-29T09:00:00Z');
  const fresh = store.add({ ...base, text: 'Today fact.' });
  const derived = store.add({ ...base, kind: 'reflection', text: 'Derived.', derivedFromIds: [fresh.id] });
  const forgotten = store.forgetLearnedSince('2026-11-29T00:00:00.000Z');
  assert.deepEqual(new Set(forgotten), new Set([fresh.id, derived.id]));
  assert.deepEqual(store.all().map(item => item.id), [old.id]);
});
