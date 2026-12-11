/**
 * Request tracing (spec §13): the store's retention, span nesting, redaction
 * (no secrets, no memory text), model and memory decorators, and one request
 * end to end through runRequest against a fake Ollama.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readTrace, recentTraces, runRequest } from '../src/app/application.ts';
import { formatTrace } from '../src/cli/tasks.ts';
import { loadConfig } from '../src/config/config.ts';
import { buildSpanTree, flattenSpanTree, formatDuration } from '../src/core/trace-tree.ts';
import { createLogger } from '../src/diagnostics/logger.ts';
import {
  OMITTED, prefixHash, REDACTED, RequestTrace, requestPreview, safeAttrs, safeLabel,
  traceMemory, traceProvider, TraceStore, type TraceRecord, type TraceSpanRecord,
} from '../src/empire/tracing/index.ts';
import type { ModelProvider } from '../src/engines/llm/index.ts';
import type { MemoryPort } from '../src/storage/memory-store.ts';
import { MAX_SPANS_PER_TRACE, MAX_TRACES } from '../src/storage/traces.ts';

function tempDir(t: test.TestContext): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'vyomara-trace-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function record(id: string, startedAt: string, extra: Partial<TraceRecord> = {}): TraceRecord {
  return { id, twin: 'vyom', startedAt, durationMs: 10, outcome: 'completed', route: 'worker', preview: 'hi', spanCount: 0, dropped: 0, ...extra };
}

function span(id: string, extra: Partial<TraceSpanRecord> = {}): TraceSpanRecord {
  return { id, kind: 'tool', name: id, startMs: 0, durationMs: 1, status: 'ok', attrs: {}, ...extra };
}

/** A clock the test moves by hand. */
function manualClock() {
  let ms = 0;
  return { clock: { now: () => ms, date: () => new Date('2026-12-06T10:00:00.000Z') }, advance: (by: number) => { ms += by; } };
}

function memorySink() {
  const saved: { trace: TraceRecord; spans: readonly TraceSpanRecord[] }[] = [];
  return { saved, sink: { save: (trace: TraceRecord, spans: readonly TraceSpanRecord[]) => { saved.push({ trace, spans }); } } };
}

test('the store saves a trace with its spans, finds it by trace or task id, and appends late spans', t => {
  const store = new TraceStore(tempDir(t));
  t.after(() => store.close());
  store.save(record('t1', new Date().toISOString(), { taskId: 'task-1' }), [span('a'), span('b', { parentId: 'a', attrs: { tool: 'read_file' } })]);
  const byTask = store.get('task-1');
  assert.equal(byTask?.trace.id, 't1');
  assert.deepEqual(byTask?.spans.map(item => [item.id, item.parentId]), [['a', undefined], ['b', 'a']]);
  assert.equal(byTask?.spans[1]?.attrs.tool, 'read_file');
  assert.equal(store.append('t1', span('c', { kind: 'memory', startMs: 50 })), true);
  assert.equal(store.get('t1')?.trace.spanCount, 3);
  assert.equal(store.append('missing', span('d')), false);
});

test('retention keeps the newest traces, drops old ones, and caps spans per trace', t => {
  const store = new TraceStore(tempDir(t));
  t.after(() => store.close());
  const now = new Date('2026-12-06T00:00:00.000Z');
  store.save(record('old', '2026-11-01T00:00:00.000Z'), [span('x')], now);
  assert.equal(store.get('old'), undefined, 'a trace older than the age limit is pruned');
  for (let index = 0; index < MAX_TRACES + 5; index += 1) {
    store.save(record(`t${index}`, new Date(now.getTime() - (MAX_TRACES + 5 - index) * 1000).toISOString()), [], now);
  }
  assert.equal(store.recent(1_000).length, MAX_TRACES);
  assert.equal(store.get('t0'), undefined, 'the oldest traces are dropped first');
  const many = Array.from({ length: MAX_SPANS_PER_TRACE + 7 }, (_, index) => span(`s${index}`));
  store.save(record('big', now.toISOString()), many, now);
  const big = store.get('big');
  assert.equal(big?.spans.length, MAX_SPANS_PER_TRACE);
  assert.equal(big?.trace.dropped, 7);
});

