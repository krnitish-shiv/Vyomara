/** Saltanat page (code-organisation §5.3): engine status, memory bar, breaker labels; URLs and keys never reach the window. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/config.ts';
import { breakerFor } from '../src/engines/breaker.ts';
import { breakerLabel, engineStatus } from '../src/main/services/engine-status.ts';
import { breakerText, memoryBar, ollamaHealth } from '../src/renderer/src/features/saltanat/saltanat.ts';

const config = loadConfig({ VYOM_PROVIDER: 'placeholder', VYOM_DATA_DIR: '/tmp/vyomara-test-unused' });

test('breaker ids become plain labels without URLs', () => {
  assert.equal(breakerLabel('ollama:http://127.0.0.1:11434'), 'Worker');
  assert.equal(breakerLabel('ollama:http://127.0.0.1:11434:deep'), 'Deep worker');
  assert.equal(breakerLabel('ollama-talker:http://127.0.0.1:11434'), 'Talker');
  assert.equal(breakerLabel('cloud:https://coarena.ai/api/v1:ergo-1-0'), 'Cloud: ergo-1-0');
});

test('engine status: loaded models against total memory; Ollama down when /api/ps fails; no URL in breaker labels', async () => {
  breakerFor('ollama:http://127.0.0.1:11434:deep');
  const up = await engineStatus(config, {
    totalBytes: 24e9,
    loaded: async () => [{ name: 'qwen3:14b', vramBytes: 14.4e9, contextLength: 12288 }, { name: 'qwen3:4b', vramBytes: 3.2e9 }],
  });
  assert.equal(up.ollama, 'up');
  assert.equal(up.usedGb, 17.6);
  assert.equal(up.totalGb, 24);
  assert.deepEqual(up.loaded[0], { name: 'qwen3:14b', gb: 14.4, contextTokens: 12288 });
  assert.ok(up.breakers.some(breaker => breaker.label === 'Deep worker'));
  assert.ok(!JSON.stringify(up.breakers).includes('http'), 'breaker labels carry no URLs');
  const down = await engineStatus(config, { totalBytes: 24e9, loaded: async () => { throw new Error('ECONNREFUSED'); } });
  assert.equal(down.ollama, 'down');
  assert.equal(down.usedGb, 0);
});

test('health line, memory bar colours and breaker words', () => {
  const base = { ollama: 'up' as const, loaded: [{ name: 'qwen3:14b', gb: 14.4 }], totalGb: 24, usedGb: 14.4, breakers: [] };
  assert.equal(ollamaHealth(base).tone, 'good');
  assert.equal(ollamaHealth({ ...base, ollama: 'down' }).tone, 'bad');
  assert.equal(ollamaHealth({ ...base, breakers: [{ label: 'Worker', state: 'open' }] }).tone, 'warn');
  assert.equal(ollamaHealth({ ...base, loaded: [] }).tone, 'warn');
  assert.deepEqual(memoryBar(base), { percent: 60, tone: 'good', text: '14.4 GB of 24 GB held by models (60%)' });
  assert.equal(memoryBar({ ...base, usedGb: 17.6 }).tone, 'warn');
  assert.equal(memoryBar({ ...base, usedGb: 22 }).tone, 'bad');
  assert.equal(breakerText('open'), 'resting after failures');
});
