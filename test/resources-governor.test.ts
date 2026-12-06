import assert from 'node:assert/strict';
import test from 'node:test';
import { ResourceGovernor, reconcileLoaded, stopMessage } from '../src/empire/governance/resources.ts';
import { escalationFor, escalationLine } from '../src/empire/governance/escalation.ts';
import { BudgetMeter, deskBudget, interactiveBudget } from '../src/empire/ledger/budget.ts';
import { ProgressTracker, REPLAN_NUDGE } from '../src/empire/ledger/progress.ts';
import { loadConfig } from '../src/config/config.ts';

const step = (toolId: string, args: Record<string, unknown>, result: string, ok = true) => ({ toolId, arguments: args, ok, result });

test('progress check (spec §7.2): new results are progress, same call + same result is a loop', () => {
  const progress = new ProgressTracker(2);
  const first = progress.observe(step('read_file', { path: 'a' }, '{"text":"x"}'));
  assert.equal(first.madeProgress, true);
  assert.equal(first.isLooping, false);
  assert.equal(first.isDone, false);
  // Key order does not make a different call.
  const again = progress.observe(step('read_file', { path: 'a' }, '{"text":"x"}'));
  assert.equal(again.isLooping, true);
  assert.equal(again.repeats, 1);
  assert.equal(again.madeProgress, false);
  // The file changed: the same call with a new result is progress again.
  const changed = progress.observe(step('read_file', { path: 'a' }, '{"text":"y"}'));
  assert.equal(changed.madeProgress, true);
  assert.equal(changed.repeats, 0);
});

test('arguments compare by value, not key order', () => {
  const progress = new ProgressTracker(2);
  progress.observe(step('search_text', { pattern: 'x', path: '/p' }, 'r'));
  assert.equal(progress.observe(step('search_text', { path: '/p', pattern: 'x' }, 'r')).isLooping, true);
});

test('stall_count rises without progress, falls with it, and over the limit asks for a replan', () => {
  const progress = new ProgressTracker(2);
  assert.equal(progress.observe(step('edit_file', { n: 1 }, 'err', false)).stallCount, 1);
  assert.equal(progress.observe(step('edit_file', { n: 2 }, 'err', false)).stallCount, 2);
  assert.equal(progress.observe(step('read_file', { n: 3 }, 'ok')).stallCount, 1);
  assert.equal(progress.observe(step('edit_file', { n: 4 }, 'err', false)).stallCount, 2);
  const stuck = progress.observe(step('edit_file', { n: 5 }, 'err', false));
  assert.equal(stuck.replan, true);
  assert.equal(stuck.nextStep, 'replan');
  assert.equal(stuck.instruction, REPLAN_NUDGE);
  assert.equal(stuck.stallCount, 0, 'a replan starts the count again');
});

test('budgets: interactive is 10 minutes, desks get 15 tool calls (or the card or config limit)', () => {
  assert.equal(interactiveBudget(80).wallSeconds, 600);
  assert.equal(deskBudget(80).toolCalls, 15);
  assert.equal(deskBudget(10).toolCalls, 10);
  assert.equal(deskBudget(80, 600, 25).toolCalls, 25);
  const meter = new BudgetMeter(interactiveBudget(2, 60), 0);
  assert.equal(meter.exceeded(59_000), undefined);
  assert.equal(meter.exceeded(60_000), 'wall_time');
  meter.toolCall();
  meter.toolCall();
  assert.equal(meter.exceeded(1_000), 'tool_calls');
  assert.deepEqual(meter.spent(2_400), { toolCalls: 2, wallSeconds: 2, replans: 0, stallCount: 0 });
});

test('governor stops on the second pointless repeat and records it (deny path)', () => {
  const notes: Array<[string, Readonly<Record<string, unknown>>]> = [];
  const governor = new ResourceGovernor({ budget: interactiveBudget(80), note: (kind, payload) => notes.push([kind, payload]), now: () => 0 });
  assert.equal(governor.afterTool(step('read_file', { path: 'a' }, 'same')).kind, 'continue');
  assert.equal(governor.afterTool(step('read_file', { path: 'a' }, 'same')).kind, 'continue');
  const verdict = governor.afterTool(step('read_file', { path: 'a' }, 'same'));
  assert.equal(verdict.kind, 'stop');
  assert.ok(verdict.kind === 'stop' && verdict.message.includes('loop'));
  assert.equal(governor.stopped, 'repeats');
  assert.deepEqual(notes.find(([kind]) => kind === 'loop.stopped')?.[1], { toolId: 'read_file', repeats: 2 });
  // Once stopped, the next model call is refused too.
  assert.equal(governor.beforeModelCall().kind, 'stop');
});