test('spans nest by async call chain: a desk under the delegate tool, its model call under the desk', async () => {
  const { saved, sink } = memorySink();
  const { clock, advance } = manualClock();
  const trace = new RequestTrace(sink, { twin: 'vyom', prompt: 'Fix the cart test' }, clock);
  trace.event('door', 'door', { twin: 'vyom' });
  trace.tool({ id: 'call-1', toolId: 'delegate', label: 'Asking Vishwa', status: 'running' });
  await trace.within('desk', 'desk vishwa', { desk: 'vishwa' }, async () => {
    advance(5);
    trace.begin('model', 'worker', {}).end();
    trace.tool({ id: 'call-2', toolId: 'read_file', label: 'Reading src/cart.js', status: 'running' });
    advance(3);
    trace.tool({ id: 'call-2', toolId: 'read_file', label: 'Reading src/cart.js', status: 'done' });
  });
  trace.tool({ id: 'call-1', toolId: 'delegate', label: 'Asking Vishwa', status: 'done' });
  trace.tool({ id: 'call-3', toolId: 'run_command', label: 'Running tests', status: 'running' });
  trace.setTask('task-9');
  trace.finish({ kind: 'failed', code: 'unavailable' });
  trace.finish({ kind: 'completed' });

  assert.equal(saved.length, 1, 'a trace is written once');
  const { trace: saved0, spans } = saved[0]!;
  assert.equal(saved0.outcome, 'failed:unavailable');
  assert.equal(saved0.taskId, 'task-9');
  const byName = new Map(spans.map(item => [item.name, item]));
  const delegate = byName.get('Asking Vishwa')!;
  const desk = byName.get('desk vishwa')!;
  assert.equal(desk.parentId, delegate.id);
  assert.equal(byName.get('worker')?.parentId, desk.id);
  assert.equal(byName.get('Reading src/cart.js')?.parentId, desk.id);
  assert.equal(byName.get('Reading src/cart.js')?.durationMs, 3);
  assert.equal(byName.get('door')?.parentId, undefined);
  assert.equal(byName.get('Running tests')?.status, 'canceled', 'an open tool span is closed as canceled');

  const flat = flattenSpanTree(buildSpanTree(spans));
  assert.deepEqual(flat.map(node => [node.span.name, node.depth]).slice(0, 5), [
    ['door', 0], ['Asking Vishwa', 0], ['desk vishwa', 1], ['worker', 2], ['Reading src/cart.js', 2],
  ]);
});

test('a failing span records its code and the error passes through unchanged', async () => {
  const { saved, sink } = memorySink();
  const trace = new RequestTrace(sink, { twin: 'vyom', prompt: 'x' });
  const failure = Object.assign(new Error('down'), { code: 'unavailable' });
  await assert.rejects(trace.within('desk', 'desk khoj', {}, async () => { throw failure; }), error => error === failure);
  trace.finish({ kind: 'completed' });
  assert.equal(saved[0]?.spans[0]?.status, 'error');
  assert.equal(saved[0]?.spans[0]?.attrs.code, 'unavailable');
});

test('a trace that cannot be saved never throws into the request', () => {
  const trace = new RequestTrace({ save: () => { throw new Error('disk full'); } }, { twin: 'vyom', prompt: 'x' });
  assert.doesNotThrow(() => trace.finish({ kind: 'completed' }));
});

