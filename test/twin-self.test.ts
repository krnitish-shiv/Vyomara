/** The evolving self (spec §3.2): bounded, changed only by explicit paths, logged, revertible, proposals off by default. */
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildTurnContext } from '../src/agent/prompt/system-prompt.ts';
import {
  defaultIdentity,
  defaultSelf,
  EvolvingSelf,
  MAX_SELF_CHARS,
  PROPOSAL_INTERVAL_MS,
  renderIdentity,
  renderSelf,
  SelfChangeError,
  selfProblem,
  selfProposalsEnabled,
} from '../src/empire/twins/index.ts';
import { TwinStateStore } from '../src/storage/twin-state.ts';

const T0 = new Date('2026-12-06T10:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

function open(t: { after: (fn: () => void) => void }, options: { proposals?: boolean } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'vyomara-self-')));
  const store = new TwinStateStore(root);
  t.after(() => {
    store.close();
    rmSync(root, { recursive: true, force: true });
  });
  let now = T0;
  const self = new EvolvingSelf(store, { now: () => now, ...options });
  return { store, self, advance: (ms: number) => { now = new Date(now.getTime() + ms); } };
}

test('each twin starts from a short default self in Roman script', () => {
  for (const twin of ['vyom', 'vyomara'] as const) {
    const text = defaultSelf(twin);
    assert.ok(text.length > 40 && text.length <= MAX_SELF_CHARS, 'about 300 tokens or less');
    assert.equal(selfProblem(text), undefined);
  }
  assert.notEqual(defaultSelf('vyom'), defaultSelf('vyomara'));
});

test('the owner edits the self; the change is logged with who, what and when', t => {
  const { self } = open(t);
  assert.equal(self.view('vyom').isDefault, true);
  const change = self.ownerEdit('vyom', '  Vyom ab Rust seekh raha hai.  ', 'Added Rust');
  assert.equal(change.by, 'owner');
  assert.equal(change.at, T0.toISOString());
  assert.equal(change.summary, 'Added Rust');
  assert.equal(change.before, defaultSelf('vyom'));
  assert.equal(change.after, 'Vyom ab Rust seekh raha hai.');
  const view = self.view('vyom');
  assert.equal(view.text, 'Vyom ab Rust seekh raha hai.');
  assert.equal(view.isDefault, false);
  assert.deepEqual(view.changes.map(entry => entry.id), [change.id]);
  assert.equal(self.text('vyomara'), defaultSelf('vyomara'), 'the other twin is untouched');
});

test('revert puts back the earlier text, is logged itself, and cannot run twice', t => {
  const { self, advance } = open(t);
  const first = self.ownerEdit('vyomara', 'Vyomara ko ab gardening pasand hai.');
  advance(60_000);
  const revert = self.revert('vyomara', first.id);
  assert.equal(revert.by, 'revert');
  assert.match(revert.summary, /^Reverted: /u);
  assert.equal(self.text('vyomara'), defaultSelf('vyomara'));
  const view = self.view('vyomara');
  assert.deepEqual(view.changes.map(entry => entry.id), [revert.id, first.id], 'newest first');
  assert.equal(view.changes[1]?.revertedBy, revert.id);
  assert.throws(() => self.revert('vyomara', first.id), (error: unknown) => error instanceof SelfChangeError && error.code === 'already-reverted');
  assert.throws(() => self.revert('vyomara', 'missing'), (error: unknown) => error instanceof SelfChangeError && error.code === 'not-found');
  assert.throws(() => self.revert('vyom', revert.id), (error: unknown) => error instanceof SelfChangeError && error.code === 'not-found', 'a change belongs to one twin');
});

test('the self note refuses empty, too long, Devanagari, secrets and pressure', t => {
  const { self, store } = open(t);
  const refused = ['   ', 'a'.repeat(MAX_SELF_CHARS + 1), 'Vyom को चाय पसंद है', 'my api key: sk-abcdefghijklmnopqrstuvwx', 'Main akela tha, please stay.'];
  for (const text of refused) {
    assert.throws(() => self.ownerEdit('vyom', text), (error: unknown) => error instanceof SelfChangeError && error.code === 'invalid-text', text.slice(0, 30));
  }
  assert.equal(store.selfChanges('vyom').length, 0, 'nothing written');
  assert.equal(self.text('vyom'), defaultSelf('vyom'));
});

test('proposals from the nightly job are off by default', t => {
  const { self, store } = open(t);
  assert.deepEqual(self.propose('vyom', 'Vyom ko ab jazz pasand hai.', 'New taste'), { applied: false, reason: 'disabled' });
  assert.equal(store.selfChanges('vyom').length, 0);
  assert.equal(selfProposalsEnabled({}), false);
  assert.equal(selfProposalsEnabled({ VYOM_SELF_PROPOSALS: '1' }), true);
});

test('when switched on, at most one proposal a week is applied, each logged', t => {
  const { self, advance } = open(t, { proposals: true });
  const first = self.propose('vyom', 'Vyom ko ab jazz pasand hai.', 'New taste: jazz');
  assert.equal(first.applied, true);
  assert.equal(first.applied && first.change.by, 'reflection');
  advance(3 * DAY);
  assert.deepEqual(self.propose('vyom', 'Vyom ko ab blues bhi pasand hai.', 'Blues'), { applied: false, reason: 'too-soon' });
  // The owner is never limited by the weekly cap.
  assert.equal(self.ownerEdit('vyom', 'Vyom ko jazz aur chai pasand hai.').by, 'owner');
  advance(PROPOSAL_INTERVAL_MS);
  assert.deepEqual(self.propose('vyom', 'Vyom ko jazz aur chai pasand hai.', 'Same'), { applied: false, reason: 'unchanged' });
  assert.deepEqual(self.propose('vyom', 'Vyom को', 'Bad'), { applied: false, reason: 'invalid' });
  assert.equal(self.propose('vyom', 'Vyom ab blues bhi sunta hai.', 'Blues').applied, true);
  assert.equal(self.view('vyom').changes.length, 3);
});

test('the self sits right after the identity card and before the mood in the per-turn context (spec §3.3)', () => {
  const environment = { date: '2026-12-06' } as unknown as Parameters<typeof buildTurnContext>[0];
  const identity = renderIdentity(defaultIdentity('vyomara'));
  const self = renderSelf(defaultSelf('vyomara'));
  const mood = 'Your mood right now (colours your tone only; never use it to pressure, guilt or hold back the owner): khush.';
  const plan = 'Your own day (imagined routine, not about the owner): since 13:00, reading.';
  const context = buildTurnContext(environment, { persona: 'vyomara', identity, twinSelf: self, mood, plan });
  const order = [identity.split('\n')[0]!, 'How you have been growing lately', 'Your mood right now', 'Your own day', 'Today: 2026-12-06'].map(part => context.indexOf(part));
  assert.ok(order.every(index => index >= 0), 'all present');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'identity → self → mood → plan chunk → today');
  assert.ok(!buildTurnContext(environment, { persona: 'vyomara' }).includes('Your mood'));
});
