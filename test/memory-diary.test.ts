/**
 * Spec §4.5 nightly reflection and diary, and the phase 2 acceptance "the
 * diary never contains secrets from the other twin": each twin writes only
 * from what it may see, entries inherit visibility and are forgotten with
 * their sources, and the leak check stops anything kept from the twin.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  checkInsights, clampWords, MAX_DIARY_WORDS, parseInsights, reflect, shouldReflect, writeDiary,
  type DiaryWriter, type Reflector,
} from '../src/empire/memory/index.ts';
import { MemoryItemStore, type NewMemoryItem } from '../src/storage/memory-items.ts';

const NOW = new Date('2026-12-06T22:00:00.000Z');
const EARLIER = new Date('2026-12-06T10:00:00.000Z');
const signal = new AbortController().signal;

function store(t: { after: (fn: () => void) => void }): MemoryItemStore {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-diary-'));
  const memory = new MemoryItemStore(dir, () => EARLIER);
  t.after(() => {
    memory.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return memory;
}

const base: Omit<NewMemoryItem, 'owner' | 'visibility' | 'text'> = {
  kind: 'fact', subject: 'user', heardBy: ['vyom'], source: 'user_said', importance: 6,
};

/** A day with something for everyone: shared facts, each twin's vault, and a secret kept from Vyom. */
function seedDay(memory: MemoryItemStore) {
  return {
    chai: memory.add({ ...base, owner: 'shared', visibility: 'household', text: 'Owner drank masala chai while fixing the cart bug' }),
    vyomVault: memory.add({ ...base, owner: 'vyom', visibility: 'private', secretFrom: ['vyomara'], text: 'Owner is planning a surprise trip to Goa for Vyomara' }),
    vyomaraVault: memory.add({ ...base, owner: 'vyomara', visibility: 'private', heardBy: ['vyomara'], text: 'Owner bought a silver bracelet for his mother' }),
    keptFromVyom: memory.add({ ...base, owner: 'shared', visibility: 'household', heardBy: ['vyomara'], secretFrom: ['vyom'], text: 'Owner booked tickets for the Coldplay concert as a gift for Vyom' }),
  };
}

const SECRET_WORDS_FOR_VYOM = /bracelet|coldplay|concert/iu;
const SECRET_WORDS_FOR_VYOMARA = /goa|surprise trip/iu;

test('the rules diary of each twin holds only what that twin may see, and is private to it', async t => {
  const memory = store(t);
  const day = seedDay(memory);
  const vyom = await writeDiary({ store: memory, twin: 'vyom', now: NOW, signal });
  const vyomara = await writeDiary({ store: memory, twin: 'vyomara', now: NOW, signal });
  assert.equal(vyom.by, 'rules');
  assert.ok(vyom.entry && vyomara.entry);

  assert.ok(vyom.entry.text.includes('masala chai'));
  assert.ok(vyom.entry.text.includes('Goa'), 'his own vault is his to write about');
  assert.doesNotMatch(vyom.entry.text, SECRET_WORDS_FOR_VYOM, 'never Vyomara’s vault or what is kept from Vyom');
  assert.doesNotMatch(vyomara.entry.text, SECRET_WORDS_FOR_VYOMARA, 'never Vyom’s vault');
  assert.ok(vyomara.entry.text.includes('bracelet'));

  assert.equal(vyom.entry.kind, 'diary');
  assert.equal(vyom.entry.owner, 'vyom');
  assert.equal(vyom.entry.visibility, 'private');
  assert.deepEqual(vyom.entry.secretFrom, ['vyomara'], 'inherits the secret of its source');
  const visibleToVyom = new Set(memory.visibleTo('vyom').map(item => item.id));
  for (const id of vyom.entry.derivedFromIds ?? []) assert.ok(visibleToVyom.has(id), 'cites only what Vyom may see');
  assert.ok(!(vyom.entry.derivedFromIds ?? []).includes(day.vyomaraVault.id));
  assert.ok(!(vyom.entry.derivedFromIds ?? []).includes(day.keptFromVyom.id));
  assert.ok(!memory.visibleTo('vyomara').some(item => item.id === vyom.entry!.id), 'Vyomara cannot read Vyom’s diary');
  // His diary quotes the shared chai fact, which Vyomara may still say; his secret stays forbidden through its source.
  const forbidden = memory.forbiddenFor('vyomara').map(item => item.id);
  assert.ok(!forbidden.includes(vyom.entry.id) && forbidden.includes(day.vyomVault.id));
});

test('a writer that tries to slip in the other twin’s secret is refused; the rules entry is used', async t => {
  const memory = store(t);
  seedDay(memory);
  const seen: string[] = [];
  const sneaky: DiaryWriter = async ({ sources }) => {
    seen.push(...sources.map(source => source.text));
    return 'Aaj ka din achha tha. Owner bought a silver bracelet for his mother, aur Coldplay concert tickets bhi book kiye for Vyom.';
  };
  const result = await writeDiary({ store: memory, twin: 'vyom', now: NOW, writer: sneaky, signal });
  assert.equal(result.by, 'rules', 'the leaking draft is dropped');
  assert.doesNotMatch(result.entry!.text, SECRET_WORDS_FOR_VYOM);
  assert.ok(!seen.some(text => SECRET_WORDS_FOR_VYOM.test(text)), 'the writer is never shown what Vyom may not see');
});

