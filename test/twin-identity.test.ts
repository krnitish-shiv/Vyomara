import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildTurnContext } from '../src/agent/prompt/system-prompt.ts';
import { defaultIdentity, isIdentityCard, loadIdentity, renderIdentity } from '../src/empire/twins/index.ts';

test('both default identity cards are complete, distinct and byte-stable', () => {
  for (const id of ['vyom', 'vyomara'] as const) {
    assert.ok(isIdentityCard(defaultIdentity(id), id), `${id} card is valid`);
    assert.equal(renderIdentity(loadIdentity(id)), renderIdentity(loadIdentity(id)));
    assert.ok(!/[ऀ-ॿ]/u.test(renderIdentity(defaultIdentity(id))), 'no Devanagari on screen');
  }
  assert.match(renderIdentity(defaultIdentity('vyom')), /Vyom, male/u);
  assert.match(renderIdentity(defaultIdentity('vyomara')), /Vyomara, female/u);
  assert.notEqual(renderIdentity(defaultIdentity('vyom')), renderIdentity(defaultIdentity('vyomara')));
});

test("the owner's edited card wins; a broken or wrong-twin card is ignored", t => {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-identity-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'twins'));
  const edited = { ...defaultIdentity('vyomara'), ageFeel: 'early 30s' };
  writeFileSync(join(dir, 'twins', 'vyomara.json'), JSON.stringify(edited));
  writeFileSync(join(dir, 'twins', 'vyom.json'), JSON.stringify({ ...defaultIdentity('vyom'), id: 'vyomara' }));
  assert.equal(loadIdentity('vyomara', dir).ageFeel, 'early 30s');
  assert.equal(loadIdentity('vyom', dir).ageFeel, defaultIdentity('vyom').ageFeel);
});

test('the identity card travels in the per-turn context', () => {
  const context = buildTurnContext({ date: '2026-11-29' } as Parameters<typeof buildTurnContext>[0], {
    persona: 'vyomara',
    identity: renderIdentity(defaultIdentity('vyomara')),
  });
  assert.match(context, /Who you are \(Vyomara, female/u);
  assert.match(context, /Acha suno, kya hua\?/u);
});
