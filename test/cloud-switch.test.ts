/**
 * The cloud helper's owner switch and error names (ADR-0035), with no network:
 * cloud failures never blame Ollama while Ollama's messages stay as they were;
 * the switch is saved in cloud.json, off by default; desktop requests get the
 * helper only when it is on and a key exists; the roster (and so the delegate
 * tool text) is static between flips; today's allowance is cached and quiet.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createTools } from '../src/app/create-tools.ts';
import { coarenaHelper, loadConfig, withCloudHelper, type CloudHelperConfig } from '../src/config/config.ts';
import { createLogger } from '../src/diagnostics/logger.ts';
import { CircuitBreaker, withBreaker } from '../src/engines/breaker.ts';
import { OpenAICompatibleProvider, ProviderError, type ProviderErrorCode } from '../src/engines/llm/index.ts';
import { CloudHelperService, LIMITS_CACHE_MS } from '../src/main/services/cloud-helper.ts';
import { MemoryStore } from '../src/storage/memory-store.ts';

const KEY = 'sk-test-SWITCHKEY-NEVERPRINT-123456';

function folder(t: test.TestContext): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'vyomara-cloud-switch-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function listen(server: Server): Promise<string> {
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    resolve(`http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/v1`);
  }));
}

const helper: CloudHelperConfig = { service: 'coarena', baseUrl: 'https://coarena.ai/api/v1', models: ['ergo-1-0'], apiKey: () => KEY };

test('Ollama error messages are unchanged; cloud errors name the cloud model, never Ollama', () => {
  assert.equal(new ProviderError('unavailable').message, 'Ollama is unavailable. Start the local Ollama service and try again.');
  assert.equal(new ProviderError('model-not-found').message, 'The configured Ollama model is not installed. Pull the model locally and try again.');
  assert.equal(new ProviderError('cancelled').message, 'Ollama request was cancelled.');
  assert.equal(new ProviderError('unavailable').engine, 'ollama');
  assert.equal(new ProviderError('unavailable', 'cloud').message, 'The cloud model is unavailable right now.');
  const codes: ProviderErrorCode[] = ['unavailable', 'model-not-found', 'http-error', 'malformed-response', 'response-too-large', 'request-too-large', 'quota', 'cancelled'];
  for (const code of codes) {
    const error = new ProviderError(code, 'cloud');
    assert.equal(error.code, code);
    assert.equal(error.engine, 'cloud');
    assert.doesNotMatch(error.message, /Ollama/u, code);
    assert.match(error.message, /cloud model/u, code);
  }
});

test('the cloud engine and its breaker throw cloud-labelled errors', async t => {
  const offline = new OpenAICompatibleProvider({ baseUrl: 'http://127.0.0.1:1/v1', model: 'm', apiKey: () => KEY, timeoutMs: 2_000 });
  const down = await offline.complete([{ role: 'user', content: 'hi' }], AbortSignal.timeout(5_000)).then(() => undefined, (error: unknown) => error);
  assert.ok(down instanceof ProviderError);
  assert.equal(down.message, 'The cloud model is unavailable right now.');

  const server = createServer((_request, response) => {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'x'.repeat(500) } }] }));
  });
  const url = await listen(server);
  t.after(() => server.close());
  const small = new OpenAICompatibleProvider({ baseUrl: url, model: 'm', apiKey: () => KEY, maxResponseBytes: 50 });
  await assert.rejects(small.complete([{ role: 'user', content: 'hi' }], AbortSignal.timeout(5_000)), (error: unknown) =>
    error instanceof ProviderError && error.code === 'response-too-large' && error.engine === 'cloud');

  const breaker = new CircuitBreaker({ failureThreshold: 1, coolDownMs: 60_000 });
  const guarded = withBreaker(offline, breaker, 'cloud');
  await assert.rejects(guarded.complete([{ role: 'user', content: 'hi' }], AbortSignal.timeout(5_000)));
  await assert.rejects(guarded.complete([{ role: 'user', content: 'hi' }], AbortSignal.timeout(5_000)), { message: 'The cloud model is unavailable right now.' });
  const ollamaBreaker = new CircuitBreaker({ failureThreshold: 1, coolDownMs: 60_000 });
  ollamaBreaker.failure();
  const ollama = withBreaker(offline, ollamaBreaker);
  await assert.rejects(ollama.complete([{ role: 'user', content: 'hi' }], AbortSignal.timeout(5_000)), { message: /^Ollama is unavailable/u });
});

test('the switch is off by default, saved privately in cloud.json, and read back', async t => {
  const dir = folder(t);
  const path = join(dir, 'cloud.json');
  const service = new CloudHelperService(path, { fetchLimits: () => Promise.reject(new Error('no network in tests')) });
  await service.load(helper);
  assert.equal(service.enabled, false);
  assert.equal(service.activeHelper(), undefined, 'off: no helper, so no cloud call');
  assert.deepEqual(await service.view(), { enabled: false, keyPresent: true });

  await service.setEnabled(true);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(existsSync(`${path}.tmp`), false);
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { enabled: true });
  assert.ok(!readFileSync(path, 'utf8').includes(KEY), 'the key is never saved');

  const again = new CloudHelperService(path, { fetchLimits: () => Promise.reject(new Error('offline')) });
  await again.load(helper);
  assert.equal(again.enabled, true);
  assert.equal(again.activeHelper(), helper);

  const noKey = new CloudHelperService(path);
  await noKey.load(undefined);
  assert.equal(noKey.enabled, true);
  assert.equal(noKey.activeHelper(), undefined, 'on without a key is still off');
  assert.deepEqual(await noKey.view(), { enabled: true, keyPresent: false });

  writeFileSync(path, 'not json');
  const broken = new CloudHelperService(path);
  await broken.load(helper);
  assert.equal(broken.enabled, false, 'an unreadable file means off');
});

test('today\'s allowance: fetched only when on, cached for five minutes, quiet on failure', async t => {
  const dir = folder(t);
  let now = 1_000_000;
  let calls = 0;
  let fail = false;
  const service = new CloudHelperService(join(dir, 'cloud.json'), {
    now: () => now,
    fetchLimits: async (given, signal) => {
      calls += 1;
      assert.equal(given, helper);
      assert.ok(signal instanceof AbortSignal);
      if (fail) throw new ProviderError('unavailable', 'cloud');
      return { leftUsdToday: 0.73, usdPerDay: 1 };
    },
  });
  await service.load(helper);
  await service.view();
  assert.equal(calls, 0, 'off: the service is never asked');
  await service.setEnabled(true);
  assert.deepEqual(await service.view(), { enabled: true, keyPresent: true, leftUsdToday: 0.73 });
  now += LIMITS_CACHE_MS - 1;
  await service.view();
  assert.equal(calls, 1, 'cached');
  now += 2;
  fail = true;
  assert.deepEqual(await service.view(), { enabled: true, keyPresent: true }, 'a failure shows no line and throws nothing');
  assert.equal(calls, 2);
});

test('coarenaHelper needs only the key; withCloudHelper lets the switch decide per request', () => {
  const base = { VYOM_PROVIDER: 'placeholder', VYOM_DATA_DIR: '/tmp/vyomara-unused' };
  assert.equal(coarenaHelper(base), undefined);
  const fromKey = coarenaHelper({ ...base, COARENA_API_KEY: KEY });
  assert.equal(fromKey?.apiKey(), KEY);
  assert.deepEqual(fromKey?.models, ['ergo-1-0', 'deepseek-v4-1-flash-1017', 'gemini-3-8-flash']);
  assert.ok(!JSON.stringify(fromKey).includes(KEY));
  assert.throws(() => coarenaHelper({ ...base, COARENA_API_KEY: 'bad key with spaces' }), /unexpected format/u);
  // The CLI keeps the environment switch.
  assert.equal(loadConfig({ ...base, COARENA_API_KEY: KEY }).cloudHelper, undefined);
  assert.ok(loadConfig({ ...base, VYOM_CLOUD_HELPER: 'coarena', COARENA_API_KEY: KEY }).cloudHelper);

  const config = loadConfig(base);
  assert.equal(withCloudHelper(config, true, fromKey).cloudHelper, fromKey);
  assert.equal(withCloudHelper(config, true, undefined).cloudHelper, undefined, 'on without a key: off');
  assert.ok(!('cloudHelper' in withCloudHelper(config, false, fromKey)), 'off: no helper');
  const envOn = loadConfig({ ...base, VYOM_CLOUD_HELPER: 'coarena', COARENA_API_KEY: KEY });
  assert.ok(!('cloudHelper' in withCloudHelper(envOn, false, fromKey)), 'the desktop switch overrides the environment');
  assert.equal(withCloudHelper(config, false, fromKey).ollamaModel, config.ollamaModel, 'nothing else changes');
});

test('the roster and delegate text are static between flips and change only on a flip', t => {
  const dir = folder(t);
  const config = loadConfig({ VYOM_PROVIDER: 'placeholder', VYOM_DATA_DIR: dir });
  const memory = new MemoryStore(dir);
  const tools = (enabled: boolean) => JSON.stringify(createTools(withCloudHelper(config, enabled, helper), createLogger(() => {}), memory, {}).modelTools());
  const offA = tools(false);
  const offB = tools(false);
  const onA = tools(true);
  const onB = tools(true);
  assert.equal(offA, offB);
  assert.equal(onA, onB);
  assert.notEqual(offA, onA);
  assert.ok(!offA.includes('badal'));
  assert.match(onA, /badal/u);
  assert.equal(tools(false), offA, 'switching back restores the exact earlier text');
  assert.equal(JSON.stringify(createTools(config, createLogger(() => {}), memory, {}).modelTools()), offA, 'off equals no override at all');
  assert.ok(!onA.includes(KEY));
});
