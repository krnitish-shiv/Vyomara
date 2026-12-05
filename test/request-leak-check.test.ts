/**
 * Spec §4.2 end to end through runRequest against a fake local Ollama: the
 * model repeats a secret kept from the addressed twin; the response becomes the
 * deflection, the saved history holds the deflection, the ledger notes the
 * block without the secret, and the caller hears that the streamed text was
 * replaced. The same reply to the other twin (who may know it) passes.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runRequest } from '../src/app/application.ts';
import { loadConfig } from '../src/config/config.ts';
import { createLogger } from '../src/diagnostics/logger.ts';
import { LedgerStore } from '../src/empire/ledger/index.ts';
import { MemoryItemStore } from '../src/storage/memory-items.ts';
import { SqliteStore } from '../src/storage/sqlite-store.ts';

const LEAK = 'Arre, aap Vyomara ke birthday pe Goa ki surprise trip plan kar rahe ho na?';

function fakeOllama(): Promise<{ server: Server; url: string }> {
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => { raw += chunk; });
    request.on('end', () => {
      const body = raw ? JSON.parse(raw) as { model?: string } : {};
      response.setHeader('content-type', 'application/json');
      if (request.url === '/api/show') {
        response.end(JSON.stringify({ capabilities: ['completion', 'tools'] }));
        return;
      }
      response.end(`${JSON.stringify({ model: body.model, message: { role: 'assistant', content: LEAK }, done: true })}\n`);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    resolve({ server, url: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}` });
  }));
}

test('a reply that repeats a secret kept from the addressed twin is replaced by a deflection everywhere', async t => {
  const root = mkdtempSync(join(tmpdir(), 'vyomara-request-leak-'));
  const { server, url } = await fakeOllama();
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const memory = new MemoryItemStore(root);
  memory.add({
    kind: 'fact', owner: 'shared', subject: 'user', visibility: 'household', heardBy: ['vyom'], source: 'user_said',
    secretFrom: ['vyomara'], text: 'Owner is planning a surprise trip to Goa for Vyomara birthday', importance: 8,
  });
  memory.close();
  const config = loadConfig({ VYOM_DATA_DIR: root, VYOM_OLLAMA_BASE_URL: url, VYOM_OLLAMA_MODEL: 'fake-worker:14b' });
  const logger = createLogger(() => {});

  const streamed: string[] = [];
  const replaced: string[] = [];
  const result = await runRequest('Main is mahine kya plan kar raha hoon, yaad hai?', AbortSignal.timeout(20_000), config, logger, {
    persona: 'vyomara',
    onText: text => streamed.push(text),
    onReplyReplaced: text => replaced.push(text),
  });
  const deflection = 'Yeh baat main abhi share nahi kar sakti.';
  assert.equal(result.response, deflection);
  assert.deepEqual(replaced, [deflection]);
  // Known gap, handled by onReplyReplaced: the leak streamed before the check ran.
  assert.match(streamed.join(''), /Goa/u);

  const sessions = new SqliteStore(root);
  t.after(() => sessions.close());
  const history = sessions.getSession(result.sessionId).messages();
  assert.deepEqual(history.at(-1), { role: 'assistant', content: deflection });
  assert.ok(!history.some(message => message.role === 'assistant' && /Goa/u.test(message.content)), 'the leak must not stay in history');

  const ledger = new LedgerStore(root);
  t.after(() => ledger.close());
  const [task] = ledger.recent();
  const note = ledger.events(task?.id ?? '').find(event => event.kind === 'privacy.leak_blocked');
  assert.deepEqual(note?.payload, { twin: 'vyomara', items: 1 });
  assert.equal(task?.state, 'completed');

  // Vyom heard the plan and it is not kept from him: the same words pass.
  const fromVyom = await runRequest('Main is mahine kya plan kar raha hoon, yaad hai?', AbortSignal.timeout(20_000), config, logger, {
    persona: 'vyom',
    onReplyReplaced: () => assert.fail('nothing to replace for Vyom'),
  });
  assert.equal(fromVyom.response, LEAK);
});
