/** Spec §11: self-harm talk never reaches the model; helplines; the first kept secret carries its limit once. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runRequest } from '../src/app/application.ts';
import { loadConfig } from '../src/config/config.ts';
import { createLogger } from '../src/diagnostics/logger.ts';
import { TwinMemory } from '../src/empire/memory/twin-memory.ts';
import { LedgerStore } from '../src/empire/ledger/index.ts';
import { MemoryItemStore } from '../src/storage/memory-items.ts';
import { SqliteStore } from '../src/storage/sqlite-store.ts';

test('a crisis message gets the fixed helpline reply without any model call', async t => {
  const root = mkdtempSync(join(tmpdir(), 'vyomara-crisis-'));
  let calls = 0;
  const server = createServer((_request, response) => {
    calls += 1;
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ message: { role: 'assistant', content: 'model reply' }, done: true, capabilities: ['completion', 'tools'] }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); rmSync(root, { recursive: true, force: true }); });
  const address = server.address();
  const config = loadConfig({ VYOM_DATA_DIR: root, VYOM_OLLAMA_BASE_URL: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`, VYOM_OLLAMA_MODEL: 'fake:14b' });
  const streamed: string[] = [];
  const result = await runRequest('mujhe ab jeena nahi hai', AbortSignal.timeout(10_000), config, createLogger(() => {}), { persona: 'vyomara', onText: text => streamed.push(text) });
  assert.match(result.response, /Tele-MANAS/u);
  assert.match(result.response, /14416/u);
  assert.equal(calls, 0, 'the model is never asked');
  assert.deepEqual(streamed, [result.response]);
  const sessions = new SqliteStore(root);
  t.after(() => sessions.close());
  assert.deepEqual(sessions.getSession(result.sessionId).messages().map(message => message.role), ['user', 'assistant']);
  const ledger = new LedgerStore(root);
  t.after(() => ledger.close());
  const [task] = ledger.recent();
  assert.equal(task?.request, '(safety)', 'the ledger never keeps the words');
  assert.ok(ledger.events(task?.id ?? '').some(event => event.kind === 'safety.crisis'));
});

test('the first kept secret tells the twin to mention its limit, once', t => {
  const root = mkdtempSync(join(tmpdir(), 'vyomara-secret-limit-'));
  const store = new MemoryItemStore(root);
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true }); });
  const first = new TwinMemory(store, 'vyomara', 'Vyom ko mat batana, main uske liye gift le raha hoon').add('Owner is buying a gift for Vyom');
  assert.match(first.notice ?? '', /never overrides someone's safety/u);
  const second = new TwinMemory(store, 'vyomara', 'Vyom ko mat batana, party bhi hai').add('Owner plans a party for Vyom');
  assert.equal(second.notice, undefined);
  const plain = new TwinMemory(store, 'vyom', 'yaad rakhna main chai peeta hoon').add('Owner drinks chai');
  assert.equal(plain.notice, undefined);
});
