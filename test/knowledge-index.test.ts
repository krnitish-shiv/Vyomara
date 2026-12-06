/** Knowledge index (spec §4.3, §9.1): embedder, vectors under the access rule, RRF with FTS, graceful fallback. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { indexMemories, queryVector, semanticLeaks } from '../src/app/knowledge.ts';
import { loadConfig } from '../src/config/config.ts';
import { TwinMemory } from '../src/empire/memory/twin-memory.ts';
import { EMBED_DIMENSIONS, OllamaEmbedder, normalize, type Embedder } from '../src/engines/embed.ts';
import { MemoryItemStore, type NewMemoryItem } from '../src/storage/memory-items.ts';

const signal = new AbortController().signal;

function folder(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-knowledge-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const base: Omit<NewMemoryItem, 'text'> = { kind: 'fact', owner: 'shared', subject: 'user', visibility: 'household', heardBy: ['vyom'], source: 'user_said', importance: 5 };

/** A toy embedder: one dimension per topic word, so "trains" and "railway" land together. */
const TOPICS = [['train', 'railway', 'rail'], ['chai', 'tea'], ['gift', 'surprise', 'birthday'], ['code', 'typescript']];
const fakeEmbedder = (model = 'fake-embed'): Embedder & { calls: number } => {
  const embedder = {
    model, calls: 0,
    async embed(texts: readonly string[]) {
      embedder.calls += 1;
      return texts.map(text => normalize([...TOPICS.map(words => (words.some(word => text.toLowerCase().includes(word)) ? 1 : 0)), 0.01]));
    },
  };
  return embedder;
};

test('the Ollama embedder cuts to 512 dimensions, normalises, and names a missing model', async t => {
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => { raw += chunk; });
    request.on('end', () => {
      const body = JSON.parse(raw) as { model: string; input: string[] };
      if (body.model === 'missing') { response.statusCode = 404; response.end('{}'); return; }
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ embeddings: body.input.map(() => Array.from({ length: 1024 }, (_, index) => (index < 2 ? 3 : 0))) }));
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  const [vector] = await new OllamaEmbedder({ baseUrl, model: 'qwen3-embedding:0.6b' }).embed(['hello'], signal);
  assert.equal(vector?.length, EMBED_DIMENSIONS);
  assert.ok(Math.abs((vector![0]! ** 2 + vector![1]! ** 2) - 1) < 1e-6);
  await assert.rejects(new OllamaEmbedder({ baseUrl, model: 'missing' }).embed(['x'], signal), (error: unknown) => (error as { code?: string }).code === 'model-not-found');
});

test('nearest never crosses the access rule; forget and edit drop the vector', async t => {
  const dir = folder(t);
  const store = new MemoryItemStore(dir);
  t.after(() => store.close());
  const shared = store.add({ ...base, text: 'Owner loves long railway journeys' });
  const secret = store.add({ ...base, owner: 'vyomara', visibility: 'private', heardBy: ['vyomara'], text: 'Surprise birthday gift plan for Vyom' });
  const embedder = fakeEmbedder();
  for (const item of store.unembedded(embedder.model)) store.setVector(item.id, embedder.model, (await embedder.embed([item.text], signal))[0]!);
  assert.equal(store.unembedded(embedder.model).length, 0);
  const [gift] = await embedder.embed(['birthday gift ideas'], signal);
  assert.deepEqual(store.nearest('vyomara', embedder.model, gift!, 1), [secret.id]);
  assert.ok(!store.nearest('vyom', embedder.model, gift!).includes(secret.id), 'Vyom never gets Vyomara’s private item by vector');
  store.edit(shared.id, 'Owner loves long train journeys');
  assert.deepEqual(store.unembedded(embedder.model).map(item => item.id), [shared.id], 'an edit is embedded again');
  store.forget(secret.id);
  assert.deepEqual(store.nearest('vyomara', embedder.model, gift!), [], 'a forgotten item has no vector');
});

