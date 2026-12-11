/**
 * The farmaan line (ADR-0040, "kai kaam, queue"): first in first out, at most
 * five waiting, each a `submitted` ledger row that becomes `working` when it
 * runs; cancelling a waiting farmaan never touches the running one.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import {
  cancelSubmittedTask,
  FarmaanLine,
  FarmaanLineFullError,
  MAX_WAITING,
  runRequest,
  submitTask,
} from '../src/app/application.ts';
import { openLedger } from '../src/app/ledger.ts';
import { loadConfig } from '../src/config/config.ts';
import { createLogger } from '../src/diagnostics/logger.ts';
import { parseDesktopChatRequest, parseDesktopQueueRequest } from '../src/desktop/validation.ts';
import { LedgerStore } from '../src/empire/ledger/index.ts';

function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'vyomara-farmaan-line-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = loadConfig({ VYOM_PROVIDER: 'placeholder', VYOM_DATA_DIR: root });
  const line = new FarmaanLine<{ readonly voice?: boolean }>({
    submit: prompt => submitTask(config, { twin: 'vyom', text: prompt }),
    cancel: id => cancelSubmittedTask(config, id),
  });
  const state = (id: string): string | undefined => {
    const store = new LedgerStore(root);
    try {
      return store.getTask(id)?.state;
    } finally {
      store.close();
    }
  };
  return { root, config, line, state };
}

test('farmaans wait first in, first out, each as a submitted ledger row, and only the head may start', t => {
  const { line, state } = setup(t);
  const seen: number[] = [];
  line.onChange(entries => seen.push(entries.length));
  const first = line.add('pehla kaam', {});
  const second = line.add('doosra kaam', { voice: true });
  const third = line.add('teesra kaam', {});

  assert.deepEqual(line.list().map(entry => entry.prompt), ['pehla kaam', 'doosra kaam', 'teesra kaam']);
  assert.equal(state(first.id), 'submitted');
  assert.equal(state(second.id), 'submitted');
  assert.deepEqual(second.options, { voice: true });
  // FIFO: the second cannot jump the queue.
  assert.equal(line.takeHead(second.id), undefined);
  assert.equal(line.takeHead(first.id)?.prompt, 'pehla kaam');
  assert.equal(line.takeHead(second.id)?.prompt, 'doosra kaam');
  assert.deepEqual(line.list().map(entry => entry.id), [third.id]);
  assert.deepEqual(seen, [1, 2, 3, 2, 1]);
});

test('the line holds at most five: the sixth is refused with an actionable message and writes no ledger row', t => {
  const { root, line } = setup(t);
  assert.equal(MAX_WAITING, 5);
  for (let index = 0; index < MAX_WAITING; index += 1) line.add(`kaam ${index}`, {});
  assert.throws(() => line.add('chhatha kaam', {}), (error: unknown) => error instanceof FarmaanLineFullError && /line mein/u.test(error.message));
  assert.equal(line.size, MAX_WAITING);
  const store = new LedgerStore(root);
  t.after(() => store.close());
  assert.equal(store.recent(20).filter(task => task.state === 'submitted').length, MAX_WAITING);
  assert.equal(store.recent(20).some(task => task.request === 'chhatha kaam'), false);
});

test('cancelling a waiting farmaan cancels its row and never touches the running one', t => {
  const { config, line, state } = setup(t);
  const running = line.add('chal raha kaam', {});
  const waiting = line.add('line mein kaam', {});
  assert.ok(line.takeHead(running.id));
  // The running farmaan starts: its submitted row becomes working.
  const ledger = openLedger(config, { twin: 'vyomara', text: 'chal raha kaam', sessionId: '00000000-0000-4000-8000-000000000001', taskId: running.id });
  assert.equal(ledger?.taskId, running.id);
  assert.equal(state(running.id), 'working');

  assert.equal(line.cancel(running.id), false, 'the running farmaan is not in the line');
  cancelSubmittedTask(config, running.id);
  assert.equal(state(running.id), 'working', 'a running task is never canceled from the line');
  assert.equal(line.cancel(waiting.id), true);
  assert.equal(state(waiting.id), 'canceled');
  assert.equal(line.size, 0);
  assert.equal(line.cancel(waiting.id), false);
  ledger?.finish({ kind: 'completed' });
  assert.equal(state(running.id), 'completed');
});

test('clearing the line (window closed) cancels every waiting farmaan', t => {
  const { line, state } = setup(t);
  const ids = [line.add('a', {}).id, line.add('b', {}).id];
  line.clear();
  assert.equal(line.size, 0);
  assert.deepEqual(ids.map(state), ['canceled', 'canceled']);
});

test('a queued farmaan runs under its own ledger row: submitted → working → completed, same id', async t => {
  const { root, config, line, state } = setup(t);
  const entry = line.add('queued fixture', {});
  assert.equal(line.takeHead(entry.id)?.id, entry.id);
  const result = await runRequest(entry.prompt, new AbortController().signal, config, createLogger(() => {}), { taskId: entry.id });
  assert.match(result.response, /deterministic skeleton response/u);
  assert.equal(state(entry.id), 'completed');
  const store = new LedgerStore(root);
  t.after(() => store.close());
  assert.equal(store.getTask(entry.id)?.sessionId, result.sessionId);
  assert.equal(store.recent(10).length, 1, 'no second row was opened for it');
});

test('a canceled queued task id falls back to a fresh ledger row instead of reviving it', t => {
  const { config, line, state } = setup(t);
  const entry = line.add('hata diya', {});
  line.cancel(entry.id);
  const ledger = openLedger(config, { twin: 'vyom', text: 'hata diya', sessionId: '00000000-0000-4000-8000-000000000002', taskId: entry.id });
  assert.notEqual(ledger?.taskId, entry.id);
  assert.equal(state(entry.id), 'canceled');
  ledger?.finish({ kind: 'canceled' });
});

test('chat and queue requests are validated at the IPC boundary', () => {
  const requestId = '00000000-0000-4000-8000-000000000003';
  const taskId = '00000000-0000-4000-8000-000000000004';
  assert.equal(parseDesktopChatRequest({ prompt: 'x', requestId, queuedTaskId: taskId }, 100).queuedTaskId, taskId);
  assert.throws(() => parseDesktopChatRequest({ prompt: 'x', requestId, queuedTaskId: 'not-a-uuid' }, 100));
  assert.deepEqual(parseDesktopQueueRequest({ prompt: 'agla kaam', voice: true }, 100), { prompt: 'agla kaam', voice: true });
  assert.throws(() => parseDesktopQueueRequest({ prompt: 'x'.repeat(101) }, 100));
  assert.throws(() => parseDesktopQueueRequest({ prompt: 'x', images: ['abc'] }, 100));
  assert.throws(() => parseDesktopQueueRequest({ prompt: ' ' }, 100));
});
