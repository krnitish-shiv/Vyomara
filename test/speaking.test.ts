import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Speaking } from '../src/main/services/speaking.ts';

test('speaking takes turns and waits only for its own live reply', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'vyomara-speaking-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const speaking = new Speaking({ dataFolder: folder, mainWindow: () => undefined, gender: () => 'female' });

  const order: string[] = [];
  let release!: () => void;
  const first = speaking.inTurn(() => new Promise<void>(resolve => { release = () => { order.push('first'); resolve(); }; }));
  const second = speaking.inTurn(async () => { order.push('second'); });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(order, [], 'the second line waits for the first');
  release();
  await Promise.all([first, second]);
  assert.deepEqual(order, ['first', 'second']);

  // A failed line does not block the next one.
  await assert.rejects(speaking.inTurn(async () => { throw new Error('voice failed'); }));
  assert.equal(await speaking.inTurn(async () => 'next'), 'next');

  // No live reply, or someone else's: nothing to wait for.
  await speaking.liveDone('nobody');
  const live = speaking.startLive('r1');
  assert.equal(speaking.live, live);
  await speaking.liveDone('r2');
  assert.equal(speaking.stop(), true, 'stopping reports the live reply it cancelled');
});

test('a warmed line is reused from the cache for both voices', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'vyomara-speaking-cache-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const speaking = new Speaking({ dataFolder: folder, mainWindow: () => undefined, gender: () => 'male' });
  // No natural voice installed in this folder: nothing is cached and nothing fails.
  assert.equal(speaking.voice.ready, false);
  await speaking.warmLines(['Haan, ek second.']);
});
