/**
 * End to end through runRequest against a fake local Ollama: the Resources
 * governor stops a looping model honestly and the ledger records it (task
 * resumable, budget and loop events); Deep work runs the deep model with no
 * talker and falls back to the normal worker when the deep model is missing.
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

interface Seen {
  readonly model: string;
  readonly numCtx: number | undefined;
}

function fakeOllama(seen: Seen[], behaviour: { readonly missing?: string; readonly loop?: boolean }): Promise<{ server: Server; url: string }> {
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => { raw += chunk; });
    request.on('end', () => {
      const body = raw ? JSON.parse(raw) as { model?: string; options?: { num_ctx?: number }; messages?: { role: string }[] } : {};
      response.setHeader('content-type', 'application/json');
      if (request.url === '/api/show') {
        response.end(JSON.stringify({ capabilities: ['completion', 'tools'] }));
        return;
      }
      seen.push({ model: String(body.model), numCtx: body.options?.num_ctx });
      if (body.model === behaviour.missing) {
        response.statusCode = 404;
        response.end(JSON.stringify({ error: `model "${body.model}" not found, try pulling it first` }));
        return;
      }
      const reply = (message: Record<string, unknown>) =>
        response.end(`${JSON.stringify({ model: body.model, message: { role: 'assistant', content: '', ...message }, done: true })}\n`);
      if (body.model === TALKER) return reply({ content: 'Talker here.' });
      if (behaviour.loop) return reply({ tool_calls: [{ function: { name: 'calculate', arguments: { expression: '6*7' } } }] });
      return reply({ content: `Worker ${body.model} here.` });
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    resolve({ server, url: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}` });
  }));
}

test('a looping model is stopped by the governor; the task stays resumable and the ledger says why', async t => {
  const root = mkdtempSync(join(tmpdir(), 'vyomara-request-governor-'));
  const seen: Seen[] = [];
  const { server, url } = await fakeOllama(seen, { loop: true });
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const config = loadConfig({ VYOM_DATA_DIR: root, VYOM_OLLAMA_BASE_URL: url, VYOM_OLLAMA_MODEL: 'fake-worker:14b', VYOM_TALKER_MODEL: 'off' });
  const result = await runRequest('6 guna 7 kitna hota hai? check karte raho', AbortSignal.timeout(20_000), config, createLogger(() => {}));
  assert.match(result.response, /loop na bane/u);
  assert.ok(seen.length <= 6, `the model was asked ${seen.length} times, not up to the 40-step limit`);

  const store = new LedgerStore(root);
  t.after(() => store.close());
  const [task] = store.recent();
  assert.equal(task?.state, 'input_required', 'stopped, not completed: offered for continue');
  const kinds = store.events(task?.id ?? '').map(event => event.kind);
  assert.ok(kinds.includes('loop.stopped'));
  assert.ok(kinds.includes('task.paused'));
  assert.equal(store.unfinished()[0]?.id, task?.id);
});

test('Deep work: the deep model at 16k answers, the talker is off, and the ledger notes the mode', async t => {
  const root = mkdtempSync(join(tmpdir(), 'vyomara-request-deep-'));
  const seen: Seen[] = [];
  const { server, url } = await fakeOllama(seen, {});
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const config = loadConfig({
    VYOM_DATA_DIR: root,
    VYOM_OLLAMA_BASE_URL: url,
    VYOM_OLLAMA_MODEL: 'fake-worker:14b',
    VYOM_TALKER_MODEL: TALKER,
    VYOM_MODE: 'deep',
    VYOM_DEEP_MODEL: 'fake-deep:26b',
  });
  const result = await runRequest('hi', AbortSignal.timeout(20_000), config, createLogger(() => {}));
  assert.equal(result.response, 'Worker fake-deep:26b here.');
  assert.ok(seen.every(call => call.model !== TALKER), 'no talker in Deep work');
  assert.ok(seen.every(call => call.numCtx === 16_384));
  const store = new LedgerStore(root);
  t.after(() => store.close());
  const [task] = store.recent();
  assert.ok(store.events(task?.id ?? '').some(event => event.kind === 'mode' && event.payload.model === 'fake-deep:26b'));
});

test('Deep work with the deep model missing falls back to the normal worker, visibly (tier 2)', async t => {
  const root = mkdtempSync(join(tmpdir(), 'vyomara-request-deep-fallback-'));
  const seen: Seen[] = [];
  const { server, url } = await fakeOllama(seen, { missing: 'vyom-deep' });
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const config = loadConfig({ VYOM_DATA_DIR: root, VYOM_OLLAMA_BASE_URL: url, VYOM_OLLAMA_MODEL: 'fake-worker:14b', VYOM_TALKER_MODEL: 'off', VYOM_MODE: 'deep' });
  const result = await runRequest('ek function likho', AbortSignal.timeout(20_000), config, createLogger(() => {}));
  assert.equal(result.response, 'Worker fake-worker:14b here.');
  assert.deepEqual(seen.map(call => call.model), ['vyom-deep', 'fake-worker:14b']);
  const store = new LedgerStore(root);
  t.after(() => store.close());
  const [task] = store.recent();
  assert.equal(task?.state, 'completed');
  const fallback = store.events(task?.id ?? '').find(event => event.kind === 'fallback.engine');
  assert.deepEqual(fallback?.payload, { from: 'vyom-deep', to: 'fake-worker:14b', reason: 'model-not-found' });
});
