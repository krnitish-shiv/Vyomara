/**
 * End to end through runRequest against a fake local Ollama: a tool request
 * reaches the caller's activity listener and the ledger exactly once per event
 * (no recursion), and small talk is answered by the talker model.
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

const TALKER = 'fake-talker:4b';

function fakeOllama(seenModels: string[]): Promise<{ server: Server; url: string }> {
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => { raw += chunk; });
    request.on('end', () => {
      const body = raw ? JSON.parse(raw) as { model?: string; messages?: { role: string }[] } : {};
      response.setHeader('content-type', 'application/json');
      if (request.url === '/api/show') {
        response.end(JSON.stringify({ capabilities: ['completion', 'tools'] }));
        return;
      }
      seenModels.push(String(body.model));
      const reply = (message: Record<string, unknown>) =>
        response.end(`${JSON.stringify({ model: body.model, message: { role: 'assistant', content: '', ...message }, done: true })}\n`);
      if (body.model === TALKER) return reply({ content: 'Main badhiya hoon, aap sunao?' });
      if (body.messages?.some(message => message.role === 'tool')) return reply({ content: 'Abhi das baje hain.' });
      return reply({ tool_calls: [{ function: { name: 'current_time', arguments: {} } }] });
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    resolve({ server, url: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}` });
  }));
}

test('a tool request reaches the listener and the ledger once per event, and small talk goes to the talker', async t => {
  const root = mkdtempSync(join(tmpdir(), 'vyomara-request-ledger-'));
  const seenModels: string[] = [];
  const { server, url } = await fakeOllama(seenModels);
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const config = loadConfig({
    VYOM_DATA_DIR: root,
    VYOM_OLLAMA_BASE_URL: url,
    VYOM_OLLAMA_MODEL: 'fake-worker:14b',
    VYOM_TALKER_MODEL: TALKER,
  });
  const logger = createLogger(() => {});

  const activity: string[] = [];
  const work = await runRequest('Abhi kitne baje hain?', AbortSignal.timeout(20_000), config, logger, {
    onToolActivity: event => activity.push(`${event.toolId}:${event.status}`),
  });
  assert.match(work.response, /das baje/u);
  assert.deepEqual(activity, ['current_time:running', 'current_time:done']);

  const chat = await runRequest('hi', AbortSignal.timeout(20_000), config, logger, { sessionId: work.sessionId });
  assert.equal(chat.response, 'Main badhiya hoon, aap sunao?');
  assert.equal(seenModels.at(-1), TALKER);

  const store = new LedgerStore(root);
  t.after(() => store.close());
  const [chatTask, workTask] = store.recent();
  assert.equal(workTask?.state, 'completed');
  assert.equal(workTask?.spent.toolCalls, 1);
  assert.deepEqual(store.events(workTask?.id ?? '').map(event => event.kind), ['tool.running', 'tool.done']);
  assert.equal(chatTask?.state, 'completed');
  assert.deepEqual(store.events(chatTask?.id ?? '').map(event => event.kind), ['route.talker']);
});
