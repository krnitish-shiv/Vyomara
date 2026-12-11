/** The last scaffold modules: desk choice, subagent rules, trace review, twin turn parts, resume. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseDesk } from '../src/empire/desks/router.ts';
import { breadthFor, effortFor, subagentReason } from '../src/empire/desks/subagents.ts';
import { pickTracesForReview } from '../src/empire/governance/quality.ts';
import { completedSteps, idempotencyKey, resumePrompt } from '../src/empire/ledger/resume.ts';
import { twinTurnOptions } from '../src/empire/twins/runtime.ts';

test('desk choice: a known delegable desk runs; anything else is doubt for the twin', () => {
  assert.equal(chooseDesk('samay').kind, 'desk');
  const doubt = chooseDesk('astrology');
  assert.equal(doubt.kind, 'doubt');
  assert.match(doubt.kind === 'doubt' ? doubt.report.summary : '', /Answer it yourself/u);
});

test('subagents only for context protection, breadth or verification; the effort scale', () => {
  assert.equal(subagentReason({ irrelevantTokens: 400 }), undefined);
  assert.equal(subagentReason({ irrelevantTokens: 5_000 }), 'context');
  assert.equal(subagentReason({ searchPaths: 3 }), 'breadth');
  assert.equal(subagentReason({ verification: true }), 'verify');
  assert.equal(breadthFor(9), 4);
  assert.equal(effortFor({ desks: 0, subagents: 0 }), 'simple');
  assert.equal(effortFor({ desks: 1, subagents: 3 }), 'comparison');
  assert.equal(effortFor({ desks: 2, subagents: 0 }), 'justify');
});

test('the weekly trace review takes failures first, then the slowest, then a spread; at most 40', () => {
  const traces = Array.from({ length: 200 }, (_, index) => ({ id: `t${index}`, outcome: index % 50 === 0 ? 'failed:x' : 'completed', durationMs: index }));
  const picked = pickTracesForReview(traces);
  assert.equal(picked.length, 40);
  for (const failed of ['t0', 't50', 't100', 't150']) assert.ok(picked.includes(failed));
  assert.ok(picked.includes('t199'), 'the slowest is reviewed');
});

test('resume: finished steps are named once and never redone; side effects get a stable key', () => {
  const event = (stepId: string, kind: string, label: string) => ({ taskId: 'x', stepId, at: '', kind, payload: { label } });
  const done = completedSteps([event('1', 'tool.running', 'Editing cart.js'), event('1', 'tool.done', 'Editing cart.js'), event('1', 'tool.done', 'Editing cart.js'), event('2', 'tool.failed', 'Running tests')]);
  assert.deepEqual(done, ['Editing cart.js']);
  assert.match(resumePrompt('fix the cart test', done), /dobara mat chalana[\s\S]*Editing cart\.js/u);
  assert.equal(idempotencyKey('t', 'write_file', 'a'), idempotencyKey('t', 'write_file', 'a'));
  assert.notEqual(idempotencyKey('t', 'write_file', 'a'), idempotencyKey('t', 'write_file', 'b'));
});

test('a twin turn carries only the parts that are present', () => {
  assert.deepEqual(twinTurnOptions({ identity: 'card', mood: 'khush' }), { identity: 'card', mood: 'khush' });
  assert.deepEqual(twinTurnOptions({ identity: 'card', plan: 'since 13:00, reading' }), { identity: 'card', plan: 'since 13:00, reading' });
});
