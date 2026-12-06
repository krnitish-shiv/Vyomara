/**
 * Spec §4.2 end to end through runRequest against a fake local Ollama: the
 * model repeats a secret kept from the addressed twin. Check before speak: the
 * leaking clause never streams, the draft is asked again once with a nudge
 * (same system prompt and tools); a clean second answer is returned, a second
 * leak becomes the deflection. The saved history never holds the leak, the
 * ledger notes it without the secret, and the caller hears that the reply was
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

const TALKER = 'fake-talker:4b';
const CLEAN = 'Haan, kuch plan to hai, par abhi surprise rehne do. Aur bataiye?';
const NUDGE = 'Your draft revealed something you must not share with this person. Answer again without it.';

interface ChatBody {
  readonly model?: string;
  readonly messages?: readonly { readonly role: string; readonly content: string }[];
  readonly tools?: unknown;
}

/** Replies with `replies[i]` to the i-th chat call (the last one repeats); records every chat body. */
function fakeOllama(replies: readonly string[] = [LEAK], chats: ChatBody[] = []): Promise<{ server: Server; url: string }> {
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => { raw += chunk; });
    request.on('end', () => {
      const body = raw ? JSON.parse(raw) as ChatBody : {};
      response.setHeader('content-type', 'application/json');
      if (request.url === '/api/show') {
        response.end(JSON.stringify({ capabilities: ['completion', 'tools'] }));
        return;
      }
      chats.push(body);
      const content = body.model === TALKER ? LEAK : replies[Math.min(chats.length - 1, replies.length - 1)] ?? LEAK;
      response.end(`${JSON.stringify({ model: body.model, message: { role: 'assistant', content }, done: true })}\n`);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    resolve({ server, url: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}` });
  }));
}

function addSecret(root: string): void {
  const memory = new MemoryItemStore(root);
  memory.add({
    kind: 'fact', owner: 'shared', subject: 'user', visibility: 'household', heardBy: ['vyom'], source: 'user_said',
    secretFrom: ['vyomara'], text: 'Owner is planning a surprise trip to Goa for Vyomara birthday', importance: 8,
  });
  memory.close();
}

test('a reply that leaks twice is never streamed and becomes the deflection everywhere', async t => {
  const root = mkdtempSync(join(tmpdir(), 'vyomara-request-leak-'));
  const chats: ChatBody[] = [];
  const { server, url } = await fakeOllama([LEAK], chats);
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  addSecret(root);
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
  // Check before speak: the leaking clause never reached the screen or the voice.
  assert.doesNotMatch(streamed.join(''), /Goa/u);
  // The draft and exactly one regeneration.
  assert.equal(chats.length, 2);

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

test('a leaking draft is regenerated once; the clean answer is returned and the leak is stored nowhere', async t => {
  const root = mkdtempSync(join(tmpdir(), 'vyomara-request-regen-'));
  const chats: ChatBody[] = [];
  const { server, url } = await fakeOllama([LEAK, CLEAN], chats);
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  addSecret(root);
  const config = loadConfig({ VYOM_DATA_DIR: root, VYOM_OLLAMA_BASE_URL: url, VYOM_OLLAMA_MODEL: 'fake-worker:14b' });
  const streamed: string[] = [];
  const replaced: string[] = [];
  const result = await runRequest('Main is mahine kya plan kar raha hoon, yaad hai?', AbortSignal.timeout(20_000), config, createLogger(() => {}), {
    persona: 'vyomara',
    onText: text => streamed.push(text),
    onReplyReplaced: text => replaced.push(text),
  });
  assert.equal(result.response, CLEAN);
  assert.deepEqual(replaced, [CLEAN]);
  assert.doesNotMatch(streamed.join(''), /Goa/u);

  // Prompt-cache rule: the regeneration sends the same system prompt and tools, plus the nudge as the last user message.
  assert.equal(chats.length, 2);
  const [first, second] = chats;
  assert.deepEqual(second?.messages?.[0], first?.messages?.[0]);
  assert.equal(second?.messages?.[0]?.role, 'system');
  assert.deepEqual(second?.tools, first?.tools);
  assert.deepEqual(second?.messages?.at(-1), { role: 'user', content: NUDGE });
  assert.ok(!second?.messages?.some(message => message.role === 'assistant' && /Goa/u.test(message.content)));

  const sessions = new SqliteStore(root);
  t.after(() => sessions.close());
  const history = sessions.getSession(result.sessionId).messages();
  assert.deepEqual(history.at(-1), { role: 'assistant', content: CLEAN });
  assert.ok(!history.some(message => /Goa/u.test(message.content) || message.content === NUDGE));

  const ledger = new LedgerStore(root);
  t.after(() => ledger.close());
  const [task] = ledger.recent();
  const events = ledger.events(task?.id ?? '');
  assert.deepEqual(events.find(event => event.kind === 'privacy.leak_regenerated')?.payload, { twin: 'vyomara', items: 1 });
  assert.ok(!events.some(event => event.kind === 'privacy.leak_blocked'));
});

test('a leaking talker draft never streams and is not stored; the worker answers instead', async t => {
  const root = mkdtempSync(join(tmpdir(), 'vyomara-request-talker-leak-'));
  const chats: ChatBody[] = [];
  const { server, url } = await fakeOllama([CLEAN], chats);
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  addSecret(root);
  const config = loadConfig({ VYOM_DATA_DIR: root, VYOM_OLLAMA_BASE_URL: url, VYOM_OLLAMA_MODEL: 'fake-worker:14b', VYOM_TALKER_MODEL: TALKER });
  const streamed: string[] = [];
  const replaced: string[] = [];
  const result = await runRequest('hi', AbortSignal.timeout(20_000), config, createLogger(() => {}), {
    persona: 'vyomara',
    onText: text => streamed.push(text),
    onReplyReplaced: text => replaced.push(text),
  });
  assert.equal(chats[0]?.model, TALKER);
  assert.equal(chats.at(-1)?.model, 'fake-worker:14b');
  assert.equal(result.response, CLEAN);
  assert.deepEqual(replaced, [CLEAN]);
  assert.doesNotMatch(streamed.join(''), /Goa/u);
  const sessions = new SqliteStore(root);
  t.after(() => sessions.close());
  const history = sessions.getSession(result.sessionId).messages();
  assert.ok(!history.some(message => /Goa/u.test(message.content)));
  assert.equal(history.filter(message => message.role === 'user').length, 1);
});

test('when the door switches to the other twin, the reply is vetted for the twin who answers', async t => {
  const root = mkdtempSync(join(tmpdir(), 'vyomara-request-door-leak-'));
  const chats: ChatBody[] = [];
  const { server, url } = await fakeOllama([LEAK], chats);
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  addSecret(root);
  const config = loadConfig({ VYOM_DATA_DIR: root, VYOM_OLLAMA_BASE_URL: url, VYOM_OLLAMA_MODEL: 'fake-worker:14b' });
  const streamed: string[] = [];
  // The conversation is with Vyom (who may know the plan), but the owner calls Vyomara by name.
  const result = await runRequest('Vyomara, main is mahine kya plan kar raha hoon?', AbortSignal.timeout(20_000), config, createLogger(() => {}), {
    persona: 'vyom',
    onText: text => streamed.push(text),
  });
  assert.equal(result.answeredBy, 'vyomara');
  assert.equal(result.response, 'Yeh baat main abhi share nahi kar sakti.');
  assert.doesNotMatch(streamed.join(''), /Goa/u);
});
