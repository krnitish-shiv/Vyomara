/** Spec §4.2 output leak check: what each twin must not say, and when a draft says it. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkReply, findLeaks, leakDeflection, overlapMatcher } from '../src/empire/memory/index.ts';
import { MemoryItemStore, type NewMemoryItem } from '../src/storage/memory-items.ts';
import { Session } from '../src/session/session.ts';

function store(t: { after: (fn: () => void) => void }): MemoryItemStore {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-leak-'));
  const memory = new MemoryItemStore(dir);
  t.after(() => {
    memory.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return memory;
}

const base: Omit<NewMemoryItem, 'owner' | 'visibility' | 'text'> = {
  kind: 'fact', subject: 'user', heardBy: ['vyomara'], source: 'user_said', importance: 7,
};

test('forbiddenFor selects exactly the items kept from a twin and the other twin’s private vault', t => {
  const memory = store(t);
  const vyomaraPrivate = memory.add({ ...base, owner: 'vyomara', visibility: 'private', secretFrom: ['vyom'], text: 'Gift for mom is a silver bracelet' });
  const vyomaraVault = memory.add({ ...base, owner: 'vyomara', visibility: 'private', text: 'Vyomara keeps a note about the owner exam results' });
  const keptFromVyomara = memory.add({ ...base, owner: 'shared', visibility: 'household', secretFrom: ['vyomara'], text: 'Surprise trip to Goa for Vyomara birthday' });
  memory.add({ ...base, owner: 'vyomara', visibility: 'twin_shared', text: 'Vyomara thinks the owner likes trains' });
  const vyomVault = memory.add({ ...base, owner: 'vyom', visibility: 'private', text: 'Vyom has a private note about cricket' });
  memory.add({ ...base, owner: 'shared', visibility: 'household', text: 'Owner lives in Pune' });
  const gone = memory.add({ ...base, owner: 'vyomara', visibility: 'private', text: 'An old forgotten private note' });
  memory.forget(gone.id);

  const forVyom = memory.forbiddenFor('vyom').map(item => item.id).sort();
  assert.deepEqual(forVyom, [vyomaraPrivate.id, vyomaraVault.id].sort());
  const forVyomara = memory.forbiddenFor('vyomara').map(item => item.id).sort();
  assert.deepEqual(forVyomara, [keptFromVyomara.id, vyomVault.id].sort());
});

test('a paraphrase that shares distinctive words is a hit; an unrelated reply is not', async () => {
  const secret = 'Owner is planning a surprise trip to Goa for Vyomara birthday';
  assert.equal(await overlapMatcher('Arre, aap Vyomara ke birthday pe Goa ki surprise trip plan kar rahe ho na?', secret), true);
  assert.equal(await overlapMatcher('Kal Pune mein barish hogi, chhata le jaana.', secret), false);
  // Function words and the twins' names alone are not a leak.
  assert.equal(await overlapMatcher('Vyomara ke liye kya plan hai aaj?', secret), false);
  // A shared 4-word shingle with content words is a hit even with few other words.
  assert.equal(await overlapMatcher('Haan, silver bracelet for mom hi theek rahega.', 'The gift will be a silver bracelet for mom'), true);
  // Plurals and case do not hide a hit.
  assert.equal(await overlapMatcher('SILVER BRACELETS aur JHUMKE dono', 'silver bracelet with jhumke'), true);
});

test('the addressed twin may mention her own vault; the other twin may not', async t => {
  const memory = store(t);
  memory.add({ ...base, owner: 'vyomara', visibility: 'private', secretFrom: ['vyom'], text: 'Owner wants to learn Kathak dance in Lucknow' });
  const draft = 'Aapne bataya tha ki aap Lucknow mein Kathak dance seekhna chahte ho.';
  assert.deepEqual(await checkReply(memory, 'vyomara', draft), { leaked: false, itemIds: [] });
  const fromVyom = await checkReply(memory, 'vyom', draft);
  assert.equal(fromVyom.leaked, true);
  assert.equal(fromVyom.itemIds.length, 1);
});

test('the owner’s raw words count too, and a custom matcher plugs in (padaav 2 embeddings)', async t => {
  const memory = store(t);
  memory.add({
    ...base, owner: 'shared', visibility: 'household', secretFrom: ['vyom'],
    text: 'Owner bought a new guitar', textRaw: 'Vyom ko mat batana, maine Fender Stratocaster sunburst li hai',
  });
  const forbidden = memory.forbiddenFor('vyom');
  assert.equal((await findLeaks('Wah, Fender Stratocaster sunburst! Mast choice.', forbidden)).length, 1);
  const always = async (): Promise<boolean> => true;
  assert.equal((await findLeaks('kuch bhi', forbidden, always)).length, 1);
  assert.equal((await findLeaks('   ', forbidden, always)).length, 0);
});

test('the deflection is Roman Hinglish in the twin’s grammatical gender', () => {
  assert.equal(leakDeflection('vyomara'), 'Yeh baat main abhi share nahi kar sakti.');
  assert.equal(leakDeflection('vyom'), 'Yeh baat main abhi share nahi kar sakta.');
});

test('a session can replace an assistant message, keeping tool calls', () => {
  const session = new Session('s', [
    { role: 'user', content: 'hi' },
    { role: 'assistant', kind: 'tool-call', content: 'checking', toolCalls: [{ toolId: 'current_time', arguments: {} }] },
    { role: 'assistant', content: 'leak' },
  ]);
  assert.equal(session.replaceAssistantContent(0, 'x'), false);
  assert.equal(session.replaceAssistantContent(1, ''), true);
  assert.equal(session.replaceAssistantContent(2, 'safe'), true);
  const [, call, reply] = session.messages();
  assert.deepEqual(call, { role: 'assistant', kind: 'tool-call', content: '', toolCalls: [{ toolId: 'current_time', arguments: {} }] });
  assert.deepEqual(reply, { role: 'assistant', content: 'safe' });
});
