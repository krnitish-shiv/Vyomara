/**
 * The memory write pipeline wired into runRequest against a fake local Ollama:
 * off by default; when on, it runs only after the reply has been returned,
 * notes `memory.written` (counts only) on the request's ledger task, never
 * changes the main system prompt or tools, writes nothing in incognito, and a
 * failing or cancelled extractor never reaches the request.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { cancelMemoryWrites, runRequest, scheduleMemoryWrite, settleMemoryWrites } from '../src/app/application.ts';
import { loadConfig } from '../src/config/config.ts';
import { createLogger } from '../src/diagnostics/logger.ts';
import { EXTRACTOR_PROMPT } from '../src/empire/memory/write.ts';
import { LedgerStore } from '../src/storage/ledger.ts';
import { MemoryItemStore } from '../src/storage/memory-items.ts';

const WORKER = 'fake-worker:14b';

interface Seen {
  readonly extractor: boolean;
  readonly system: string;
  readonly tools: string;
}

type Extractor = (respond: (status: number, text: string) => void) => void;

function fakeOllama(seen: Seen[], extractor: Extractor): Promise<{ server: Server; url: string }> {
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => { raw += chunk; });
    request.on('end', () => {
      const body = raw ? JSON.parse(raw) as { model?: string; messages?: { role: string; content?: string }[]; tools?: unknown[] } : {};
      response.setHeader('content-type', 'application/json');
      if (request.url === '/api/show') {
        response.end(JSON.stringify({ capabilities: ['completion', 'tools'] }));
        return;
      }
      const system = body.messages?.find(message => message.role === 'system')?.content ?? '';
      const reply = (content: string) =>
        response.end(`${JSON.stringify({ model: body.model, message: { role: 'assistant', content }, done: true })}\n`);
      const extractor_ = system === EXTRACTOR_PROMPT;
      seen.push({ extractor: extractor_, system, tools: JSON.stringify(body.tools ?? []) });
      if (!extractor_) {
        reply('Theek hai, yaad rahega.');
        return;
      }
      extractor((status, text) => {
        if (status !== 200) {
          response.statusCode = status;
          response.end('{}');
          return;
        }
        reply(text);
      });
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    resolve({ server, url: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}` });
  }));
}

async function setup(t: TestContext, extractor: Extractor, autowrite?: string) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'vyomara-request-memory-write-')));
  const seen: Seen[] = [];
  const { server, url } = await fakeOllama(seen, extractor);
  t.after(async () => {
    await settleMemoryWrites();
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const config = loadConfig({
    VYOM_DATA_DIR: root, VYOM_OLLAMA_BASE_URL: url, VYOM_OLLAMA_MODEL: WORKER, VYOM_TALKER_MODEL: 'off',
    ...(autowrite === undefined ? {} : { VYOM_MEMORY_AUTOWRITE: autowrite }),
  });
  const read = <T>(open: (root: string) => { close(): void } & T, use: (store: T) => unknown) => {
    const store = open(root);
    try {
      return use(store);
    } finally {
      store.close();
    }
  };
  const items = () => read(dir => new MemoryItemStore(dir), store => store.all()) as ReturnType<MemoryItemStore['all']>;
  const events = () => read(dir => new LedgerStore(dir), store => {
    const [task] = store.recent(1);
    return store.events(task?.id ?? '').map(event => ({ kind: event.kind, payload: event.payload }));
  }) as { kind: string; payload: unknown }[];
  return { config, seen, items, events, logger: createLogger(() => {}) };
}

const CHAI = JSON.stringify({ memories: [{ text: 'The user likes chai.', kind: 'fact', subject: 'user', importance: 6 }] });

test('the setting is off by default: no extractor call, nothing written', async t => {
  const env = await setup(t, respond => respond(200, CHAI));
  assert.equal(env.config.memoryAutoWrite, undefined);
  await runRequest('mujhe chai pasand hai', AbortSignal.timeout(20_000), env.config, env.logger);
  await settleMemoryWrites();
  assert.equal(env.seen.filter(entry => entry.extractor).length, 0);
  assert.equal(env.items().length, 0);
});

test('when on, it runs after the reply, writes the fact, and notes counts only', async t => {
  const off = await setup(t, respond => respond(200, CHAI));
  await runRequest('mujhe chai pasand hai', AbortSignal.timeout(20_000), off.config, off.logger);
  const baseline = off.seen.find(entry => !entry.extractor)!;

  const env = await setup(t, respond => respond(200, CHAI), 'on');
  const result = await runRequest('mujhe chai pasand hai', AbortSignal.timeout(20_000), env.config, env.logger);
  assert.equal(result.response, 'Theek hai, yaad rahega.');
  assert.equal(env.seen.filter(entry => entry.extractor).length, 0, 'the reply came back before extraction began');
  await settleMemoryWrites();
  assert.equal(env.seen.filter(entry => entry.extractor).length, 1);
  assert.deepEqual(env.items().map(item => item.text), ['The user likes chai.']);
  const note = env.events().find(event => event.kind === 'memory.written');
  assert.deepEqual(note?.payload, { added: 1, updated: 0, skipped: 0 });
  const main = env.seen.find(entry => !entry.extractor)!;
  assert.equal(main.system, baseline.system, 'the main system prompt is unchanged');
  assert.equal(main.tools, baseline.tools, 'the tool list is unchanged');

  // The same fact next turn is a NOOP.
  await runRequest('haan chai hi pasand hai mujhe', AbortSignal.timeout(20_000), env.config, env.logger);
  await settleMemoryWrites();
  assert.equal(env.items().length, 1);
  assert.deepEqual(env.events().find(event => event.kind === 'memory.written')?.payload, { added: 0, updated: 0, skipped: 1 });
});

test('incognito with the setting on writes nothing and never calls the extractor', async t => {
  const env = await setup(t, respond => respond(200, CHAI), 'on');
  await runRequest('mujhe chai pasand hai', AbortSignal.timeout(20_000), env.config, env.logger, { incognito: true });
  await settleMemoryWrites();
  assert.equal(env.seen.filter(entry => entry.extractor).length, 0);
  assert.equal(env.items().length, 0);
});

test('a failing extractor never reaches the request; the failure is noted with a code', async t => {
  const env = await setup(t, respond => respond(500, ''), 'on');
  const result = await runRequest('mujhe chai pasand hai', AbortSignal.timeout(20_000), env.config, env.logger);
  assert.equal(result.response, 'Theek hai, yaad rahega.');
  await settleMemoryWrites();
  assert.equal(env.items().length, 0);
  const failed = env.events().find(event => event.kind === 'memory.write_failed');
  assert.ok(failed, 'the failure is noted');
  assert.deepEqual(Object.keys(failed.payload as object), ['code']);
});

test('a new request cancels a write still running', async t => {
  let release: (() => void) | undefined;
  const env = await setup(t, respond => { release = () => respond(200, CHAI); }, 'on');
  scheduleMemoryWrite(env.config, { twin: 'vyom', utterance: 'mujhe chai pasand hai', reply: 'Theek hai.' });
  for (let tries = 0; tries < 500 && !env.seen.some(entry => entry.extractor); tries += 1) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.ok(env.seen.some(entry => entry.extractor), 'the extractor was called');
  cancelMemoryWrites();
  await settleMemoryWrites();
  release?.();
  assert.equal(env.items().length, 0);
});
