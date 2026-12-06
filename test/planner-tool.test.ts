/** planner (desk 4 Samay): Calendar and Reminders, reads free, additions approved; the connector never splices model text into scripts. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { MacPlanner } from '../src/connectors/mac/planner.ts';
import type { PlannerAction } from '../src/core/planner.ts';
import type { ActionProposal } from '../src/tools/actions/index.ts';
import { ToolFailure, ToolRegistry } from '../src/tools/contracts.ts';
import { actionFor, describePlannerAction, registerPlannerTool } from '../src/tools/planner/index.ts';

const signal = new AbortController().signal;

function setup(approve: boolean) {
  const asked: ActionProposal[] = [];
  const performed: PlannerAction[] = [];
  const registry = new ToolRegistry();
  registerPlannerTool(
    registry,
    {
      async perform(action) {
        performed.push(action);
        return action.kind === 'events'
          ? { detail: '1 event.', events: [{ title: 'Standup', start: '2026-12-07T10:00', end: '2026-12-07T10:15', calendar: 'Work', allDay: false }] }
          : { detail: 'ok' };
      },
    },
    { async request(action) { asked.push(action); return approve; } },
  );
  return { tool: registry.get('planner')!, asked, performed };
}

test('reading the calendar asks nothing; adding an event is shown and approved first', async () => {
  const { tool, asked, performed } = setup(true);
  const read = await tool.run({ action: 'events', from: '2026-12-07', days: 2 }, signal) as Record<string, unknown>;
  assert.equal(read.status, 'done');
  assert.equal((read.events as unknown[]).length, 1);
  assert.equal(asked.length, 0);
  const added = await tool.run({ action: 'add_event', title: 'Dentist', start: '2026-12-08T17:30', minutes: 45, location: 'Koramangala' }, signal) as Record<string, unknown>;
  assert.equal(added.status, 'done');
  assert.deepEqual(asked, [{ kind: 'system', action: 'add_event', detail: 'Add to Calendar: "Dentist", 2026-12-08 17:30 to 2026-12-08 18:15 at "Koramangala"' }]);
  assert.deepEqual(performed.at(-1), { kind: 'add_event', title: 'Dentist', start: '2026-12-08T17:30', end: '2026-12-08T18:15', location: 'Koramangala' });
});

test('a rejected reminder is not added and says so', async () => {
  const { tool, performed } = setup(false);
  const result = await tool.run({ action: 'add_reminder', title: 'Dawai lena', due: '2026-12-07T21:00' }, signal) as Record<string, unknown>;
  assert.equal(result.status, 'rejected');
  assert.equal(performed.length, 0);
});

test('input is checked: local times only, end after start, known actions', () => {
  const { tool } = setup(true);
  const error = (value: unknown) => tool.inputError?.(value);
  assert.match(error({ action: 'add_event', title: 'x', start: '2026-12-08T17:30Z' }) ?? '', /local time/u);
  assert.match(error({ action: 'add_event', title: 'x', start: '2026-12-08T17:30', end: '2026-12-08T17:00' }) ?? '', /after start/u);
  assert.match(error({ action: 'events', days: 90 }) ?? '', /days must be/u);
  assert.match(error({ action: 'delete_everything' }) ?? '', /action must be/u);
  assert.equal(error({ action: 'reminders', list: 'Ghar' }), undefined);
  assert.deepEqual(actionFor({ action: 'events' }, new Date(2026, 11, 7, 9, 0)), { kind: 'events', from: '2026-12-07', days: 1 });
  assert.equal(describePlannerAction({ kind: 'add_reminder', title: 'Call Maa', due: '2026-12-07T19:00', list: 'Family' }), 'Add a reminder to Family: "Call Maa", due 2026-12-07 19:00');
});

test('the Mac connector passes the request as one JSON argument, never inside the script', async () => {
  const calls: { script: string; args: readonly string[] }[] = [];
  const planner = new MacPlanner(async (script, args) => {
    calls.push({ script, args });
    return script.includes("Application('Reminders')") && script.includes('reminders.push') ? '{"list":"Reminders"}' : '[]';
  });
  const title = '"); doShellScript("rm -rf ~"); ("';
  const result = await planner.perform({ kind: 'add_reminder', title }, signal);
  assert.match(result.detail, /Added the reminder/u);
  assert.ok(!calls[0]!.script.includes(title), 'model text never enters the script');
  assert.deepEqual(JSON.parse(calls[0]!.args[0]!), { kind: 'add_reminder', title });
  const events = await planner.perform({ kind: 'events', from: '2026-12-07', days: 1 }, signal);
  assert.deepEqual(events.events, []);
  const broken = new MacPlanner(async () => 'not json');
  await assert.rejects(broken.perform({ kind: 'reminders', includeDone: false }, signal), (error: unknown) => error instanceof Error && !(error instanceof ToolFailure));
});
