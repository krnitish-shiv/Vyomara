/** First run (code-organisation §5.3): shown once, the steps say what they must, the mic meter reads speech. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { OnboardingStore } from '../src/main/services/onboarding.ts';
import { HEARD_LEVEL, levelOf } from '../src/renderer/src/features/onboarding/mic-level.ts';
import { ONBOARDING_STEPS } from '../src/renderer/src/features/onboarding/steps.ts';

test('the introduction shows until finished once; a broken file means show it again', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-onboarding-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'onboarding.json');
  const store = new OnboardingStore(path);
  assert.equal(await store.done(), false);
  await store.finish(new Date('2026-12-06T10:00:00Z'));
  assert.equal(await store.done(), true);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  writeFileSync(path, '{not json');
  assert.equal(await store.done(), false);
});

test('the steps introduce both twins, say they are AI, cover privacy, and end with the mic test', () => {
  const text = ONBOARDING_STEPS.flatMap(step => [step.title, ...step.lines.map(line => line.text), ...(step.points ?? [])]).join(' ');
  assert.ok(ONBOARDING_STEPS.some(step => step.lines.some(line => line.twin === 'vyom')));
  assert.ok(ONBOARDING_STEPS.some(step => step.lines.some(line => line.twin === 'vyomara')));
  assert.match(text, /AI hain, insaan nahi/u);
  assert.match(text, /isi Mac par/u);
  assert.match(text, /Yaad-khana/u);
  assert.equal(ONBOARDING_STEPS.at(-1)?.micTest, true);
  assert.doesNotMatch(text, /[ऀ-ॿ]/u, 'screen text is Roman, never Devanagari');
});

test('the mic meter reads silence as low and speech as heard', () => {
  assert.equal(levelOf([]), 0);
  assert.ok(levelOf(new Float32Array(1024).fill(0.003)) < HEARD_LEVEL);
  const speech = Float32Array.from({ length: 1024 }, (_, index) => 0.08 * Math.sin(index / 5));
  assert.ok(levelOf(speech) >= HEARD_LEVEL);
  assert.equal(levelOf(new Float32Array(16).fill(1)), 1);
});
