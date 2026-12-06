/** Bahi-khata (code-organisation §5.3): desks, help requests and checks from tool activity; budget used. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { DesktopToolActivity } from '../src/desktop/contracts.ts';
import { budgetUsed, summarize } from '../src/renderer/src/features/ledger/bahi-khata.ts';

const activity = (id: string, toolId: string, label: string, status: DesktopToolActivity['status'] = 'done'): DesktopToolActivity =>
  ({ requestId: 'r1', id, toolId, label, status });

test('desks, help requests and checks are picked out of the tool activity', () => {
  const summary = summarize([
    activity('1', 'read_file', 'Reading cart.ts'),
    activity('2', 'delegate', 'Handing to Vishwa: fix the cart test', 'running'),
    activity('3', 'desk_help', 'Vishwa ne Khoj se madad maangi', 'running'),
    activity('4', 'desk_verify', 'Verifier: checking the change'),
    activity('5', 'run_command', 'Running pnpm test', 'failed'),
  ]);
  assert.deepEqual(summary.desks.map(line => line.text), ['Handing to Vishwa: fix the cart test']);
  assert.deepEqual(summary.help.map(line => line.text), ['Vishwa ne Khoj se madad maangi']);
  assert.deepEqual(summary.checks.map(line => line.text), ['Verifier: checking the change']);
  assert.equal(summary.toolCalls, 3, 'help requests and checks are not the twin’s tool calls');
});

test('budget used is the larger of the tool-call and time shares', () => {
  assert.deepEqual(budgetUsed(8, 90, { toolCalls: 80, wallSeconds: 600 }), { percent: 15, text: '8 of 80 tool calls · 1 of 10 min' });
  assert.equal(budgetUsed(70, 30, { toolCalls: 80, wallSeconds: 600 }).percent, 88);
  assert.equal(budgetUsed(500, 9_999, { toolCalls: 80, wallSeconds: 600 }).percent, 100);
});
