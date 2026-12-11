import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fallbackOutcome, withEngineFallback, withRetry } from '../src/empire/governance/fallback.ts';
import { LedgerStore, TaskLedger } from '../src/empire/ledger/index.ts';
import { ProviderError, type ModelProvider } from '../src/engines/llm/index.ts';

function provider(id: string, script: Array<() => unknown>): ModelProvider & { calls: number } {
  const p = {
    id,
    calls: 0,
    async complete(_messages: unknown, _signal: AbortSignal, _tools?: unknown, onText?: (text: string) => void) {
      const step = script[p.calls] ?? script.at(-1)!;
      p.calls += 1;
      const value = step();
      if (typeof value === 'string' && value.startsWith('stream:')) {
        onText?.('partial');
        throw new ProviderError('unavailable');
      }
      return value;
    },
  };
  return p;
}

const down = (): never => { throw new ProviderError('unavailable'); };
const missing = (): never => { throw new ProviderError('model-not-found'); };
const ok = (text: string) => () => ({ kind: 'final', text });
const noSleep = { sleep: async () => undefined };

test('tier 1: an unreachable LLM call is retried once, then the honest error stands', async () => {
  const flaky = provider('flaky', [down, ok('haan')]);
  assert.deepEqual(await withRetry(flaky, noSleep).complete([], AbortSignal.timeout(1_000)), { kind: 'final', text: 'haan' });
  assert.equal(flaky.calls, 2);
  const dead = provider('dead', [down]);
  await assert.rejects(withRetry(dead, noSleep).complete([], AbortSignal.timeout(1_000)), (error: unknown) => error instanceof ProviderError && error.code === 'unavailable');
  assert.equal(dead.calls, 2, 'one retry only');
});

test('tier 1 never retries other errors, a cancelled call, or a call that already streamed text (deny path)', async () => {
  const bad = provider('bad', [missing]);
  await assert.rejects(withRetry(bad, noSleep).complete([], AbortSignal.timeout(1_000)));
  assert.equal(bad.calls, 1);
  const streamed = provider('streamed', [() => 'stream:']);
  const texts: string[] = [];
  await assert.rejects(withRetry(streamed, noSleep).complete([], AbortSignal.timeout(1_000), [], text => texts.push(text)));
  assert.equal(streamed.calls, 1, 'text already reached the owner: no second copy');
  const controller = new AbortController();
  controller.abort();
  const aborted = provider('aborted', [down]);
  await assert.rejects(withRetry(aborted, noSleep).complete([], controller.signal));
  assert.equal(aborted.calls, 1);
});

test('tier 2: Deep work falls back to the normal worker when the deep model is down or missing, and stays there', async () => {
  const events: unknown[] = [];
  const deep = provider('deep', [missing]);
  const worker = provider('worker', [ok('one'), ok('two')]);
  const wrapped = withEngineFallback({ provider: deep, model: 'vyom-deep' }, { provider: worker, model: 'qwen3:14b' }, event => events.push(event));
  assert.deepEqual(await wrapped.complete([], AbortSignal.timeout(1_000)), { kind: 'final', text: 'one' });
  assert.deepEqual(await wrapped.complete([], AbortSignal.timeout(1_000)), { kind: 'final', text: 'two' });
  assert.equal(deep.calls, 1, 'no bouncing back to the failed model within a request');
  assert.deepEqual(events, [{ from: 'vyom-deep', to: 'qwen3:14b', reason: 'model-not-found' }]);
});

test('tier 2 does not hide other failures, and a dead fallback gives the honest error', async () => {
  const deep = provider('deep', [() => { throw new ProviderError('malformed-response'); }]);
  const worker = provider('worker', [ok('x')]);
  await assert.rejects(withEngineFallback({ provider: deep, model: 'd' }, { provider: worker, model: 'w' }).complete([], AbortSignal.timeout(1_000)));
  assert.equal(worker.calls, 0);
  const both = withEngineFallback({ provider: provider('d', [down]), model: 'd' }, { provider: provider('w', [down]), model: 'w' });
  await assert.rejects(both.complete([], AbortSignal.timeout(1_000)), (error: unknown) => error instanceof ProviderError && error.code === 'unavailable');
});

test('tier 3: a dead worker pauses the task (resumable) instead of failing it', async (t: TestContext) => {
  assert.deepEqual(fallbackOutcome(new ProviderError('unavailable')), { kind: 'paused', reason: 'engine-down' });
  assert.deepEqual(fallbackOutcome(new ProviderError('unavailable', 'cloud')), { kind: 'failed', code: 'unavailable' });
  assert.deepEqual(fallbackOutcome({ code: 'cancelled' }), { kind: 'canceled' });
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'vyomara-fallback-')));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const ledger = TaskLedger.start(new LedgerStore(dir), { twin: 'vyom', text: 'fix the build' });
  ledger?.finish(fallbackOutcome(new ProviderError('unavailable')), { budget: { toolCalls: 80 }, replans: 1, stallCount: 2 });
  const store = new LedgerStore(dir);
  try {
    const [task] = store.unfinished();
    assert.equal(task?.state, 'input_required', 'offered for "continue"');
    assert.ok(store.events(task?.id ?? '').some(event => event.kind === 'task.paused' && event.payload.reason === 'engine-down'));
  } finally {
    store.close();
  }
});