test('governor nudges on a stall (replan) and stops after more than two replans (tier 3)', () => {
  const notes: string[] = [];
  const governor = new ResourceGovernor({ budget: interactiveBudget(80), note: kind => notes.push(kind), now: () => 0 });
  const verdicts = [];
  for (let n = 0; n < 12; n += 1) verdicts.push(governor.afterTool(step('edit_file', { n }, `error ${n}`, false)));
  const nudges = verdicts.filter(verdict => verdict.kind === 'nudge');
  assert.equal(nudges.length, 2);
  assert.ok(nudges.every(verdict => verdict.kind === 'nudge' && verdict.message === REPLAN_NUDGE));
  const stop = verdicts.find(verdict => verdict.kind === 'stop');
  assert.ok(stop && stop.kind === 'stop' && stop.message.includes('adhoora'));
  assert.equal(governor.stopped, 'replans');
  assert.equal(governor.stalledAfterReplan, true);
  assert.deepEqual(notes.filter(kind => kind === 'progress.replan').length, 3);
  assert.ok(notes.includes('budget.exceeded'));
});

test('governor stops before a model call once the wall-clock budget is used up', () => {
  let now = 0;
  const notes: Array<Readonly<Record<string, unknown>>> = [];
  const governor = new ResourceGovernor({ budget: interactiveBudget(80, 60), note: (_kind, payload) => notes.push(payload), now: () => now });
  assert.equal(governor.beforeModelCall().kind, 'continue');
  now = 61_000;
  const verdict = governor.beforeModelCall();
  assert.equal(verdict.kind, 'stop');
  assert.ok(verdict.kind === 'stop' && verdict.message.includes('1 min'));
  assert.deepEqual(notes[0], { limit: 'wall_time', used: 61, max: 60 });
});

test('the tool-call budget is recorded once; the agent enforces it with its own message', () => {
  const notes: Array<Readonly<Record<string, unknown>>> = [];
  const governor = new ResourceGovernor({ budget: interactiveBudget(2), note: (_kind, payload) => notes.push(payload), now: () => 0 });
  governor.afterTool(step('a', {}, '1'));
  assert.equal(governor.afterTool(step('b', {}, '2')).kind, 'continue');
  governor.afterTool(step('c', {}, '3'));
  assert.deepEqual(notes, [{ limit: 'tool_calls', used: 2, max: 2 }]);
  assert.equal(governor.stopped, undefined);
});

test('a ledger note that throws never breaks the governor', () => {
  const governor = new ResourceGovernor({ budget: interactiveBudget(80), note: () => { throw new Error('disk full'); }, now: () => 0 });
  governor.afterTool(step('x', {}, 'r'));
  governor.afterTool(step('x', {}, 'r'));
  assert.equal(governor.afterTool(step('x', {}, 'r')).kind, 'stop');
});

test('stop messages are honest Roman Hinglish and offer to continue', () => {
  for (const reason of ['wall_time', 'repeats', 'replans'] as const) {
    const text = stopMessage(reason, interactiveBudget(80));
    assert.match(text, /continue/u);
    assert.doesNotMatch(text, /[ऀ-ॿ]/u, 'never Devanagari on screen');
  }
});

test('rule-based escalation (spec §9.4): triggers suggest Deep work, in Deep work ask the owner', () => {
  assert.deepEqual(escalationFor({}, 'normal'), { action: 'none' });
  assert.deepEqual(escalationFor({ verifierFailures: 1 }, 'normal'), { action: 'none' });
  assert.deepEqual(escalationFor({ verifierFailures: 2 }, 'normal'), { action: 'suggest-deep', trigger: 'verifier-failed-twice' });
  assert.deepEqual(escalationFor({ stalledAfterReplan: true }, 'deep'), { action: 'ask-owner', trigger: 'stalled-after-replan' });
  assert.deepEqual(escalationFor({ taskType: 'large_refactor' }, 'normal'), { action: 'suggest-deep', trigger: 'task-type' });
  assert.equal(escalationLine({ action: 'none' }), undefined);
  assert.match(escalationLine({ action: 'suggest-deep', trigger: 'task-type' }) ?? '', /Deep work/u);
});

test('reconcileLoaded lists models that do not belong to the mode', () => {
  const config = loadConfig({ VYOM_DATA_DIR: '/tmp/vyom-test' });
  const loaded = [
    { name: 'qwen3:14b', vramBytes: 1 },
    { name: `${config.talkerModel}`, vramBytes: 1 },
    { name: 'vyom-deep:latest', vramBytes: 1 },
  ];
  assert.deepEqual(reconcileLoaded(config, 'normal', loaded), { extra: ['vyom-deep:latest'], workerLoaded: true });
  assert.deepEqual(reconcileLoaded(config, 'deep', loaded), { extra: ['qwen3:14b', `${config.talkerModel}`], workerLoaded: true });
});
