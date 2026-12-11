import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CircuitBreaker, withBreaker } from '../src/engines/breaker.ts';
import { ProviderError, type ModelProvider } from '../src/engines/llm/index.ts';

function flaky(results: (Error | string)[]): ModelProvider & { calls: number } {
  const provider = {
    id: 'scripted',
    calls: 0,
    async complete() {
      provider.calls += 1;
      const next = results.shift() ?? 'ok';
      if (next instanceof Error) throw next;
      return { kind: 'final' as const, text: next };
    },
  };
  return provider;
}

test('the breaker opens after repeated outages, fails fast, then lets one trial through', async () => {
  let now = 0;
  const breaker = new CircuitBreaker({ failureThreshold: 2, coolDownMs: 1000, now: () => now });
  const inner = flaky([new ProviderError('unavailable'), new ProviderError('unavailable'), 'back']);
  const provider = withBreaker(inner, breaker);
  const signal = new AbortController().signal;

  await assert.rejects(provider.complete([], signal), { code: 'unavailable' });
  await assert.rejects(provider.complete([], signal), { code: 'unavailable' });
  assert.equal(breaker.state, 'open');
  await assert.rejects(provider.complete([], signal), { code: 'unavailable' });
  assert.equal(inner.calls, 2, 'an open breaker does not call the engine');

  now = 1000;
  assert.equal(breaker.state, 'half-open');
  assert.deepEqual(await provider.complete([], signal), { kind: 'final', text: 'back' });
  assert.equal(breaker.state, 'closed');
});

test('only outages count: a cancelled or malformed call does not open the breaker', async () => {
  const breaker = new CircuitBreaker({ failureThreshold: 1 });
  const provider = withBreaker(flaky([new ProviderError('cancelled'), new ProviderError('malformed-response')]), breaker);
  const signal = new AbortController().signal;
  await assert.rejects(provider.complete([], signal));
  await assert.rejects(provider.complete([], signal));
  assert.equal(breaker.state, 'closed');
});

test('a failed half-open trial opens the breaker again', () => {
  let now = 0;
  const breaker = new CircuitBreaker({ failureThreshold: 3, coolDownMs: 10, now: () => now });
  breaker.failure(); breaker.failure(); breaker.failure();
  now = 10;
  assert.equal(breaker.state, 'half-open');
  breaker.failure();
  assert.equal(breaker.state, 'open');
});
