/** Spec §4.5 daily life: the weekly routine template and the fiction cap (kind fiction, ≤ 2 a day, never a fact). */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { recalledText, TwinMemory } from '../src/empire/memory/twin-memory.ts';
import {
  addFiction, chunksFor, currentChunk, dailyFiction, fictionLeft, isRoutine, MAX_FICTION_PER_DAY, pickMoments, renderPlanChunk, routineFor,
  type FictionWriter,
} from '../src/empire/twins/index.ts';
import { MemoryItemStore } from '../src/storage/memory-items.ts';

const signal = new AbortController().signal;

function store(t: { after: (fn: () => void) => void }, now: () => Date): MemoryItemStore {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-routine-'));
  const memory = new MemoryItemStore(dir, now);
  t.after(() => {
    memory.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return memory;
}

test('both shipped routines are valid: 5–8 chunks a day, ascending times, every day of the week', () => {
  for (const twin of ['vyom', 'vyomara'] as const) {
    const routine = routineFor(twin);
    for (let day = 0; day < 7; day += 1) {
      const chunks = chunksFor(routine, new Date(2026, 11, 6 + day, 12));
      assert.ok(chunks.length >= 5 && chunks.length <= 8, `${twin} day ${day}`);
    }
  }
  assert.equal(isRoutine({ id: 'vyom', default: [{ from: '07:00', activity: 'chai' }] }, 'vyom'), false, 'too few chunks');
  const shuffled = routineFor('vyom').default.slice().reverse();
  assert.equal(isRoutine({ id: 'vyom', default: shuffled }, 'vyom'), false, 'times must ascend');
  assert.equal(isRoutine({ ...routineFor('vyom'), id: 'vyomara' }, 'vyom'), false, 'wrong twin');
});

test('the current chunk follows the clock and Sunday has its own day', () => {
  const routine = routineFor('vyom');
  assert.equal(currentChunk(routine, new Date(2026, 11, 7, 14, 0)).from, '13:00'); // Monday
  assert.equal(currentChunk(routine, new Date(2026, 11, 7, 5, 0)).from, '21:00', 'before the first chunk: Sunday night');
  assert.notDeepEqual(chunksFor(routine, new Date(2026, 11, 6, 12)), routine.default);
  assert.match(renderPlanChunk(routine, new Date(2026, 11, 7, 14, 0)), /^Your own day \(imagined routine, not about the owner\): since 13:00/u);
});

test('fiction is capped at 2 a day per twin, labelled, the twin’s own, and resets the next day', async t => {
  let now = new Date(2026, 11, 7, 8, 0);
  const memory = store(t, () => now);
  const added = await dailyFiction({ store: memory, twin: 'vyom', now, signal });
  assert.equal(added.length, MAX_FICTION_PER_DAY);
  for (const item of added) {
    assert.equal(item.kind, 'fiction');
    assert.equal(item.source, 'fiction');
    assert.equal(item.subject, 'vyom', 'about the twin, never the owner or the world');
  }
  assert.equal(fictionLeft(memory, 'vyom', now), 0);
  assert.equal(addFiction(memory, 'vyom', 'ek aur kahani', now), 'cap');
  assert.deepEqual(await dailyFiction({ store: memory, twin: 'vyom', now, signal }), [], 'a second run adds nothing');
  assert.equal(fictionLeft(memory, 'vyomara', now), 2, 'the cap is per twin');

  now = new Date(2026, 11, 8, 8, 0);
  assert.equal(fictionLeft(memory, 'vyom', now), 2);
});

test('an invented line about the owner, a secret, Devanagari or a leak is refused', t => {
  const now = new Date(2026, 11, 7, 8, 0);
  const memory = store(t, () => now);
  memory.add({
    kind: 'fact', owner: 'vyomara', subject: 'user', visibility: 'private', heardBy: ['vyomara'], source: 'user_said',
    text: 'Owner is learning salsa dancing in secret', importance: 6,
  });
  assert.equal(addFiction(memory, 'vyom', 'Aaj owner ne mujhe pizza khilaya', now), 'about-owner');
  assert.equal(addFiction(memory, 'vyom', 'Aaj aapke saath chai pi', now), 'about-owner');
  assert.equal(addFiction(memory, 'vyom', 'otp 482913 hai', now), 'secret');
  assert.equal(addFiction(memory, 'vyom', 'आज चाय पी', now), 'devanagari');
  assert.equal(addFiction(memory, 'vyom', 'learning salsa dancing in secret classes', now), 'leak');
  assert.equal(fictionLeft(memory, 'vyom', now), 2, 'refusals do not count');
});

test('a fiction writer is data: its lines pass the same checks, template moments fill the rest', async t => {
  const now = new Date(2026, 11, 7, 8, 0);
  const memory = store(t, () => now);
  const writer: FictionWriter = async ({ count }) => {
    assert.equal(count, 2);
    return ['Owner ke liye maine cake banaya', 'ek purani chess game dobara khelli', 'teesri line jo cap ke bahar hai'];
  };
  const added = await dailyFiction({ store: memory, twin: 'vyom', now, writer, signal });
  assert.equal(added.length, 2);
  assert.equal(added[0]?.text, 'ek purani chess game dobara khelli');
  assert.ok(pickMoments(routineFor('vyom'), now, 2).includes(added[1]!.text), 'then a template moment');
});

test('the twins recall fiction as imagined and diaries as diaries, never as plain facts', t => {
  const now = new Date(2026, 11, 7, 8, 0);
  const memory = store(t, () => now);
  const item = addFiction(memory, 'vyom', 'chess puzzle teen chaal mein solve hua', now);
  assert.ok(typeof item !== 'string');
  assert.match(recalledText(item), /^Imagined daily life of Vyom \(made up, not a fact about the owner\): /u);
  assert.equal(recalledText({ kind: 'fact', owner: 'shared', text: 'x' }), 'x');
  const recalled = new TwinMemory(memory, 'vyomara').relevant(undefined, 4_800, 'chess puzzle');
  assert.ok(recalled.some(entry => entry.text.startsWith('Imagined daily life of Vyom')), 'Vyomara knows her twin’s day, as imagined');
});
