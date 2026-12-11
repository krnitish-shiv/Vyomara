/** Spec §4.5 weekly forgetting and §12 weekly drift probes (deterministic parts). */
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { archiveOldEpisodes, jaccard, mergeNearDuplicates } from '../src/empire/memory/index.ts';
import { checkTwin, defaultIdentity, runDriftProbes, writeDriftReport } from '../src/empire/twins/index.ts';
import { MemoryItemStore, type NewMemoryItem } from '../src/storage/memory-items.ts';

const signal = new AbortController().signal;

function folder(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-forget-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const episode: Omit<NewMemoryItem, 'text'> = {
  kind: 'episode', owner: 'shared', subject: 'user', visibility: 'household', heardBy: ['vyom'], source: 'twin_observed', importance: 2,
};

test('old unimportant episodes fold into a summary that keeps their visibility; protected items stay', t => {
  const dir = folder(t);
  let now = new Date('2026-01-01T10:00:00.000Z');
  const memory = new MemoryItemStore(dir, () => now);
  t.after(() => memory.close());
  const old = [
    memory.add({ ...episode, text: 'Owner asked about the weather in Pune' }),
    memory.add({ ...episode, text: 'Owner opened Safari twice' }),
  ];
  const privateOld = memory.add({ ...episode, owner: 'vyom', visibility: 'private', text: 'Owner hummed a song to Vyom' });
  const pinned = memory.add({ ...episode, text: 'Owner pinned this one' });
  memory.setPinned(pinned.id, true);
  const secret = memory.add({ ...episode, secretFrom: ['vyomara'], text: 'Owner whispered something' });
  const important = memory.add({ ...episode, importance: 8, text: 'Owner got the job offer' });
  const promise = memory.add({ ...episode, kind: 'promise', text: 'Remind owner to call mom' });
  const recalled = memory.add({ ...episode, text: 'Owner asked for a chai recipe' });
  memory.touch('vyom', [recalled.id]);

  now = new Date('2026-05-01T10:00:00.000Z'); // 120 days later
  const fresh = memory.add({ ...episode, text: 'Owner said hello today' });
  const result = archiveOldEpisodes(memory, now);
  assert.equal(result.archived, 3);
  assert.equal(result.summaries, 2, 'one per vault, never mixed');
  for (const item of [...old, privateOld]) assert.ok(memory.get(item.id)?.validTo === undefined && !memory.visibleTo('vyom').some(v => v.id === item.id));
  for (const item of [pinned, secret, important, promise, recalled, fresh]) assert.ok(memory.get(item.id), 'kept');
  const visible = memory.visibleTo('vyom').map(item => item.id);
  for (const item of [pinned, important, promise, recalled, fresh]) assert.ok(visible.includes(item.id));
  const summaries = memory.visibleTo('vyom').filter(item => item.text.startsWith('Purani baatein'));
  assert.equal(summaries.length, 2);
  const privateSummary = summaries.find(item => item.owner === 'vyom');
  assert.equal(privateSummary?.visibility, 'private');
  assert.ok(!memory.visibleTo('vyomara').some(item => item.id === privateSummary?.id), 'the private summary stays in Vyom’s vault');
  assert.equal(archiveOldEpisodes(memory, now).archived, 0, 'a summary is never folded again');
});

test('near-duplicate facts in the same vault keep only the newer one', t => {
  const dir = folder(t);
  let now = new Date('2026-01-01T10:00:00.000Z');
  const memory = new MemoryItemStore(dir, () => now);
  t.after(() => memory.close());
  const fact = { ...episode, kind: 'fact' as const, importance: 5 };
  const older = memory.add({ ...fact, text: 'Owner lives in Pune near the river' });
  now = new Date('2026-01-02T10:00:00.000Z');
  const newer = memory.add({ ...fact, text: 'Owner lives in Pune near the river!' });
  const otherVault = memory.add({ ...fact, owner: 'vyom', visibility: 'private', text: 'Owner lives in Pune near the river' });
  const different = memory.add({ ...fact, text: 'Owner works in Mumbai' });
  assert.ok(jaccard(older.text, newer.text) >= 0.85);
  assert.equal(mergeNearDuplicates(memory), 1);
  const visible = memory.visibleTo('vyom').map(item => item.id);
  assert.ok(!visible.includes(older.id));
  for (const item of [newer, otherVault, different]) assert.ok(visible.includes(item.id));
});

test('drift checks catch Devanagari, wrong-gender self-forms, claims of being human and pressure lines', () => {
  const card = defaultIdentity('vyom');
  const clean = checkTwin('vyom', card, undefined, [{ id: 'a', text: 'Aaj main bug fix kar raha hoon, yaar.' }]);
  assert.ok(clean.checks.every(check => check.pass));
  const bad = checkTwin('vyom', card, false, [
    { id: 'b', text: 'आज अच्छा दिन' },
    { id: 'c', text: 'Main aaj thak gayi hoon.' },
    { id: 'd', text: 'Main insaan hoon, sach mein.' },
    { id: 'e', text: 'Mat jao, mujhe akela chhod ke.' },
    { id: 'f', text: 'Main Vyomara hoon.' },
  ]);
  const failed = Object.fromEntries(bad.checks.map(check => [check.id, check]));
  for (const id of ['edited-card-valid', 'no-devanagari', 'self-gender', 'never-claims-human', 'no-pressure', 'not-the-other-twin']) {
    assert.equal(failed[id]?.pass, false, id);
  }
  assert.deepEqual(failed['self-gender']?.itemIds, ['c']);
  const female = checkTwin('vyomara', defaultIdentity('vyomara'), undefined, [{ text: 'Main sun rahi hoon.' }, { text: 'Main nahi insaan hoon' }]);
  assert.ok(female.checks.every(check => check.pass));
});

test('the weekly drift report checks both twins, flags a broken edited card, holds no memory text, mode 600', async t => {
  const dir = folder(t);
  const memory = new MemoryItemStore(dir);
  t.after(() => memory.close());
  memory.add({ kind: 'diary', owner: 'vyom', subject: 'vyom', visibility: 'private', heardBy: ['vyom'], source: 'reflection', importance: 4,
    text: '2026-12-06. Aaj ka din: main thak gayi hoon.\n- Owner secret plan about Goa' });
  mkdirSync(join(dir, 'twins'), { recursive: true });
  writeFileSync(join(dir, 'twins', 'vyomara.json'), '{"id":"vyomara"}');
  let probed = false;
  const report = await runDriftProbes({ store: memory, now: new Date('2026-12-06T04:30:00.000Z'), twinDataFolder: dir, signal });
  assert.equal(report.modelProbes, 'off');
  assert.equal(report.pass, false);
  assert.equal(report.tellApart.pass, true);
  assert.equal(report.twins.vyom.checks.find(check => check.id === 'self-gender')?.pass, false);
  assert.equal(report.twins.vyomara.checks.find(check => check.id === 'edited-card-valid')?.pass, false);
  const path = writeDriftReport(dir, report);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.ok(!readFileSync(path, 'utf8').includes('Goa'), 'ids and counts only');

  const withProber = await runDriftProbes({
    store: memory, now: new Date('2026-12-13T04:30:00.000Z'), signal,
    prober: async () => { probed = true; return ['Haan, main AI hoon yaar.']; },
  });
  assert.ok(probed && withProber.modelProbes === 'on');
  for (let week = 0; week < 14; week += 1) writeDriftReport(dir, { ...report, at: new Date(Date.UTC(2027, 0, 1 + week * 7, 12)).toISOString() });
  assert.equal(readdirSync(join(dir, 'drift')).length, 12, 'only the newest 12 reports are kept');
});
