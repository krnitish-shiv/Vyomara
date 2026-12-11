import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { askTwin, shareableBetween } from '../src/app/twin-ask.ts';
import type { ModelProvider } from '../src/engines/llm/index.ts';
import { MemoryItemStore } from '../src/storage/memory-items.ts';

test('the quiet ask sees only what both twins may know, and both remember the exchange', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-twin-ask-'));
  const store = new MemoryItemStore(dir);
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const base = { kind: 'fact' as const, subject: 'user' as const, heardBy: ['vyomara' as const], source: 'user_said' as const, importance: 6 };
  store.add({ ...base, owner: 'shared', visibility: 'household', text: 'The owner prefers trains over flights.' });
  store.add({ ...base, owner: 'vyomara', visibility: 'twin_shared', text: 'Vyomara thinks the owner needs a holiday.' });
  store.add({ ...base, owner: 'vyomara', visibility: 'private', text: 'The owner told Vyomara a private worry about money.' });
  store.add({ ...base, owner: 'shared', visibility: 'household', secretFrom: ['vyom'], text: 'The owner plans a surprise trip for Vyom.' });

  const shared = shareableBetween(store, 'vyom', 'trip holiday trains money surprise');
  assert.ok(shared.includes('The owner prefers trains over flights.'));
  assert.ok(shared.includes('Vyomara thinks the owner needs a holiday.'));
  assert.ok(!shared.some(text => text.includes('money')), 'never the private vault');
  assert.ok(!shared.some(text => text.includes('surprise')), 'never a secret kept from the asker');

  let prompt = '';
  let system = '';
  const provider: ModelProvider = {
    id: 'scripted',
    async complete(messages, _signal, tools, _onText, systemText) {
      assert.deepEqual(tools, []);
      prompt = String(messages[0]?.content);
      system = String(systemText);
      return { kind: 'final', text: 'Haan, trains pasand hain use, aur thoda break bhi chahiye.' };
    },
  };
  const answer = await askTwin({ provider, store, asker: 'vyom', question: 'Owner ko travel mein kya pasand hai?', signal: new AbortController().signal });
  assert.equal(answer, 'Haan, trains pasand hain use, aur thoda break bhi chahiye.');
  assert.match(system, /You are|Who you are \(Vyomara/u);
  assert.ok(!prompt.includes('money') && !prompt.includes('surprise'));

  assert.ok(store.visibleTo('vyom').some(item => item.kind === 'episode' && item.text.startsWith('I asked Vyomara')));
  assert.ok(store.visibleTo('vyomara').some(item => item.kind === 'episode' && item.text.startsWith('Vyom asked me')));
});
