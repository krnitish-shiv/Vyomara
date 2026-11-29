import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openTwinMemory } from '../src/empire/memory/twin-memory.ts';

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
