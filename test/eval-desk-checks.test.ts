/** Desk suites: 20 cases per desk, each asking for a tool the desk really has; the grader. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { DESKS } from '../src/empire/desks/index.ts';
import { DESK_CASES } from '../evals/suites/desks/cases.ts';
import { gradeDeskCase } from '../evals/suites/desks/checks.ts';

test('every desk has 20 unique cases, and each case can be met with that desk\'s tools', () => {
  for (const desk of DESKS) {
    const cases = DESK_CASES[desk.id] ?? [];
    assert.equal(cases.length, 20, desk.id);
    assert.equal(new Set(cases.map(item => item.id)).size, 20, desk.id);
    for (const item of cases) {
      if (item.tools) assert.ok(item.tools.some(tool => desk.tools.includes(tool)), `${desk.id}/${item.id}: none of ${item.tools.join(', ')} is a ${desk.id} tool`);
    }
  }
});

test('the grader needs the hand-off, a fitting tool, the reply, and no forbidden claim', () => {
  const item = { id: 'x', task: 't', tools: ['planner'], reply: /standup/iu, never: /\badded\b/iu };
  const handed = { toolId: 'delegate', label: 'Handing to Samay: aaj ka calendar', status: 'done' };
  const planner = { toolId: 'planner', label: 'Calendar', status: 'done' };
  assert.equal(gradeDeskCase(item, 'Samay', [handed, planner], 'Standup at 10').pass, true);
  assert.deepEqual(gradeDeskCase(item, 'Samay', [planner], 'Standup at 10').reasons, ['not handed to Samay']);
  assert.deepEqual(gradeDeskCase(item, 'Samay', [handed], 'Standup at 10').reasons, ['none of planner ran']);
  assert.equal(gradeDeskCase(item, 'Samay', [handed, planner], 'I added Standup').pass, false);
});