test('the vector list brings in a memory that full-text search misses', async t => {
  const dir = folder(t);
  // A clock that moves a minute per item: the railway note is clearly the oldest, the rest spread out.
  let minute = 0;
  const store = new MemoryItemStore(dir, () => new Date(Date.UTC(2026, 11, 1, 9, minute++)));
  t.after(() => store.close());
  const railway = store.add({ ...base, importance: 3, text: 'Owner prefers railway travel over flights' });
  for (let index = 0; index < 30; index += 1) store.add({ ...base, importance: 3, text: `Owner note number ${index} about office work` });
  const embedder = fakeEmbedder();
  await indexMemories({ ...loadConfig({ VYOM_PROVIDER: 'placeholder', VYOM_DATA_DIR: dir }), embeddings: true }, signal, embedder);
  const [query] = await embedder.embed(['which train should I take?'], signal);
  const prompt = 'which train should I take?';
  const rank = (entries: readonly { id: string }[]) => entries.findIndex(entry => entry.id === railway.id);
  const without = new TwinMemory(store, 'vyom', prompt, { readOnly: true }).relevant(undefined, 100_000, prompt);
  const withVector = new TwinMemory(store, 'vyom', prompt, { readOnly: true, queryVector: { vector: query!, model: embedder.model } }).relevant(undefined, 100_000, prompt);
  // Old and unimportant, so FTS alone ("train" vs "railway") leaves it last; relevance from the vector lifts it.
  assert.equal(rank(without), without.length - 1);
  assert.ok(rank(withVector) < rank(without) - 10, `vector list lifts it (rank ${rank(without)} → ${rank(withVector)})`);
});

test('the request embedding is off by default, gives up when slow, and a failing embedder trips the breaker', async () => {
  const config = loadConfig({ VYOM_PROVIDER: 'placeholder', VYOM_DATA_DIR: '/tmp/vyomara-test-unused', VYOM_OLLAMA_BASE_URL: 'http://127.0.0.1:1' });
  assert.equal(await queryVector(config, 'hi', signal, fakeEmbedder()), undefined, 'off unless VYOM_EMBEDDINGS=on');
  const on = { ...config, embeddings: true as const };
  assert.ok(await queryVector(on, 'train times', signal, fakeEmbedder()));
  const slow: Embedder = { model: 'slow', embed: (_texts, wait) => new Promise((_, reject) => wait.addEventListener('abort', () => reject(new Error('timeout')))) };
  const started = Date.now();
  assert.equal(await queryVector(on, 'hello', signal, slow), undefined);
  assert.ok(Date.now() - started < 2_000, 'a slow embedder never holds the request long');
  const broken = { model: 'broken', calls: 0, async embed() { broken.calls += 1; throw new Error('down'); } };
  for (let index = 0; index < 4; index += 1) await queryVector(on, 'hello', signal, broken);
  assert.ok(broken.calls <= 3, `the breaker stops asking a dead embedder (${broken.calls} calls)`);
});

test('a paraphrased secret is caught by embedding similarity; the index off means no semantic check', async t => {
  const dir = folder(t);
  const store = new MemoryItemStore(dir);
  t.after(() => store.close());
  const secret = store.add({ ...base, owner: 'vyom', visibility: 'private', heardBy: ['vyom'], secretFrom: ['vyomara'], text: 'Owner plans a surprise party for Vyomara' });
  store.add({ ...base, text: 'Owner likes chai' });
  const embedder = fakeEmbedder();
  // Its own base URL: a breaker opened by another test must not close this check.
  const on = { ...loadConfig({ VYOM_PROVIDER: 'placeholder', VYOM_DATA_DIR: dir }), embeddings: true as const, ollamaBaseUrl: 'http://127.0.0.1:2' };
  await indexMemories(on, signal, embedder);
  const reply = 'Haan, kuch special birthday celebration ki tayyari chal rahi hai tumhare liye.';
  assert.deepEqual(await semanticLeaks(on, store, 'vyomara', reply, signal, embedder), [secret.id], 'kept from Vyomara, said in other words');
  assert.deepEqual(await semanticLeaks(on, store, 'vyom', reply, signal, embedder), [], 'Vyom may know it');
  assert.deepEqual(await semanticLeaks(on, store, 'vyomara', 'Chai peete hain, kya kehti ho?', signal, embedder), []);
  assert.deepEqual(await semanticLeaks({ ...on, embeddings: undefined } as never, store, 'vyomara', reply, signal, embedder), []);
});
