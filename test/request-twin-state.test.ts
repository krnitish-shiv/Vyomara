/**
 * Mood and the evolving self through runRequest against a fake local Ollama:
 * both travel in the per-turn context, and when either changes between turns
 * the system prompt and tool list stay byte-identical (the prompt cache
 * holds). A finished task with a tool moves the mood; incognito writes nothing.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runRequest } from '../src/app/application.ts';
import { addMoodEvent, withTwinState } from '../src/app/twin-state.ts';
import { loadConfig } from '../src/config/config.ts';
import { createLogger } from '../src/diagnostics/logger.ts';
import { TwinStateStore } from '../src/storage/twin-state.ts';

const WORKER = 'fake-worker:14b';

interface SeenRequest {
  readonly system: string;
  readonly tools: string;
  readonly user: string;
}

function fakeOllama(seen: SeenRequest[], useTool: () => boolean): Promise<{ server: Server; url: string }> {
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
      const reply = (message: Record<string, unknown>) =>
        response.end(`${JSON.stringify({ model: body.model, message: { role: 'assistant', content: '', ...message }, done: true })}\n`);
      if (body.model !== WORKER) return reply({ content: 'Haan ji.' });
      const messages = body.messages ?? [];
      const hasToolResult = messages.some(message => message.role === 'tool');
      if (!hasToolResult) {
        seen.push({
          system: messages.find(message => message.role === 'system')?.content ?? '',
          tools: JSON.stringify(body.tools ?? []),
          user: [...messages].reverse().find(message => message.role === 'user')?.content ?? '',
        });
      }
      if (useTool() && !hasToolResult) return reply({ tool_calls: [{ function: { name: 'remember', arguments: { text: 'The user likes chai.' } } }] });
      return reply({ content: 'Theek hai.' });
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    resolve({ server, url: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}` });
  }));
}

test('mood and self change the turn context only; the system prompt and tools stay identical', async t => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'vyomara-request-twin-state-')));
  const seen: SeenRequest[] = [];
  let tool = false;
  const { server, url } = await fakeOllama(seen, () => tool);
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const config = loadConfig({ VYOM_DATA_DIR: root, VYOM_OLLAMA_BASE_URL: url, VYOM_OLLAMA_MODEL: WORKER });
  const logger = createLogger(() => {});

  const first = await runRequest('kaise ho, aaj kya plan hai?', AbortSignal.timeout(20_000), config, logger, { persona: 'vyomara' });
  const before = seen.at(-1)!;
  assert.match(before.user, /How you have been growing lately/u);
  assert.match(before.user, /Your mood right now/u);
  assert.doesNotMatch(before.system, /Your mood right now|How you have been growing/u, 'never in the system prompt');

  // Between turns: her mood moves (e.g. from the diary) and the owner edits her self.
  addMoodEvent(root, 'vyomara', 'user_shared_good_news');
  withTwinState(root, ({ self }) => self.ownerEdit('vyomara', 'Vyomara ab gardening seekh rahi hai.'));
  await runRequest('aur batao?', AbortSignal.timeout(20_000), config, logger, { persona: 'vyomara', sessionId: first.sessionId });
  const after = seen.at(-1)!;
  assert.match(after.user, /tumne achhi khabar sunayi/u);
  assert.match(after.user, /Vyomara ab gardening seekh rahi hai\./u);
  assert.notEqual(after.user, before.user);
  assert.equal(after.system, before.system, 'the system prompt does not change when mood or self change');
  assert.equal(after.tools, before.tools, 'the tool list does not change when mood or self change');
});

test('a task done with a tool moves the mood; incognito leaves the state untouched', async t => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'vyomara-request-twin-state-')));
  const seen: SeenRequest[] = [];
  const { server, url } = await fakeOllama(seen, () => true);
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const config = loadConfig({ VYOM_DATA_DIR: root, VYOM_OLLAMA_BASE_URL: url, VYOM_OLLAMA_MODEL: WORKER });
  const logger = createLogger(() => {});
  const read = () => {
    const store = new TwinStateStore(root);
    try {
      return { mood: store.mood('vyom'), events: store.moodEvents('vyom') };
    } finally {
      store.close();
    }
  };

  await runRequest('yaad rakhna, mujhe chai pasand hai', AbortSignal.timeout(20_000), config, logger, { persona: 'vyom', incognito: true });
  assert.deepEqual(read(), { mood: undefined, events: [] }, 'incognito writes no mood');

  await runRequest('yaad rakhna, mujhe chai pasand hai', AbortSignal.timeout(20_000), config, logger, { persona: 'vyom' });
  const { mood, events } = read();
  assert.ok(mood?.lastSeenAt, 'the visit is remembered');
  assert.deepEqual(events.map(event => event.event).filter(event => event !== 'late_night'), ['task_succeeded']);
});
