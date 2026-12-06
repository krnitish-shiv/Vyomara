/**
 * The routing eval (evals/suites/routing): its labelled set is well formed,
 * the rule parts (door addressee, talker routing) pass on every case, and the
 * run grader reads twin, path and desk from a trace.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { ROUTING_CASES } from '../evals/suites/routing/cases.ts';
import { gradeRules, gradeRun, observedFromTrace, passRate, rulePath } from '../evals/suites/routing/checks.ts';
import { DESK_ROSTER } from '../src/empire/desks/index.ts';

test('the labelled set has at least 40 cases in English and Hinglish, unique ids, real desks', () => {
  assert.ok(ROUTING_CASES.length >= 40, `${ROUTING_CASES.length} cases`);
  assert.equal(new Set(ROUTING_CASES.map(item => item.id)).size, ROUTING_CASES.length);
  assert.ok(ROUTING_CASES.filter(item => item.lang === 'hinglish').length >= 15);
  assert.ok(ROUTING_CASES.filter(item => item.lang === 'en').length >= 10);
  const desks = new Set(DESK_ROSTER.map(entry => entry.id));
  for (const item of ROUTING_CASES) {
    if (item.desk !== undefined && item.desk !== 'none') assert.ok(desks.has(item.desk), `${item.id}: unknown desk ${item.desk}`);
    if (item.path === 'talker') assert.equal(item.desk, 'none', `${item.id}: small talk never goes to a desk`);
  }
  for (const desk of desks) assert.ok(ROUTING_CASES.some(item => item.desk === desk), `no case for desk ${desk}`);
});

test('door addressee and talker routing (rules) pass on every labelled case', () => {
  const failed = ROUTING_CASES.map(gradeRules).filter(verdict => !verdict.pass);
  assert.deepEqual(failed, []);
});

test('zero tasks reach the talker by rule', () => {
  for (const item of ROUTING_CASES.filter(entry => entry.path === 'worker')) {
    assert.equal(rulePath(item.prompt), 'worker', item.id);
  }
});

test('the run grader checks twin, path and desk from a trace', () => {
  const goa = ROUTING_CASES.find(item => item.id === 'goa-trip')!;
  const trace = (twin: string, route: string, desks: readonly string[]) => observedFromTrace({
    trace: { twin, route },
    spans: [{ kind: 'door', attrs: { twin } }, ...desks.map(desk => ({ kind: 'desk', attrs: { desk } }))],
  });
  assert.equal(gradeRun(goa, trace('vyom', 'worker', ['yatra'])).pass, true);
  assert.deepEqual(gradeRun(goa, trace('vyom', 'worker', [])).failures, ['desk none, expected yatra']);
  const hi = ROUTING_CASES.find(item => item.id === 'hi')!;
  assert.deepEqual(gradeRun(hi, trace('vyomara', 'worker', ['khoj'])).failures, [
    'answered by vyomara, expected vyom',
    'path worker, expected talker',
    'delegated to khoj, expected no desk',
  ]);
  const ungraded = ROUTING_CASES.find(item => item.desk === undefined)!;
  assert.equal(gradeRun(ungraded, trace(ungraded.twin, ungraded.path, ['khoj'])).pass, true, 'an unlabelled desk is not graded');
  assert.equal(passRate([{ id: 'a', pass: true, failures: [] }, { id: 'b', pass: false, failures: ['x'] }]), 0.5);
});
