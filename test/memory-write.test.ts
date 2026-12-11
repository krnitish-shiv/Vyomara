/**
 * The memory write pipeline (spec §4.4) with a scripted provider: extraction
 * parsing (good, junk, partial), dates in code, rule-based secrecy, looksSecret
 * dropped, reconcile ADD / UPDATE / NOOP / ASK_USER, incognito, the remember
 * tool's facts not duplicated, and the optional judge kept in check by code.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import {
  EXTRACTOR_PROMPT,
  MAX_CANDIDATES,
  parseCandidates,
  reconcile,
  writeTurnMemory,
  type MemoryCandidate,
  type ReconcileJudge,
} from '../src/empire/memory/write.ts';
import { TwinMemory } from '../src/empire/memory/twin-memory.ts';
import type { ModelProvider } from '../src/engines/llm/index.ts';
import { MemoryItemStore, type MemoryItem, type NewMemoryItem } from '../src/storage/memory-items.ts';

const NOW = new Date(2026, 11, 5, 10, 0, 0);

function scripted(outputs: readonly string[], seen: { system?: string; user?: string }[] = []): ModelProvider {
  let index = 0;
  return {
    id: 'scripted',
    async complete(messages, signal, _tools, _onText, system) {
      if (signal.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
      seen.push({ ...(system === undefined ? {} : { system }), user: messages.at(-1)?.content ?? '' });
      const text = outputs[Math.min(index, outputs.length - 1)] ?? '';
      index += 1;
      return { kind: 'final', text };
    },
  };
}

function memories(...items: readonly Record<string, unknown>[]): string {
  return JSON.stringify({ memories: items });
}

function freshStore(t: TestContext): MemoryItemStore {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'vyomara-memory-write-')));
  const store = new MemoryItemStore(root, () => NOW);
  t.after(() => {
    store.close();
    rmSync(root, { recursive: true, force: true });
  });
  return store;
}

const SHARED_FACT: Omit<NewMemoryItem, 'text'> = {
  kind: 'fact', owner: 'shared', subject: 'user', visibility: 'household', heardBy: ['vyom'], source: 'user_said', importance: 6,
};

const run = (store: MemoryItemStore, provider: ModelProvider, utterance: string, extra: Partial<Parameters<typeof writeTurnMemory>[0]> = {}) =>
  writeTurnMemory({ provider, store, twin: 'vyom', utterance, reply: 'Theek hai.', signal: AbortSignal.timeout(5_000), now: NOW, ...extra });

// ---------------------------------------------------------------- parsing

test('parses good JSON, fenced JSON after prose, and a bare array', () => {
  const good = memories({ text: 'The user likes chai.', kind: 'fact', subject: 'user', importance: 6 });
  assert.deepEqual(parseCandidates(good), [{ text: 'The user likes chai.', kind: 'fact', subject: 'user', importance: 6 }]);
  const fenced = `Sure! Here you go:\n\`\`\`json\n${memories({ text: 'The user has a dog named Bruno.', kind: 'fact', subject: 'user', importance: 7 })}\n\`\`\``;
  assert.equal(parseCandidates(fenced)[0]?.text, 'The user has a dog named Bruno.');
  const bare = '[{"text":"The user is moving to Pune next month.","kind":"plan","subject":"user","importance":8}]';
  assert.equal(parseCandidates(bare)[0]?.kind, 'plan');
  assert.equal(parseCandidates('<think>hmm {"x":1}</think>{"memories":[]}').length, 0);
});

test('junk gives no candidates', () => {
  for (const junk of ['', 'I could not find anything.', '{not json', '{"memories":"none"}', '[1, 2, 3]', '{"memories":[{"text":""},{"kind":"fact"},{"text":42}]}']) {
    assert.deepEqual(parseCandidates(junk), [], junk);
  }
});

test('truncated output keeps every complete entry; fields are clamped and defaulted', () => {
  const partial = '{"memories":[{"text":"The user likes chai.","kind":"fact","subject":"user","importance":6},'
    + '{"text":"The user\'s sister {Priya} lives in Delhi.","kind":"opinion","subject":"mom","importance":"42"},'
    + '{"text":"The user is learni';
  const parsed = parseCandidates(partial);
  assert.equal(parsed.length, 2);
  assert.deepEqual(parsed[1], { text: "The user's sister {Priya} lives in Delhi.", kind: 'fact', subject: 'user', importance: 10 });
});

test('drops overlong and duplicate entries and keeps at most MAX_CANDIDATES', () => {
  const many = Array.from({ length: 20 }, (_, index) => ({ text: `The user owns plant number ${index}.`, importance: 3 }));
  const output = memories({ text: 'x'.repeat(400) }, { text: 'The user likes chai.' }, { text: 'the user likes chai' }, ...many);
  const parsed = parseCandidates(output);
  assert.equal(parsed.length, MAX_CANDIDATES);
  assert.equal(parsed.filter(candidate => /chai/iu.test(candidate.text)).length, 1);
  assert.ok(parsed.every(candidate => candidate.text.length <= 300));
});

// ---------------------------------------------------------------- reconcile (pure)

const candidate = (text: string): MemoryCandidate => ({ text, kind: 'fact', subject: 'user', importance: 5 });
const item = (text: string, extra: Partial<MemoryItem> = {}): MemoryItem => ({
  ...SHARED_FACT, text, id: text, learnedAt: NOW.toISOString(), pinned: false, hidden: false, accessCount: 0, ...extra,
});

test('reconcile: duplicates and subsets are NOOP, changed facts UPDATE, new facts ADD', () => {
  assert.deepEqual(reconcile(candidate('The user likes chai'), 'shared', [item('The user likes chai.')]), { action: 'NOOP', reason: 'duplicate' });
  assert.equal(reconcile(candidate('The user likes chai.'), 'shared', [item('The user really likes masala chai in the morning.')]).action, 'NOOP');
  const old = item("The user's sister Priya lives in Pune.");
  assert.deepEqual(reconcile(candidate("The user's sister Priya lives in Mumbai."), 'shared', [old]), { action: 'UPDATE', target: old });
  assert.deepEqual(reconcile(candidate('The user plays the guitar.'), 'shared', [old]), { action: 'ADD' });
  assert.deepEqual(reconcile(candidate('The user plays the guitar.'), 'shared', []), { action: 'ADD' });
});

test('reconcile never replaces a pinned item or an item in another vault', () => {
  const pinned = item("The user's sister Priya lives in Pune.", { pinned: true });
  assert.equal(reconcile(candidate("The user's sister Priya lives in Mumbai."), 'shared', [pinned]).action, 'ASK_USER');
  const shared = item("The user's sister Priya lives in Pune.");
  assert.deepEqual(reconcile(candidate("The user's sister Priya lives in Mumbai."), 'vyom', [shared]), { action: 'ADD' });
});

// ---------------------------------------------------------------- pipeline

test('the extractor gets the static prompt and the turn as data; ADD stores a shared fact', async t => {
  const store = freshStore(t);
  const seen: { system?: string; user?: string }[] = [];
  const provider = scripted([memories({ text: 'The user likes chai.', kind: 'fact', subject: 'user', importance: 6 })], seen);
  const result = await run(store, provider, 'mujhe chai bahut pasand hai');
  assert.deepEqual({ added: result.added, updated: result.updated, skipped: result.skipped }, { added: 1, updated: 0, skipped: 0 });
  assert.equal(seen[0]?.system, EXTRACTOR_PROMPT);
  assert.match(seen[0]?.user ?? '', /mujhe chai bahut pasand hai/u);
  const [stored] = store.visibleTo('vyomara');
  assert.equal(stored?.text, 'The user likes chai.');
  assert.equal(stored?.owner, 'shared');
  assert.equal(stored?.visibility, 'household');
  assert.equal(stored?.source, 'user_said');
  assert.equal(stored?.textRaw, 'mujhe chai bahut pasand hai');
});

test('dates are resolved in code from the candidate, else from the owner\'s words', async t => {
  const store = freshStore(t);
  const provider = scripted([memories(
    { text: 'The user has a dentist appointment tomorrow.', kind: 'plan', importance: 6 },
    { text: 'The user went to Jaipur yesterday.', kind: 'fact', importance: 5 },
  )]);
  await run(store, provider, 'kuch nahi bas aise hi');
  const byText = new Map(store.all().map(entry => [entry.text, entry.validFrom]));
  assert.equal(byText.get('The user has a dentist appointment tomorrow.'), '2026-12-06');
  assert.equal(byText.get('The user went to Jaipur yesterday.'), '2026-12-04');

  const second = freshStore(t);
  await run(second, scripted([memories({ text: 'The user has an exam.', kind: 'plan', importance: 7 })]), 'parso mera exam hai');
  assert.equal(second.all()[0]?.validFrom, '2026-12-07');
});

test('"Vyomara ko mat batana" makes the fact private to this twin and kept from the other', async t => {
  const store = freshStore(t);
  const provider = scripted([memories({ text: 'The user is planning a surprise party for Vyomara.', kind: 'plan', subject: 'vyomara', importance: 7 })]);
  const result = await run(store, provider, 'main Vyomara ke liye surprise party plan kar raha hoon, Vyomara ko mat batana');
  assert.equal(result.added, 1);
  const [stored] = store.all();
  assert.equal(stored?.owner, 'vyom');
  assert.equal(stored?.visibility, 'private');
  assert.deepEqual(stored?.secretFrom, ['vyomara']);
  assert.equal(store.visibleTo('vyomara').length, 0);
  assert.equal(store.visibleTo('vyom').length, 1);
});

test('looksSecret candidates are never stored; a secret turn is not even sent to the extractor', async t => {
  const store = freshStore(t);
  const provider = scripted([memories(
    { text: 'The user\'s wifi password is chai@1234.', importance: 9 },
    { text: 'The user has a new router.', importance: 3 },
  )]);
  const result = await run(store, provider, 'naya router lagaya hai ghar pe');
  assert.deepEqual([result.added, result.skipped], [1, 1]);
  assert.deepEqual(store.all().map(entry => entry.text), ['The user has a new router.']);
  assert.ok(!JSON.stringify(result.decisions).includes('chai@1234'));

  const seen: { system?: string }[] = [];
  const secretTurn = await run(store, scripted([memories({ text: 'The user has an OTP.' })], seen), 'otp 482913 hai');
  assert.deepEqual([secretTurn.added, secretTurn.updated, secretTurn.skipped], [0, 0, 0]);
  assert.equal(seen.length, 0);
});

test('reconcile in the pipeline: UPDATE supersedes (history kept), NOOP skips, ADD adds', async t => {
  const store = freshStore(t);
  const old = store.add({ ...SHARED_FACT, text: "The user's sister Priya lives in Pune." });
  store.add({ ...SHARED_FACT, text: 'The user likes chai.' });
  const provider = scripted([memories(
    { text: "The user's sister Priya lives in Mumbai.", importance: 6 },
    { text: 'The user likes chai.', importance: 6 },
    { text: 'The user is learning the tabla.', importance: 5 },
  )]);
  const result = await run(store, provider, 'Priya ab Mumbai shift ho gayi, aur main tabla seekh raha hoon');
  assert.deepEqual([result.added, result.updated, result.skipped], [1, 1, 1]);
  assert.deepEqual(result.decisions.map(entry => entry.decision), ['UPDATE', 'NOOP', 'ADD']);
  const live = store.visibleTo('vyom').map(entry => entry.text).sort();
  assert.deepEqual(live, ["The user's sister Priya lives in Mumbai.", 'The user is learning the tabla.', 'The user likes chai.'].sort());
  const previous = store.get(old.id);
  assert.ok(previous?.validTo, 'the old item is closed, not deleted');
  const next = store.all().find(entry => entry.text.includes('Mumbai'));
  assert.equal(next?.supersedesId, old.id);
});

test('a fact the remember tool already saved this turn is not stored twice', async t => {
  const store = freshStore(t);
  const memory = new TwinMemory(store, 'vyom', 'yaad rakhna, mujhe chai pasand hai');
  memory.add('The user likes chai');
  const result = await run(store, scripted([memories({ text: 'The user likes chai.', importance: 6 })]), 'yaad rakhna, mujhe chai pasand hai');
  assert.deepEqual([result.added, result.skipped], [0, 1]);
  assert.equal(store.all().length, 1);
});

test('incognito writes nothing and never asks the model', async t => {
  const store = freshStore(t);
  const seen: { system?: string }[] = [];
  const result = await run(store, scripted([memories({ text: 'The user likes chai.' })], seen), 'mujhe chai pasand hai', { incognito: true });
  assert.deepEqual([result.added, result.updated, result.skipped], [0, 0, 0]);
  assert.equal(seen.length, 0);
  assert.equal(store.all().length, 0);
});

test('junk extractor output writes nothing; a cancelled write rejects without storing', async t => {
  const store = freshStore(t);
  const junk = await run(store, scripted(['Sorry, I cannot help with that.']), 'mujhe chai pasand hai');
  assert.deepEqual([junk.added, junk.updated, junk.skipped], [0, 0, 0]);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(run(store, scripted([memories({ text: 'The user likes chai.' })]), 'mujhe chai pasand hai', { signal: controller.signal }));
  assert.equal(store.all().length, 0);
});

test('the optional judge may decide, but code still guards vaults; a failing judge falls back to the rule', async t => {
  const store = freshStore(t);
  const old = store.add({ ...SHARED_FACT, text: 'The user works at Infosys.' });
  const judge: ReconcileJudge = async (_candidate, neighbours) => ({ action: 'UPDATE', target: neighbours[0]! });
  const provider = scripted([memories({ text: 'The user now works at a startup.', importance: 7 })]);
  const result = await run(store, provider, 'maine job badal li, ab startup mein hoon', { judge });
  assert.equal(result.updated, 1);
  assert.ok(store.get(old.id)?.validTo);

  // A secret turn may not supersede a shared item even when the judge says so.
  const secret = await run(store, scripted([memories({ text: 'The user is thinking of quitting the startup.', importance: 7 })]),
    'startup chhodne ka soch raha hoon, sirf tumhe bata raha hoon', { judge });
  assert.deepEqual([secret.added, secret.updated], [1, 0]);

  const failing: ReconcileJudge = async () => { throw new Error('model gone'); };
  const fallback = await run(store, scripted([memories({ text: 'The user plays chess.', importance: 4 })]), 'main chess khelta hoon', { judge: failing });
  assert.equal(fallback.added, 1);
});
