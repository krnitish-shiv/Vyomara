/**
 * Incognito end to end through runRequest against a fake local Ollama: the
 * model calls `remember`, the tool result refuses it, memory.db is left as it
 * was, and the system prompt and tool list stay identical to a normal request
 * (the prompt cache holds); only the per-turn context says incognito.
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
import { INCOGNITO_REFUSAL } from '../src/empire/memory/twin-memory.ts';
import { MemoryItemStore } from '../src/storage/memory-items.ts';

const WORKER = 'fake-worker:14b';

interface SeenRequest {
  readonly system: string;
  readonly tools: string;
  readonly user: string;
  readonly toolResult?: string;
}

function fakeOllama(seen: SeenRequest[], fact: () => string): Promise<{ server: Server; url: string }> {
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => { raw += chunk; });
    request.on('end', () => {
      const body = raw ? JSON.parse(raw) as {
        model?: string;
        messages?: { role: string; content?: string }[];
        tools?: unknown[];
      } : {};
      response.setHeader('content-type', 'application/json');
      if (request.url === '/api/show') {
        response.end(JSON.stringify({ capabilities: ['completion', 'tools'] }));
        return;
      }
      const reply = (message: Record<string, unknown>) =>
        response.end(`${JSON.stringify({ model: body.model, message: { role: 'assistant', content: '', ...message }, done: true })}\n`);
      if (body.model !== WORKER) return reply({ content: 'Haan ji.' });
      const messages = body.messages ?? [];
      const toolResult = [...messages].reverse().find(message => message.role === 'tool')?.content;
      seen.push({
        system: messages.find(message => message.role === 'system')?.content ?? '',
        tools: JSON.stringify(body.tools ?? []),
        user: [...messages].reverse().find(message => message.role === 'user')?.content ?? '',
        ...(toolResult === undefined ? {} : { toolResult }),
      });
      if (toolResult !== undefined) return reply({ content: 'Theek hai.' });
      return reply({ tool_calls: [{ function: { name: 'remember', arguments: { text: fact() } } }] });
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    resolve({ server, url: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}` });
  }));
}

test('an incognito request leaves memory.db unchanged and the model sees the refusal', async t => {
  const root = mkdtempSync(join(tmpdir(), 'vyomara-request-incognito-'));
  const seen: SeenRequest[] = [];
  let fact = 'The user likes chai.';
  const { server, url } = await fakeOllama(seen, () => fact);
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const config = loadConfig({ VYOM_DATA_DIR: root, VYOM_OLLAMA_BASE_URL: url, VYOM_OLLAMA_MODEL: WORKER });
  const logger = createLogger(() => {});

  await runRequest('yaad rakhna, mujhe chai pasand hai', AbortSignal.timeout(20_000), config, logger);
  const readAll = () => {
    const store = new MemoryItemStore(root);
    try {
      return store.all();
    } finally {
      store.close();
    }
  };
  const before = readAll();
  assert.deepEqual(before.map(item => item.text), ['The user likes chai.']);
  const normal = seen.find(request => request.toolResult === undefined)!;
  assert.doesNotMatch(normal.user, /Incognito/u);

  seen.length = 0;
  fact = 'The user likes coffee.';
  const result = await runRequest('yaad rakhna, mujhe coffee aur chai pasand hai', AbortSignal.timeout(20_000), config, logger, { incognito: true });
  assert.equal(result.response.includes('Theek hai.'), true);
  assert.deepEqual(readAll(), before, 'no new item, no access count bumped');

  const first = seen.find(request => request.toolResult === undefined)!;
  const after = seen.find(request => request.toolResult !== undefined)!;
  assert.match(first.user, /Incognito: nothing you hear now is remembered\./u);
  assert.ok(after.toolResult?.includes(INCOGNITO_REFUSAL), 'the tool result carries the refusal');
  assert.equal(first.system, normal.system, 'the system prompt does not change in incognito');
  assert.equal(first.tools, normal.tools, 'the tool list does not change in incognito');
});