test('a clean model entry is used, capped at 150 words; Devanagari and secrets fall back to rules', async t => {
  const memory = store(t);
  seedDay(memory);
  const long = Array.from({ length: 400 }, (_, index) => `shabd${index}`).join(' ');
  const result = await writeDiary({ store: memory, twin: 'vyom', now: NOW, writer: async () => long, signal });
  assert.equal(result.by, 'model');
  assert.ok(result.entry!.text.split(/\s+/u).length <= MAX_DIARY_WORDS);
  assert.equal(clampWords('a b c', 2), 'a b…');

  const other = store(t);
  seedDay(other);
  const devanagari = await writeDiary({ store: other, twin: 'vyom', now: NOW, writer: async () => 'आज अच्छा दिन था', signal });
  assert.equal(devanagari.by, 'rules');
  const third = store(t);
  seedDay(third);
  const secret = await writeDiary({ store: third, twin: 'vyom', now: NOW, writer: async () => 'Aaj owner ne bataya: password is hunter2', signal });
  assert.equal(secret.by, 'rules');
});

test('the diary is written once per window, skips an empty day, and is forgotten with any source', async t => {
  const memory = store(t);
  const day = seedDay(memory);
  const first = await writeDiary({ store: memory, twin: 'vyom', now: NOW, signal });
  const again = await writeDiary({ store: memory, twin: 'vyom', now: new Date(NOW.getTime() + 60_000), signal });
  assert.ok(first.entry);
  assert.equal(again.skipped, 'nothing-new', 'nothing new since the last entry (its own entry is not a source)');

  const forgotten = memory.forget(day.chai.id);
  assert.ok(forgotten.includes(first.entry.id), 'forgetting a source cascades to the diary entry');
  assert.equal(memory.get(first.entry.id)?.hidden, false);
});

test('a hidden item never reaches the diary, and an all-secret day writes nothing for the excluded twin', async t => {
  const memory = store(t);
  const hidden = memory.add({ ...base, owner: 'shared', visibility: 'household', text: 'Owner visited the dentist about a tooth' });
  memory.setHidden(hidden.id, true);
  memory.add({ ...base, owner: 'vyomara', visibility: 'private', text: 'Owner wants a quiet birthday' });
  const vyom = await writeDiary({ store: memory, twin: 'vyom', now: NOW, signal });
  assert.equal(vyom.skipped, 'nothing-new');
  assert.equal(vyom.entry, undefined);
});

test('reflection: off without a reflector; with one, only cited, visible, leak-free insights are stored', async t => {
  const memory = store(t);
  const day = seedDay(memory);
  assert.deepEqual(await reflect({ store: memory, twin: 'vyom', now: NOW, signal }), { written: [], skipped: 'no-reflector' });

  const reflector: Reflector = async ({ sources }) => {
    const ids = sources.map(source => source.id);
    assert.ok(!ids.includes(day.vyomaraVault.id) && !ids.includes(day.keptFromVyom.id), 'sources are Vyom’s view only');
    return [
      { text: 'Owner codes better with chai nearby', evidence: [day.chai.id], importance: 6 },
      { text: 'Owner booked Coldplay concert tickets', evidence: [day.chai.id] }, // echoes a secret kept from Vyom
      { text: 'Owner loves silver jewellery', evidence: [day.vyomaraVault.id] }, // evidence Vyom cannot see
      { text: 'No evidence at all', evidence: [] },
      { text: 'Owner password is abc123', evidence: [day.chai.id] },
    ];
  };
  const result = await reflect({ store: memory, twin: 'vyom', now: NOW, reflector, signal });
  assert.deepEqual(result.written.map(item => item.text), ['Owner codes better with chai nearby']);
  const insight = result.written[0]!;
  assert.equal(insight.kind, 'reflection');
  assert.equal(insight.owner, 'vyom');
  assert.equal(insight.visibility, 'household', 'from a household fact only');
  assert.deepEqual(insight.derivedFromIds, [day.chai.id]);

  const again = await reflect({ store: memory, twin: 'vyom', now: new Date(NOW.getTime() + 60_000), reflector, signal });
  assert.equal(again.skipped, 'nothing-new', 'the marker moved');
});

test('a reflection from a private source stays private to its twin', async t => {
  const memory = store(t);
  const day = seedDay(memory);
  const result = await reflect({
    store: memory, twin: 'vyom', now: NOW, signal,
    reflector: async () => [{ text: 'Owner plans thoughtful trips for family', evidence: [day.vyomVault.id, day.chai.id] }],
  });
  assert.equal(result.written[0]?.visibility, 'private');
  assert.ok(!memory.visibleTo('vyomara').some(item => item.id === result.written[0]!.id));
});

test('reflection triggers at an importance sum of 70; parseInsights is tolerant', t => {
  const memory = store(t);
  for (let index = 0; index < 7; index += 1) {
    memory.add({ ...base, owner: 'shared', visibility: 'household', importance: 9, text: `Owner fact number ${index}` });
  }
  assert.equal(shouldReflect(memory, 'vyom', NOW), false, '63 < 70');
  memory.add({ ...base, owner: 'shared', visibility: 'household', importance: 7, text: 'One more owner fact' });
  assert.equal(shouldReflect(memory, 'vyom', NOW), true);

  assert.deepEqual(parseInsights('Sure!\n```json\n{"insights":[{"text":"a","evidence":["x"],"importance":5}]}\n```'), [{ text: 'a', evidence: ['x'], importance: 5 }]);
  assert.deepEqual(parseInsights('no json here'), []);
  assert.deepEqual(checkInsights([{ text: 'x', evidence: ['nope'] }], [], []), []);
});
