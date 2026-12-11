/**
 * The cloud helper end to end through runRequest, against a fake local Ollama
 * and a fake OpenAI-compatible cloud (no network): the twin delegates to
 * Badal; the cloud sees only the task text; quota and capacity fall back to
 * the local worker; private tasks never leave; the key stays out of the
 * ledger; and with the helper off nothing changes and no cloud call is made.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runRequest } from '../src/app/application.ts';
import { createTools } from '../src/app/create-tools.ts';
import { loadConfig, type AppConfig } from '../src/config/config.ts';
import { createLogger } from '../src/diagnostics/logger.ts';
import { LedgerStore } from '../src/empire/ledger/index.ts';
import { MemoryItemStore } from '../src/storage/memory-items.ts';
import { MemoryStore } from '../src/storage/memory-store.ts';

const KEY = 'sk-test-NEVERPRINTME-0987654321';
const SHARED_FACT = 'Owner loves filter coffee from Chikmagalur estates';

interface OllamaBody { model?: string; messages?: { role: string; content: string }[] }

function listen(server: Server, path = ''): Promise<string> {
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    resolve(`http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}${path}`);
  }));
}

/** Worker: delegates `task` to badal, then repeats the tool result; a Badal local run answers "Local answer". */
async function fakeOllama(task: string): Promise<{ server: Server; url: string }> {
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => { raw += chunk; });
    request.on('end', () => {
      const body = raw ? JSON.parse(raw) as OllamaBody : {};
      response.setHeader('content-type', 'application/json');
      if (request.url === '/api/show') return response.end(JSON.stringify({ capabilities: ['completion', 'tools'] }));
      const reply = (message: Record<string, unknown>) =>
        response.end(`${JSON.stringify({ model: body.model, message: { role: 'assistant', content: '', ...message }, done: true })}\n`);
      const messages = body.messages ?? [];
      const tool = [...messages].reverse().find(message => message.role === 'tool');
      if (tool) return reply({ content: `Result: ${tool.content}` });
      if (messages.some(message => message.role === 'user' && message.content.includes('You are Badal'))) {
        return reply({ content: 'Local answer: the proof works by contradiction.' });
      }
      return reply({ tool_calls: [{ function: { name: 'delegate', arguments: { member: 'badal', task } } }] });
    });
  });
  return { server, url: await listen(server) };
}

interface CloudCall { readonly model: string; readonly auth: string | undefined; readonly body: string }

async function fakeCloud(reply: (model: string) => { status: number; body: unknown }): Promise<{ server: Server; url: string; calls: CloudCall[] }> {
  const calls: CloudCall[] = [];
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => { raw += chunk; });
    request.on('end', () => {
      const model = String((JSON.parse(raw || '{}') as { model?: string }).model);
      calls.push({ model, auth: request.headers.authorization, body: raw });
      const { status, body } = reply(model);
      response.statusCode = status;
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(body));
    });
  });
  return { server, url: await listen(server, '/api/v1'), calls };
}

