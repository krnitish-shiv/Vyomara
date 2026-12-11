/**
 * The opt-in cloud helper (ADR-0035) in parts, with no network: the
 * OpenAI-compatible engine against a fake server, the config switch, the
 * privacy wall, and Badal's fallback order with scripted engines.
 */
import assert from 'node:assert/strict';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import { inspect } from 'node:util';
import test from 'node:test';
import { COARENA_BASE_URL, loadConfig } from '../src/config/config.ts';
import { CircuitBreaker, withBreaker } from '../src/engines/breaker.ts';
import { OpenAICompatibleProvider, ProviderError, type ModelProvider } from '../src/engines/llm/index.ts';
import { deskFor, runCloudDesk, type CloudEngine } from '../src/empire/desks/index.ts';
import { CLOUD_REFUSAL, forbiddenForBoth, ownerNamesFrom, prepareForCloud, redact } from '../src/empire/governance/privacy.ts';
import type { MemoryItem } from '../src/storage/memory-items.ts';

const KEY = 'sk-test-SUPERSECRETKEY-1234567890';

interface Seen { readonly url: string; readonly headers: IncomingHttpHeaders; readonly body: string }

function fakeCloud(reply: (seen: Seen) => { status: number; body: unknown }): Promise<{ server: Server; url: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => { raw += chunk; });
    request.on('end', () => {
      const entry = { url: request.url ?? '', headers: request.headers, body: raw };
      seen.push(entry);
      const { status, body } = reply(entry);
      response.statusCode = status;
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(body));
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    resolve({ server, url: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/api/v1`, seen });
  }));
}

const completion = (content: string) => ({ choices: [{ message: { role: 'assistant', content } }] });

test('the engine posts an OpenAI-compatible chat with the key only in the header', async t => {
  const cloud = await fakeCloud(() => ({ status: 200, body: completion('Forty-two.') }));
  t.after(() => cloud.server.close());
  const provider = new OpenAICompatibleProvider({ baseUrl: cloud.url, model: 'ergo-1-0', apiKey: () => KEY });
  const reply = await provider.complete([{ role: 'user', content: 'What is six times seven?' }], AbortSignal.timeout(5_000), [], undefined, 'Be brief.');
  assert.deepEqual(reply, { kind: 'final', text: 'Forty-two.' });
  const [request] = cloud.seen;
  assert.equal(request?.url, '/api/v1/chat/completions');
  assert.equal(request?.headers.authorization, `Bearer ${KEY}`);
  const body = JSON.parse(request?.body ?? '{}') as { model: string; messages: { role: string; content: string }[]; tools?: unknown };
  assert.equal(body.model, 'ergo-1-0');
  assert.deepEqual(body.messages, [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: 'What is six times seven?' }]);
  assert.equal(body.tools, undefined, 'no tools are sent unless asked');
  assert.ok(!(request?.body ?? '').includes(KEY));
  assert.ok(!inspect(provider, { depth: 5 }).includes(KEY), 'the key is not a readable field');
});

test('tool calls come back parsed and bounded', async t => {
  const cloud = await fakeCloud(() => ({
    status: 200,
    body: { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'calculate', arguments: '{"expression":"6*7"}' } }] } }] },
  }));
  t.after(() => cloud.server.close());
  const provider = new OpenAICompatibleProvider({ baseUrl: cloud.url, model: 'ergo-1-0', apiKey: () => KEY, maxResponseChars: 100 });
  const tool = { id: 'calculate', description: 'Calculate.', parameters: { type: 'object', properties: { expression: { type: 'string' } }, required: ['expression'], additionalProperties: false } } as const;
  const reply = await provider.complete([{ role: 'user', content: '6*7?' }], AbortSignal.timeout(5_000), [tool]);
  assert.deepEqual(reply, { kind: 'tool-calls', content: '', calls: [{ toolId: 'calculate', arguments: { expression: '6*7' } }] });
  const sent = JSON.parse(cloud.seen[0]?.body ?? '{}') as { tools: { function: { name: string } }[] };
  assert.equal(sent.tools[0]?.function.name, 'calculate');
});

test('errors map to typed codes and never carry the key or the server body', async t => {
  const cases: [number, unknown, string][] = [
    [429, { error: { code: 'insufficient_quota', message: `quota for ${KEY}` } }, 'quota'],
    [503, { error: { code: 'upstream_capacity', message: 'provider is at capacity' } }, 'unavailable'],
    [500, { error: 'boom' }, 'unavailable'],
    [401, { error: { message: `bad key ${KEY}` } }, 'http-error'],
    [404, { error: 'no model' }, 'model-not-found'],
  ];
  for (const [status, body, code] of cases) {
    const cloud = await fakeCloud(() => ({ status, body }));
    t.after(() => cloud.server.close());
    const provider = new OpenAICompatibleProvider({ baseUrl: cloud.url, model: 'ergo-1-0', apiKey: () => KEY });
    const error = await provider.complete([{ role: 'user', content: 'hi' }], AbortSignal.timeout(5_000)).then(() => undefined, (caught: unknown) => caught);
    assert.ok(error instanceof ProviderError, String(status));
    assert.equal(error.code, code);
    assert.ok(!String(error.message).includes(KEY) && !String(error.stack).includes(KEY) && !inspect(error).includes(KEY));
  }
  const offline = new OpenAICompatibleProvider({ baseUrl: 'http://127.0.0.1:1/v1', model: 'm', apiKey: () => KEY, timeoutMs: 2_000 });
  await assert.rejects(offline.complete([{ role: 'user', content: 'hi' }], AbortSignal.timeout(5_000)), { code: 'unavailable' });
  assert.throws(() => new OpenAICompatibleProvider({ baseUrl: 'http://coarena.ai/api/v1', model: 'm', apiKey: () => KEY }), /https/u);
});

test('a too-large request or reply is refused', async t => {
  const cloud = await fakeCloud(() => ({ status: 200, body: completion('x'.repeat(500)) }));
  t.after(() => cloud.server.close());
  const small = new OpenAICompatibleProvider({ baseUrl: cloud.url, model: 'm', apiKey: () => KEY, maxResponseChars: 100, maxRequestBytes: 400 });
  await assert.rejects(small.complete([{ role: 'user', content: 'hi' }], AbortSignal.timeout(5_000)), { code: 'response-too-large' });
  await assert.rejects(small.complete([{ role: 'user', content: 'y'.repeat(1_000) }], AbortSignal.timeout(5_000)), { code: 'request-too-large' });
});

test('capacity errors trip the breaker; quota does not', async t => {
  const cloud = await fakeCloud(() => ({ status: 503, body: { error: { code: 'upstream_capacity' } } }));
  t.after(() => cloud.server.close());
  const breaker = new CircuitBreaker({ failureThreshold: 2, coolDownMs: 60_000 });
  const provider = withBreaker(new OpenAICompatibleProvider({ baseUrl: cloud.url, model: 'm', apiKey: () => KEY }), breaker);
  for (let i = 0; i < 2; i += 1) await assert.rejects(provider.complete([{ role: 'user', content: 'hi' }], AbortSignal.timeout(5_000)), { code: 'unavailable' });
  assert.equal(breaker.state, 'open');
  await assert.rejects(provider.complete([{ role: 'user', content: 'hi' }], AbortSignal.timeout(5_000)), { code: 'unavailable' });
  assert.equal(cloud.seen.length, 2, 'an open breaker fails fast without a call');

  const quotaCloud = await fakeCloud(() => ({ status: 429, body: { error: { code: 'insufficient_quota' } } }));
  t.after(() => quotaCloud.server.close());
  const quotaBreaker = new CircuitBreaker({ failureThreshold: 1 });
  const quota = withBreaker(new OpenAICompatibleProvider({ baseUrl: quotaCloud.url, model: 'm', apiKey: () => KEY }), quotaBreaker);
  await assert.rejects(quota.complete([{ role: 'user', content: 'hi' }], AbortSignal.timeout(5_000)), { code: 'quota' });
  assert.equal(quotaBreaker.state, 'closed');
});

test('limits() reads the budget fields', async t => {
  const cloud = await fakeCloud(() => ({ status: 200, body: { data: { free: true, usd_per_day: 1, requests_per_minute_free: 10, concurrency: 2, today: { left_usd: 0.75 } } } }));
  t.after(() => cloud.server.close());
  const provider = new OpenAICompatibleProvider({ baseUrl: cloud.url, model: 'm', apiKey: () => KEY });
  assert.deepEqual(await provider.limits(), { free: true, usdPerDay: 1, leftUsdToday: 0.75, requestsPerMinute: 10, concurrency: 2 });
  assert.equal(cloud.seen[0]?.url, '/api/v1/limits');
});

test('the cloud helper is off unless both the switch and the key are set; the key never prints', () => {
  const base = { VYOM_DATA_DIR: '/tmp/vyomara-unused' };
  assert.equal(loadConfig(base).cloudHelper, undefined);
  assert.equal(loadConfig({ ...base, COARENA_API_KEY: KEY }).cloudHelper, undefined, 'a key alone does nothing');
  assert.equal(loadConfig({ ...base, VYOM_CLOUD_HELPER: 'coarena' }).cloudHelper, undefined, 'the switch alone does nothing');
  assert.equal(loadConfig({ ...base, VYOM_CLOUD_HELPER: 'off', COARENA_API_KEY: KEY }).cloudHelper, undefined);
  assert.throws(() => loadConfig({ ...base, VYOM_CLOUD_HELPER: 'openai', COARENA_API_KEY: KEY }), /coarena/u);

  const config = loadConfig({ ...base, VYOM_CLOUD_HELPER: 'coarena', COARENA_API_KEY: KEY });
  assert.equal(config.cloudHelper?.baseUrl, COARENA_BASE_URL);
  assert.deepEqual(config.cloudHelper?.models, ['ergo-1-0', 'deepseek-v4-1-flash-1017', 'gemini-3-8-flash']);
  assert.equal(config.cloudHelper?.apiKey(), KEY);
  assert.ok(!JSON.stringify(config).includes(KEY));
  assert.ok(!inspect(config, { depth: 5 }).includes(KEY));

  const gemini = loadConfig({ ...base, VYOM_CLOUD_HELPER: 'coarena', COARENA_API_KEY: KEY, VYOM_CLOUD_MODEL: 'gemini-3-8-flash' });
  assert.deepEqual(gemini.cloudHelper?.models, ['gemini-3-8-flash', 'ergo-1-0', 'deepseek-v4-1-flash-1017']);
  assert.throws(() => loadConfig({ ...base, VYOM_CLOUD_HELPER: 'coarena', COARENA_API_KEY: KEY, VYOM_CLOUD_BASE_URL: 'http://example.com/v1' }), /https/u);
});

function item(overrides: Partial<MemoryItem>): MemoryItem {
  return {
    id: overrides.id ?? 'm1', kind: 'fact', owner: 'shared', subject: 'user', visibility: 'household', heardBy: ['vyom'],
    source: 'user_said', text: '', importance: 5, learnedAt: '2026-12-01T00:00:00.000Z', pinned: false, hidden: false, accessCount: 0,
    ...overrides,
  };
}

test('the privacy wall refuses secrets, kept-secret talk and private memory', async () => {
  const vault = item({ id: 'v', owner: 'vyomara', visibility: 'private', text: 'Owner is saving money for a diamond ring for Priya anniversary' });
  const kept = item({ id: 'k', secretFrom: ['vyom'], text: 'Owner has a job interview at Zomato next Tuesday' });
  const forbidden = forbiddenForBoth([[vault], [kept, vault]]);
  assert.equal(forbidden.length, 2);
  const refused = async (task: string) => {
    const result = await prepareForCloud(task, { forbidden });
    return result.ok ? 'sent' : result.reason;
  };
  assert.equal(await refused('Fix this config: password is hunter22abc'), 'secret');
  assert.equal(await refused('Use my api key = sk-abcdefghijklmnop1234 in the script'), 'secret');
  assert.equal(await refused('My OTP 482913 hai, check it'), 'secret');
  assert.equal(await refused('Plan a gift but Vyom ko mat batana'), 'kept-secret');
  assert.equal(await refused('Write a budget plan for a diamond ring for Priya anniversary'), 'private-memory');
  assert.equal(await refused('Prepare questions for a job interview at Zomato next Tuesday'), 'private-memory');
  assert.equal(await refused('   '), 'empty');
  assert.equal(await refused('x'.repeat(3_001)), 'too-long');
  assert.equal(await refused('Prove that the square root of 2 is irrational.'), 'sent');
  assert.equal(CLOUD_REFUSAL, 'This task contains private information; do it locally.');
});

test('what passes is redacted: e-mails, phones and the owner\'s names', async () => {
  const names = ownerNamesFrom([
    item({ text: 'Owner said: my name is Ravi Kumar' }),
    item({ id: 'm2', text: 'My wife Priya likes jasmine' }),
    item({ id: 'm3', subject: 'world', text: 'my name is Notowner' }),
  ]);
  assert.deepEqual([...names].sort(), ['Priya', 'Ravi Kumar']);
  const result = await prepareForCloud('Draft an intro for Ravi Kumar (ravi.k@example.com, +91 98765 43210) to meet Priya in 2026 for 1500 rupees.', { forbidden: [], ownerNames: names });
  assert.ok(result.ok);
  assert.equal(result.text, 'Draft an intro for [name] ([email], [phone]) to meet [name] in 2026 for 1500 rupees.');
  assert.equal(result.redactions, 4);
  assert.equal(redact('call 9876543210 or ravi', ['Ravi']).text, 'call [phone] or [name]');
});

function scripted(model: string, outcome: () => Promise<unknown>, calls: string[]): CloudEngine {
  const provider: ModelProvider = { id: 'fake', complete: async () => { calls.push(model); return outcome(); } };
  return { model, provider };
}

test('Badal tries the next model on capacity, stops on quota, then falls back to the local worker', async () => {
  const badal = deskFor('badal')!;
  const notes: [string, Readonly<Record<string, unknown>>][] = [];
  const calls: string[] = [];
  const localTasks: string[] = [];
  const deps = (engines: CloudEngine[]) => ({
    engines,
    forbidden: () => [],
    local: async (_desk: unknown, task: string) => { localTasks.push(task); return 'Local answer: 7.'; },
    note: (kind: string, payload: Readonly<Record<string, unknown>>) => notes.push([kind, payload]),
  });
  const busy = () => Promise.reject(new ProviderError('unavailable'));
  const ok = () => Promise.resolve({ kind: 'final', text: 'Cloud answer: 7.' });

  const second = await runCloudDesk(badal, 'What is 3 + 4?', AbortSignal.timeout(5_000), deps([scripted('a', busy, calls), scripted('b', ok, calls), scripted('c', ok, calls)]));
  assert.equal(second.summary, 'Cloud answer: 7.');
  assert.deepEqual(calls, ['a', 'b']);
  assert.deepEqual(notes.map(([kind]) => kind), ['cloud.failed', 'cloud.used']);
  assert.equal(notes[1]?.[1].model, 'b');

  calls.length = 0; notes.length = 0;
  const allBusy = await runCloudDesk(badal, 'What is 3 + 4?', AbortSignal.timeout(5_000), deps([scripted('a', busy, calls), scripted('b', busy, calls), scripted('c', busy, calls)]));
  assert.deepEqual(calls, ['a', 'b', 'c']);
  assert.match(allBusy.summary, /^\(Done locally: .*busy.*\) Local answer: 7\.$/u);
  assert.deepEqual(notes.at(-1), ['cloud.fallback', { reason: 'capacity' }]);

  calls.length = 0; notes.length = 0;
  const quota = await runCloudDesk(badal, 'What is 3 + 4?', AbortSignal.timeout(5_000), deps([scripted('a', () => Promise.reject(new ProviderError('quota')), calls), scripted('b', ok, calls)]));
  assert.deepEqual(calls, ['a'], 'quota is shared by every model: no second try');
  assert.match(quota.summary, /quota/u);
  assert.deepEqual(localTasks.at(-1), 'What is 3 + 4?');

  await assert.rejects(runCloudDesk(badal, 'What is 3 + 4?', AbortSignal.timeout(5_000), deps([])), /off/u);
  await assert.rejects(runCloudDesk(deskFor('khoj')!, 'What is 3 + 4?', AbortSignal.timeout(5_000), deps([scripted('a', ok, calls)])), /off/u);
});
