import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LedgerStore, outcomeFor, TaskLedger } from '../src/empire/ledger/index.ts';

function withDir(run: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'vyom-ledger-'));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a finished task records its steps, spend and final state', () => {
  withDir((dir) => {
    let clock = Date.parse('2026-11-29T10:00:00Z');
    const ledger = TaskLedger.start(new LedgerStore(dir), { twin: 'vyomara', text: 'weather in Goa', sessionId: 's1' }, () => new Date(clock));
    assert.ok(ledger);
    ledger.tool({ id: 'c1', toolId: 'weather', label: 'Getting the weather for Goa', status: 'running' });
    ledger.tool({ id: 'c1', toolId: 'weather', label: 'Getting the weather for Goa', status: 'done' });
    clock += 12_000;
    ledger.finish({ kind: 'completed' });

    const store = new LedgerStore(dir);
    const task = store.getTask(ledger.taskId);
    assert.equal(task?.state, 'completed');
    assert.equal(task?.twin, 'vyomara');
    assert.deepEqual(task?.spent, { toolCalls: 1, wallSeconds: 12 });
    assert.deepEqual(store.events(ledger.taskId).map((e) => e.kind), ['tool.running', 'tool.done']);
    assert.deepEqual(store.unfinished(), []);
    store.close();
  });
});

test('a task that never finished (crash) is listed for continue', () => {
  withDir((dir) => {
    const ledger = TaskLedger.start(new LedgerStore(dir), { twin: 'vyom', text: 'fix the cart bug' });
    assert.ok(ledger);
    ledger.tool({ id: 'c1', toolId: 'read_file', label: 'Reading cart.js', status: 'running' });
    // no finish: the process died here
    const store = new LedgerStore(dir);
    assert.deepEqual(store.unfinished().map((t) => [t.id, t.state, t.request]), [[ledger.taskId, 'working', 'fix the cart bug']]);
    store.close();
  });
});

test('errors map to honest outcomes, and finishing twice is a no-op', () => {
  assert.deepEqual(outcomeFor({ code: 'cancelled' }), { kind: 'canceled' });
  assert.deepEqual(outcomeFor({ code: 'provider-unreachable' }), { kind: 'failed', code: 'provider-unreachable' });
  assert.deepEqual(outcomeFor(new Error('x')), { kind: 'failed', code: 'internal-error' });
  withDir((dir) => {
    const ledger = TaskLedger.start(new LedgerStore(dir), { twin: 'vyom', text: 'x' });
    ledger?.finish({ kind: 'failed', code: 'timeout' });
    ledger?.finish({ kind: 'completed' });
    const store = new LedgerStore(dir);
    assert.equal(store.getTask(ledger?.taskId ?? '')?.state, 'failed');
    store.close();
  });
});
