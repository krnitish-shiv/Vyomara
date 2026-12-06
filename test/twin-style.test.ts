/** Spec §3.3 point 4: the identity reminder every 20 user turns, byte-stable per twin, near the end of the context. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTurnContext } from '../src/agent/prompt/system-prompt.ts';
import { defaultIdentity, identityReminderFor, needsIdentityReminder, renderIdentityReminder } from '../src/empire/twins/index.ts';

test('the reminder comes on turns 20, 40, 60 and never before', () => {
  const due = Array.from({ length: 65 }, (_, index) => index + 1).filter(needsIdentityReminder);
  assert.deepEqual(due, [20, 40, 60]);
  assert.equal(needsIdentityReminder(0), false);
  assert.equal(needsIdentityReminder(Number.NaN), false);
  assert.equal(identityReminderFor(defaultIdentity('vyom'), 19), undefined);
});

test('the reminder is two lines from the card, byte-stable and different per twin', () => {
  const vyom = renderIdentityReminder(defaultIdentity('vyom'));
  const vyomara = renderIdentityReminder(defaultIdentity('vyomara'));
  assert.equal(vyom.split('\n').length, 2);
  assert.equal(vyomara.split('\n').length, 2);
  assert.equal(identityReminderFor(defaultIdentity('vyomara'), 20), vyomara);
  assert.equal(identityReminderFor(defaultIdentity('vyomara'), 40), vyomara);
  assert.notEqual(vyom, vyomara);
  assert.match(vyomara, /^Reminder: you are Vyomara \(female/u);
  assert.match(vyomara, /main kar rahi hoon/u);
  assert.match(vyomara, /acha suno/u);
  assert.match(vyom, /main kar raha hoon/u);
  assert.ok(!/[ऀ-ॿ]/u.test(vyom + vyomara), 'no Devanagari on screen');
});

test('the reminder sits at the very end of the per-turn context, after project instructions', () => {
  const reminder = renderIdentityReminder(defaultIdentity('vyomara'));
  const environment = {
    date: '2026-12-06',
    activeProject: '/tmp/shop',
    projectInstructions: [{ file: 'AGENTS.md', text: 'Run pnpm test.' }],
  } as unknown as Parameters<typeof buildTurnContext>[0];
  const context = buildTurnContext(environment, { persona: 'vyomara', includeInstructions: true, identityReminder: reminder });
  assert.ok(context.endsWith(`\n\n${reminder}`));
  assert.ok(context.indexOf('Run pnpm test.') < context.indexOf(reminder));
  assert.ok(!buildTurnContext(environment, { persona: 'vyomara' }).includes('Reminder: you are'));
});