async function setup(t: test.TestContext, task: string, cloudReply?: (model: string) => { status: number; body: unknown }) {
  const root = mkdtempSync(join(tmpdir(), 'vyomara-cloud-'));
  const ollama = await fakeOllama(task);
  const cloud = cloudReply ? await fakeCloud(cloudReply) : undefined;
  t.after(() => {
    ollama.server.close();
    cloud?.server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const memory = new MemoryItemStore(root);
  memory.add({ kind: 'fact', owner: 'shared', subject: 'user', visibility: 'household', heardBy: ['vyom', 'vyomara'], source: 'user_said', text: SHARED_FACT, importance: 7 });
  memory.add({ kind: 'fact', owner: 'vyomara', subject: 'user', visibility: 'private', heardBy: ['vyomara'], source: 'user_said', text: 'Owner is secretly applying for a startup visa in Canada', importance: 9 });
  memory.close();
  const config = loadConfig({
    VYOM_DATA_DIR: root,
    VYOM_OLLAMA_BASE_URL: ollama.url,
    VYOM_OLLAMA_MODEL: 'fake-worker:14b',
    VYOM_TALKER_MODEL: 'off',
    ...(cloud ? { VYOM_CLOUD_HELPER: 'coarena', COARENA_API_KEY: KEY, VYOM_CLOUD_BASE_URL: cloud.url } : {}),
  });
  return { root, config, cloud };
}

async function run(config: AppConfig, root: string, prompt = 'Ek mushkil sawaal hai, Badal se poochho.') {
  const activity: string[] = [];
  const result = await runRequest(prompt, AbortSignal.timeout(20_000), config, createLogger(() => {}), {
    persona: 'vyom',
    onToolActivity: event => activity.push(`${event.toolId}:${event.status}:${event.label}`),
  });
  const ledger = new LedgerStore(root);
  const [task] = ledger.recent();
  const events = ledger.events(task?.id ?? '');
  ledger.close();
  return { result, activity, events };
}

const completion = (content: string) => ({ choices: [{ message: { role: 'assistant', content } }] });

test('the twin hands a hard task to Badal; the cloud sees only the task text', async t => {
  const task = 'Prove that the square root of 2 is irrational, and email the proof to ravi@example.com.';
  const { root, config, cloud } = await setup(t, task, () => ({ status: 200, body: completion('The proof: assume sqrt 2 = p/q in lowest terms; then both are even. Contradiction.') }));
  const { result, activity, events } = await run(config, root);
  assert.match(result.response, /Contradiction/u);
  assert.match(result.response, /Retell it in your own voice/u, 'Badal\'s English report comes back with the hand-back note');
  assert.equal(cloud?.calls.length, 1);
  const call = cloud!.calls[0]!;
  assert.equal(call.model, 'ergo-1-0');
  assert.equal(call.auth, `Bearer ${KEY}`);
  const sent = JSON.parse(call.body) as { messages: { role: string; content: string }[]; tools?: unknown };
  assert.equal(sent.tools, undefined, 'no tool definitions go to the cloud');
  assert.equal(sent.messages.length, 2, 'system + the task, no history');
  assert.match(sent.messages[1]!.content, /square root of 2/u);
  assert.match(sent.messages[1]!.content, /\[email\]/u);
  assert.ok(!call.body.includes('ravi@example.com'));
  assert.ok(!call.body.includes('Chikmagalur'), 'no memory view');
  assert.ok(!call.body.includes('Ek mushkil sawaal'), 'not the owner\'s words, only the twin\'s task');
  assert.ok(!/Ritvik|judwa|backstory/u.test(call.body), 'no identity card');
  assert.ok(activity.some(line => line === 'cloud_helper:done:Badal (Ergo) se madad li'));
  const used = events.find(event => event.kind === 'cloud.used');
  assert.equal(used?.payload.model, 'ergo-1-0');
  assert.equal(typeof used?.payload.chars_sent, 'number');
  assert.ok(!JSON.stringify(events).includes(KEY), 'the key never reaches the ledger');
  assert.ok(!JSON.stringify(used).includes('square root'), 'cloud notes carry no content');
});

test('quota used up: no other model is tried, the local worker answers and the report says so', async t => {
  const { root, config, cloud } = await setup(t, 'Prove that the square root of 2 is irrational.', () => ({ status: 429, body: { error: { code: 'insufficient_quota', message: `over quota ${KEY}` } } }));
  const { result, events } = await run(config, root);
  assert.deepEqual(cloud?.calls.map(call => call.model), ['ergo-1-0']);
  assert.match(result.response, /Done locally/u);
  assert.match(result.response, /quota/u);
  assert.match(result.response, /Local answer/u);
  assert.deepEqual(events.find(event => event.kind === 'cloud.fallback')?.payload, { reason: 'quota' });
  assert.ok(!JSON.stringify(events).includes(KEY));
  assert.ok(!result.response.includes(KEY));
});

test('upstream capacity: the next model is tried, then the local worker', async t => {
  const { root, config, cloud } = await setup(t, 'Prove that the square root of 2 is irrational.', () => ({ status: 503, body: { error: { code: 'upstream_capacity', message: 'provider is at capacity' } } }));
  const { result, events } = await run(config, root);
  assert.deepEqual(cloud?.calls.map(call => call.model), ['ergo-1-0', 'deepseek-v4-1-flash-1017', 'gemini-3-8-flash']);
  assert.match(result.response, /Done locally/u);
  assert.match(result.response, /Local answer/u);
  assert.deepEqual(events.find(event => event.kind === 'cloud.fallback')?.payload, { reason: 'capacity' });
});

test('a task that carries private vault text, or a password, never leaves the Mac', async t => {
  for (const task of [
    'Make a checklist for applying for a startup visa in Canada secretly.',
    'Write a login script; the password is hunter22abc for the server.',
  ]) {
    const { root, config, cloud } = await setup(t, task, () => ({ status: 200, body: completion('should never be asked') }));
    const { result, events, activity } = await run(config, root);
    assert.equal(cloud?.calls.length, 0, task);
    assert.match(result.response, /This task contains private information; do it locally\./u);
    const refused = events.find(event => event.kind === 'cloud.refused');
    assert.ok(refused, task);
    assert.deepEqual(Object.keys(refused.payload), ['reason']);
    assert.ok(!JSON.stringify(refused).includes('Canada') && !JSON.stringify(refused).includes('hunter22'));
    assert.ok(activity.some(line => line.startsWith('cloud_helper:rejected:')));
  }
});

test('off by default: no cloud config, the same tool list as before, and Badal cannot be named', async t => {
  const { root, config } = await setup(t, 'Prove that the square root of 2 is irrational.');
  assert.equal(config.cloudHelper, undefined);
  const memory = new MemoryStore(root);
  const off = createTools(config, createLogger(() => {}), memory, {}).modelTools();
  const delegate = off.find(tool => tool.id === 'delegate');
  assert.ok(delegate && !delegate.description.includes('badal'));
  assert.ok(!JSON.stringify(off).includes('badal'));
  const { result, events } = await run(config, root);
  assert.ok(!events.some(event => event.kind.startsWith('cloud.')));
  assert.match(result.response, /member must be one of khoj, yatra, kavach, sandesh, samay, griha, kosh, guru, kala, vishwa, and task/u);

  // On: the tool list is the same on every request (the cached prefix holds), with Badal on the roster.
  const on = { ...config, cloudHelper: { service: 'coarena' as const, baseUrl: 'https://coarena.ai/api/v1', models: ['ergo-1-0'], apiKey: () => KEY } };
  const first = JSON.stringify(createTools(on, createLogger(() => {}), memory, {}).modelTools());
  const second = JSON.stringify(createTools(on, createLogger(() => {}), memory, {}).modelTools());
  assert.equal(first, second);
  assert.match(first, /badal/u);
  assert.ok(!first.includes(KEY));
});
