import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, statSync, writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { defaultIdentity, loadIdentity } from '../src/empire/twins/index.ts';
import { IdentityStore, identityProblem } from '../src/main/services/identity-store.ts';

function folder(t: { after: (fn: () => void) => void }): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'vyomara-identity-store-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('a valid card is saved privately and used by the next request', async t => {
  const dir = folder(t);
  const store = new IdentityStore(dir);
  assert.equal((await store.get('vyom')).edited, false);

  const saved = await store.save('vyom', { ...defaultIdentity('vyom'), ageFeel: ' early 30s ', coreValues: ['honesty', 'craft'] });
  assert.equal(saved.edited, true);
  assert.equal(saved.card.ageFeel, 'early 30s');
  assert.match(saved.preview, /feels early 30s/u);
  assert.equal(loadIdentity('vyom', dir).ageFeel, 'early 30s');
  assert.deepEqual(loadIdentity('vyom', dir).coreValues, ['honesty', 'craft']);
  assert.equal(statSync(join(dir, 'twins', 'vyom.json')).mode & 0o777, 0o600);
  assert.equal(existsSync(join(dir, 'twins', 'vyom.json.tmp')), false);
  assert.equal(loadIdentity('vyomara', dir), defaultIdentity('vyomara'), 'the other twin is untouched');
});

test('name, voice and the honesty rails stay fixed whatever the editor sends', async t => {
  const dir = folder(t);
  const store = new IdentityStore(dir);
  const base = defaultIdentity('vyomara');
  const saved = await store.save('vyomara', {
    ...base,
    name: 'Someone else',
    gender: 'male',
    voice: { engine: 'other', speaker: 'Other' },
    speechStyle: { ...base.speechStyle, never: ['nothing'] },
    extra: 'ignored',
  });
  assert.equal(saved.card.name, 'Vyomara');
  assert.equal(saved.card.gender, 'female');
  assert.deepEqual(saved.card.voice, base.voice);
  assert.deepEqual(saved.card.speechStyle.never, base.speechStyle.never);
  assert.equal('extra' in JSON.parse(readFileSync(join(dir, 'twins', 'vyomara.json'), 'utf8')), false);
});

test('an invalid card is rejected with a clear reason and nothing is written', async t => {
  const dir = folder(t);
  const store = new IdentityStore(dir);
  const base = defaultIdentity('vyom');
  const cases: readonly [unknown, RegExp][] = [
    [{ ...base, ageFeel: '  ' }, /Age feel cannot be empty/u],
    [{ ...base, coreValues: Array.from({ length: 11 }, (_, index) => `value ${index}`) }, /Values: at most 10/u],
    [{ ...base, backstoryAnchors: ['x'.repeat(201)] }, /under 200 characters/u],
    [{ ...base, fewShot: [{ user: 'hi', twin: '' }] }, /twin line of an example cannot be empty/u],
    [{ ...base, id: 'vyomara' }, /other twin/u],
    ['not a card', /missing/u],
  ];
  for (const [card, message] of cases) {
    await assert.rejects(store.save('vyom', card), message);
  }
  assert.equal(existsSync(join(dir, 'twins', 'vyom.json')), false);
  assert.equal(identityProblem(base, 'vyom'), undefined);
  assert.match(store.preview('vyom', { ...base, strengths: [''] }).problem ?? '', /cannot be empty/u);
});

test('reset deletes the edited copy and brings back the default', async t => {
  const dir = folder(t);
  const store = new IdentityStore(dir);
  await store.save('vyomara', { ...defaultIdentity('vyomara'), ageFeel: 'mid 20s' });
  const reset = await store.reset('vyomara');
  assert.equal(reset.edited, false);
  assert.equal(reset.card, defaultIdentity('vyomara'));
  assert.equal(existsSync(join(dir, 'twins', 'vyomara.json')), false);
  // Resetting again, or a broken file on disk, still gives the default.
  assert.equal((await store.reset('vyomara')).edited, false);
  mkdirSync(join(dir, 'twins'), { recursive: true });
  writeFileSync(join(dir, 'twins', 'vyomara.json'), '{ broken');
  assert.equal((await store.get('vyomara')).edited, false);
});