test('redaction: free text is never kept, secrets are redacted, lists become counts', () => {
  const attrs = safeAttrs({
    from: 'vishwa',
    need: 'The owner is planning a surprise gift for Vyomara',
    label: 'my password is hunter22x',
    items: ['a', 'b'],
    count: 3,
    'bad key!': 'x',
    nested: { text: 'secret' },
  });
  assert.deepEqual(attrs, { from: 'vishwa', need: OMITTED, label: REDACTED, itemsCount: 2, count: 3 });
  assert.equal(safeLabel('Running curl -H "Authorization: Bearer abc"'), REDACTED);
  assert.equal(safeLabel('Fetching ghp_abcdefghijklmnopqrstuvwxyz123456'), REDACTED);
  assert.equal(safeLabel('Reading src/cart.js'), 'Reading src/cart.js');
});

test('the request preview hides secrets and "don\'t tell" requests', () => {
  assert.equal(requestPreview('Vyom ko mat batana, main Vyomara ke liye gift le raha hoon'), '(private)');
  assert.equal(requestPreview('mera otp 482913 hai'), '(private)');
  assert.equal(requestPreview('kuch bhi', true), '(incognito)');
  assert.equal(requestPreview('Abhi kitne baje hain?'), 'Abhi kitne baje hain?');
});

test('the model decorator times first token and total, hashes the prefix, and keeps no text', async () => {
  const { saved, sink } = memorySink();
  const { clock, advance } = manualClock();
  const trace = new RequestTrace(sink, { twin: 'vyom', prompt: 'x' }, clock);
  const inner: ModelProvider = {
    id: 'fake',
    async complete(_messages, _signal, _tools, onText) {
      advance(120);
      onText?.('Namaste');
      advance(80);
      return { kind: 'final', text: 'Namaste ji', usage: { promptTokens: 7000, outputTokens: 12, prefillMs: 150, decodeMs: 40 } };
    },
  };
  const provider = traceProvider(inner, trace, { role: 'worker', model: 'qwen3:14b' });
  const chunks: string[] = [];
  await provider.complete([{ role: 'user', content: 'hi' }], AbortSignal.timeout(1_000), [], chunk => chunks.push(chunk), 'SYSTEM');
  trace.finish({ kind: 'completed' });
  assert.deepEqual(chunks, ['Namaste']);
  const model = saved[0]!.spans[0]!;
  assert.equal(model.kind, 'model');
  assert.equal(model.durationMs, 200);
  assert.equal(model.attrs.firstTokenMs, 120);
  assert.equal(model.attrs.prefix, prefixHash('SYSTEM', []));
  assert.equal(model.attrs.result, 'final');
  assert.deepEqual([model.attrs.promptTokens, model.attrs.outputTokens, model.attrs.prefillMs, model.attrs.decodeMs], [7000, 12, 150, 40]);
  assert.notEqual(prefixHash('SYSTEM', ['read_file']), prefixHash('SYSTEM', []), 'the tool list is part of the prefix');
  assert.doesNotMatch(JSON.stringify(saved), /Namaste|SYSTEM/u);
});

test('the memory decorator records counts, never item text', () => {
  const { saved, sink } = memorySink();
  const trace = new RequestTrace(sink, { twin: 'vyom', prompt: 'x' });
  const inner: MemoryPort = {
    relevant: () => [{ id: 'm1', text: 'The user is planning a surprise gift for Vyomara.', createdAt: '2026-01-01' }],
    add: () => { throw new Error('Passwords, keys, and tokens are never remembered.'); },
    list: () => [],
    remove: () => true,
  };
  const memory = traceMemory(inner, trace);
  assert.equal(memory.relevant(undefined).length, 1);
  assert.throws(() => memory.add('password is abc123'));
  trace.finish({ kind: 'completed' });
  const json = JSON.stringify(saved);
  assert.doesNotMatch(json, /surprise|gift|abc123/u);
  assert.equal(saved[0]?.spans[0]?.attrs.items, 1);
  assert.equal(saved[0]?.spans[1]?.status, 'error');
});

