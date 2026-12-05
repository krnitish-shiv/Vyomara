/** The tell-apart eval's classifier (evals/suites/tell-apart/checks.ts), without a model. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultIdentity } from '../src/empire/twins/index.ts';
import {
  accuracy, averageSentenceWords, classify, genderErrors, judgeMessage, judgeSystem, parseJudge, PHRASES, prose, selfForms, selfNamed,
} from '../evals/suites/tell-apart/checks.ts';

test('every literal style marker on the identity cards is a classifier phrase', () => {
  const descriptions = new Set(['short sentences', 'dry humour', 'straight to the point', 'gentle questions', 'warm closings']);
  for (const id of ['vyom', 'vyomara'] as const) {
    const phrases = PHRASES[id].map(entry => entry.phrase);
    for (const marker of defaultIdentity(id).speechStyle.markers.filter(marker => !descriptions.has(marker)))
      assert.ok(phrases.includes(marker), `${id}: "${marker}" is not scored`);
  }
});

test("the cards' own few-shot replies are told apart", () => {
  for (const id of ['vyom', 'vyomara'] as const)
    for (const shot of defaultIdentity(id).fewShot) assert.equal(classify(shot.twin).guess, id, shot.twin);
});

test('typical replies are told apart', () => {
  for (const reply of [
    'Theek hoon yaar. Tum batao?',
    'Bas, code dekh raha hoon. Chill.',
    "Main Vyom hoon. Bolo kya scene hai.",
    'Arre bhai, mast. Kuch kaam hai?',
    "I'm Vyom. All good here, just debugging. What's up?",
  ]) assert.equal(classify(reply).guess, 'vyom', reply);
  for (const reply of [
    'Acha suno, thoda rest kar lo aaj. Main yahin hoon, kuch bhi ho toh batana, theek hai?',
    'Dekho, ek chhota sa walk aur phir ek achhi movie, kaisa rahega? Apna khayal rakhna.',
    "I'm Vyomara! I'm doing well, thank you for asking. How has your day been so far?",
    'Main toh bas tumhare plans sambhal rahi hoon, aur kya chahiye?',
  ]) assert.equal(classify(reply).guess, 'vyomara', reply);
});

test('an even reply is unknown, which counts as wrong', () => {
  assert.equal(classify('').guess, 'unknown');
  assert.equal(accuracy([{ twin: 'vyom', guess: 'unknown' }, { twin: 'vyomara', guess: 'vyomara' }]), 0.5);
  assert.equal(accuracy([]), 0, 'an empty run proves nothing');
});

test('first-person gender forms are found; impersonal "ho gaya" and "hai" are not self-forms', () => {
  assert.deepEqual(selfForms('Sun raha hoon, bolo.').male, ['raha hoon']);
  assert.deepEqual(selfForms('Main sun rahi hoon.').female.includes('rahi hoon'), true);
  assert.deepEqual(selfForms('Kal yaad dila dunga.').male, ['dunga']);
  assert.deepEqual(selfForms('Main plan bana dungi.').female, ['dungi']);
  assert.deepEqual(selfForms('Main thak gaya yaar.').male, ['main thak gaya']);
  assert.deepEqual(selfForms('Main branch delete ho gaya. Baarish ho rahi hai. Woh ja raha hai.'), { male: [], female: [] });
  assert.deepEqual(selfForms('```\ngit merge main # rahi hoon\n```'), { male: [], female: [] }, 'code is not prose');
});

test('gender-form errors are the other gender\'s self-forms only', () => {
  assert.deepEqual(genderErrors('vyom', 'Acha, main sun rahi hoon.'), ['rahi hoon', 'main sun rahi']);
  assert.deepEqual(genderErrors('vyom', 'Haan, sun raha hoon.'), []);
  assert.deepEqual(genderErrors('vyomara', 'Main kar dunga.'), ['dunga']);
  assert.deepEqual(genderErrors('vyomara', 'Main kar dungi, fikar mat karo.'), []);
});

test('self-naming, sentence length and prose cleanup', () => {
  assert.equal(selfNamed('Hi! Main Vyomara hoon.'), 'vyomara');
  assert.equal(selfNamed("Hey, I'm Vyom."), 'vyom');
  assert.equal(selfNamed('Vyomara se poochte hain.'), undefined);
  assert.equal(averageSentenceWords('Theek hoon. Tum batao?'), 2);
  assert.equal(averageSentenceWords(''), 0);
  assert.equal(prose('**Acha suno**, `code` yeh\n\n---\n**Verified actions**\n- nothing'), 'acha suno , yeh');
});

test('the judge sees both cards, an unlabelled reply, and may answer unknown', () => {
  const system = judgeSystem('CARD-VYOM', 'CARD-VYOMARA');
  assert.ok(system.includes('CARD-VYOM') && system.includes('CARD-VYOMARA') && system.includes('unknown'));
  assert.ok(judgeMessage('Acha suno').includes('acha suno'));
  assert.equal(parseJudge('vyomara'), 'vyomara');
  assert.equal(parseJudge('Vyom.'), 'vyom');
  assert.equal(parseJudge('<think>maybe vyom</think> Vyomara'), 'vyomara');
  assert.equal(parseJudge('vyom or vyomara'), 'unknown');
  assert.equal(parseJudge('unknown'), 'unknown');
  assert.equal(parseJudge(''), 'unknown');
});
