/**
 * Spec §8 door and §3.3 identity reminder, end to end through runRequest
 * against a fake local Ollama: a twin called by name answers (identity, ledger
 * twin, answeredBy); a mention does not switch; the system prompt and tool
 * list stay identical across twins and turns; turn 20 carries the reminder.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { runRequest } from '../src/app/application.ts';
import { loadConfig, type AppConfig } from '../src/config/config.ts';
import { createLogger } from '../src/diagnostics/logger.ts';
import { LedgerStore } from '../src/empire/ledger/index.ts';

interface SeenChat {
  readonly system: string;
  readonly tools: string;
  readonly lastUser: string;
}

function fakeOllama(seen: SeenChat[]): Promise<{ server: Server; url: string }> {
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => { raw += chunk; });
    request.on('end', () => {
      const body = raw ? JSON.parse(raw) as { model?: string; tools?: unknown; messages?: { role: string; content: string }[] } : {};
      response.setHeader('content-type', 'application/json');
      if (request.url === '/api/show') {
        response.end(JSON.stringify({ capabilities: ['completion', 'tools'] }));
        return;
      }
      const messages = body.messages ?? [];
      seen.push({
        system: messages.find(message => message.role === 'system')?.content ?? '',
        tools: JSON.stringify(body.tools ?? []),
        lastUser: messages.filter(message => message.role === 'user').at(-1)?.content ?? '',
      });
      response.end(`${JSON.stringify({ model: body.model, message: { role: 'assistant', content: 'Main theek hoon, aap batao?' }, done: true })}\n`);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    resolve({ server, url: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}` });
  }));
}

async function setup(t: TestContext, talker = 'off'): Promise<{ config: AppConfig; seen: SeenChat[]; root: string }> {
  const root = mkdtempSync(join(tmpdir(), 'vyomara-request-door-'));
  const seen: SeenChat[] = [];
  const { server, url } = await fakeOllama(seen);
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  // Talker off by default: every turn goes to the worker, so the per-turn context is visible.
  const config = loadConfig({ VYOM_DATA_DIR: root, VYOM_OLLAMA_BASE_URL: url, VYOM_OLLAMA_MODEL: 'fake-worker:14b', VYOM_TALKER_MODEL: talker });
  return { config, seen, root };
}

const logger = createLogger(() => {});
const signal = (): AbortSignal => AbortSignal.timeout(20_000);

test('"Vyomara, kaise ho?" while Vyom is active is answered by Vyomara; a mention does not switch', async t => {
  const { config, seen, root } = await setup(t);

  const called = await runRequest('Vyomara, kaise ho?', signal(), config, logger, {
    persona: 'vyom',
    character: 'Vyom character',
    characters: { vyom: 'Vyom character', vyomara: 'Vyomara character' },
  });
  assert.equal(called.answeredBy, 'vyomara');
  assert.match(seen.at(-1)!.lastUser, /You are Vyomara \(female/u);
  assert.match(seen.at(-1)!.lastUser, /Who you are \(Vyomara, female/u);
  assert.match(seen.at(-1)!.lastUser, /Vyomara character/u);
  assert.doesNotMatch(seen.at(-1)!.lastUser, /Vyom character/u);

  const mention = await runRequest('Vyomara kaisi hai?', signal(), config, logger, { persona: 'vyom', sessionId: called.sessionId });
  assert.equal(mention.answeredBy, 'vyom');
  assert.match(seen.at(-1)!.lastUser, /You are Vyom \(male/u);

  const secret = await runRequest('Vyom ko mat batana, kal party hai', signal(), config, logger, { persona: 'vyomara' });
  assert.equal(secret.answeredBy, 'vyomara');

  const store = new LedgerStore(root);
  t.after(() => store.close());
  assert.deepEqual(store.recent().map(task => task.twin), ['vyomara', 'vyom', 'vyomara']);
  // Both twins share one cached prefix: the system prompt and tools never change.
  assert.equal(new Set(seen.map(chat => chat.system)).size, 1);
  assert.equal(new Set(seen.map(chat => chat.tools)).size, 1);
});

test('small talk to the other twin by name goes to the talker as that twin', async t => {
  const { config, seen } = await setup(t, 'fake-talker:4b');
  const result = await runRequest('Vyomara, kaise ho?', signal(), config, logger, { persona: 'vyom' });
  assert.equal(result.answeredBy, 'vyomara');
  assert.match(seen.at(-1)!.system, /^You are Vyomara/u);
});

test('without a persona the conversation keeps the twin last called by name', async t => {
  const { config } = await setup(t);
  const first = await runRequest('Vyomara, sun rahi ho?', signal(), config, logger);
  assert.equal(first.answeredBy, 'vyomara');
  const next = await runRequest('aaj ka din kaisa hai', signal(), config, logger, { sessionId: first.sessionId });
  assert.equal(next.answeredBy, 'vyomara');
});

test('the 20th user turn carries the identity reminder at the end of its context; the system prompt stays the same', async t => {
  const { config, seen } = await setup(t);
  let sessionId: string | undefined;
  for (let turn = 1; turn <= 20; turn += 1) {
    const result = await runRequest(`sawaal number ${turn} ka jawab do`, signal(), config, logger, {
      persona: 'vyomara',
      ...(sessionId === undefined ? {} : { sessionId }),
    });
    sessionId = result.sessionId;
    const context = seen.at(-1)!.lastUser;
    if (turn < 20) assert.doesNotMatch(context, /Reminder: you are/u, `turn ${turn}`);
    else assert.match(context, /Reminder: you are Vyomara \(female[^\n]*\nYour style markers: acha suno[^\n]*\n\nsawaal number 20/u);
  }
  assert.equal(new Set(seen.map(chat => chat.system)).size, 1);
  assert.equal(new Set(seen.map(chat => chat.tools)).size, 1);
});