test('the CLI prints the span tree with offsets, durations and attributes', () => {
  const text = formatTrace({
    trace: record('t1', '2026-12-06T10:00:00.000Z', { taskId: 'task-1', route: 'talker' }),
    spans: [
      span('a', { kind: 'desk', name: 'desk khoj', durationMs: 2_000 }),
      span('b', { parentId: 'a', kind: 'model', name: 'worker', startMs: 10, durationMs: 900, attrs: { firstTokenMs: 300 } }),
    ],
  });
  assert.match(text, /talker/u);
  assert.match(text, /desk {5}desk khoj/u);
  assert.match(text, / {2}model {4}worker {2}firstTokenMs=300/u);
});

test('formatDuration reads like the drawer', () => {
  assert.equal(formatDuration(840), '840 ms');
  assert.equal(formatDuration(3_240), '3.2 s');
  assert.equal(formatDuration(125_000), '2 m 05 s');
});

function fakeOllama(): Promise<{ server: Server; url: string }> {
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => { raw += chunk; });
    request.on('end', () => {
      const body = raw ? JSON.parse(raw) as { messages?: { role: string }[] } : {};
      response.setHeader('content-type', 'application/json');
      if (request.url === '/api/show') {
        response.end(JSON.stringify({ capabilities: ['completion', 'tools'] }));
        return;
      }
      const reply = (message: Record<string, unknown>) =>
        response.end(`${JSON.stringify({ message: { role: 'assistant', content: '', ...message }, done: true })}\n`);
      if (body.messages?.some(message => message.role === 'tool')) return reply({ content: 'Abhi das baje hain.' });
      return reply({ tool_calls: [{ function: { name: 'current_time', arguments: {} } }] });
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    resolve({ server, url: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}` });
  }));
}

test('runRequest writes one trace: door, memory, route, model calls and the tool, linked to the ledger task', async t => {
  const root = tempDir(t);
  const { server, url } = await fakeOllama();
  t.after(() => server.close());
  const config = loadConfig({ VYOM_DATA_DIR: root, VYOM_OLLAMA_BASE_URL: url, VYOM_OLLAMA_MODEL: 'fake-worker:14b', VYOM_TALKER_MODEL: 'off' });
  const secret = 'Vyomara, Vyom ko mat batana: mera otp 482913 hai, abhi kitne baje hain?';
  const result = await runRequest(secret, AbortSignal.timeout(20_000), config, createLogger(() => {}));
  assert.match(result.response, /das baje/u);

  const [summary] = recentTraces(config);
  assert.equal(summary?.twin, 'vyomara', 'the trace names the twin the door chose');
  assert.equal(summary?.outcome, 'completed');
  assert.equal(summary?.route, 'worker');
  assert.equal(summary?.preview, '(private)');
  assert.ok(summary?.taskId, 'linked to the ledger task');
  const stored = readTrace(config, summary!.taskId!);
  const kinds = stored!.spans.map(item => `${item.kind}:${item.name}`);
  for (const expected of ['door:door', 'privacy:leak.vet', 'route:route', 'privacy:leak.check']) {
    assert.ok(kinds.includes(expected), `${expected} in ${kinds.join(', ')}`);
  }
  assert.equal(stored!.spans.filter(item => item.kind === 'model').length, 2, 'two worker calls');
  assert.ok(stored!.spans.some(item => item.kind === 'tool' && item.attrs.tool === 'current_time'));
  assert.ok(stored!.spans.some(item => item.kind === 'memory' && item.name === 'memory.retrieve'));
  const door = stored!.spans.find(item => item.kind === 'door');
  assert.equal(door?.attrs.switched, true);

  // Nothing the owner said reaches the trace file.
  for (const name of readdirSync(root).filter(file => file.startsWith('traces.db'))) {
    const bytes = readFileSync(join(root, name)).toString('latin1');
    assert.doesNotMatch(bytes, /482913|mat batana|kitne baje/u, name);
  }
});
