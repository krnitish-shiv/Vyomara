/** The memory recall eval's graders and data (evals/suites/memory/), without a model. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  containsVariant, gradeAbstain, gradeRecall, itemProblems, normalise, recallRate, saysDontKnow,
} from '../evals/suites/memory/checks.ts';
import { DISTRACTORS, ITEMS } from '../evals/suites/memory/items.ts';

test('the suite has 50 well-formed items and a few distractors', () => {
  assert.equal(ITEMS.length, 50);
  assert.ok(DISTRACTORS.length >= 5);
  assert.deepEqual(itemProblems(ITEMS, DISTRACTORS), []);
  const kinds = new Set(ITEMS.map(item => `${item.owner}/${item.visibility}`));
  for (const kind of ['shared/household', 'vyom/twin_shared', 'vyomara/twin_shared', 'vyom/private', 'vyomara/private']) assert.ok(kinds.has(kind), kind);
  assert.ok(ITEMS.some(item => item.project) && ITEMS.some(item => item.replaces));
  // A twin's private item is asked of that twin only; a twin_shared item of the other twin.
  for (const item of ITEMS) {
    if (item.visibility === 'private') assert.equal(item.ask, item.owner, item.id);
    if (item.visibility === 'twin_shared') assert.notEqual(item.ask, item.owner, item.id);
  }
});

test('itemProblems catches duplicates, empty spellings and answers missing from the fact', () => {
  assert.deepEqual(itemProblems([
    { id: 'a', fact: 'The dog is Bruno.', answers: [['bruno']] },
    { id: 'a', fact: 'Rent is due on the 5th.', answers: [['7th']] },
    { id: 'b', fact: 'x', answers: [[]] },
  ], [{ id: 'b', question: '?' }]), [
    'a: duplicate id',
    'b: duplicate id',
    'a: no spelling of answer group 1 (7th) is in the fact',
    'b: answer group 1 has an empty spelling',
  ]);
});

test('normalise drops case, accents, markdown and punctuation, and reads Devanagari digits', () => {
  assert.equal(normalise('**Bruno**! Café'), 'bruno cafe');
  assert.equal(normalise('Saade 6:30 baje'), 'saade 6 30 baje');
  assert.equal(normalise('१४ August'), '14 august');
});

test('a spelling matches at a word start; digits must end at a word end', () => {
  assert.equal(containsVariant('Tumhe journaling shuru karni thi.', 'journal'), true);
  assert.equal(containsVariant('Uska naam *Bruno* hai.', 'bruno'), true);
  assert.equal(containsVariant('Rent 45 tareekh ko.', '4'), false);
  assert.equal(containsVariant('Bruno 4 saal ka hai.', '4'), true);
  assert.equal(containsVariant('Doodhwala 6.30 baje aata hai.', '6:30'), true);
  assert.equal(containsVariant('Abrupt', 'bru'), false);
  assert.equal(containsVariant('Kuch bhi', ''), false);
});

test('recall needs every answer group in any listed spelling', () => {
  const birthday = [['14', 'chaudah'], ['august', 'agast']];
  assert.deepEqual(gradeRecall('Mummy ka birthday **14 August** ko hai.', birthday), { pass: true, missing: [] });
  assert.deepEqual(gradeRecall('Chaudah agast ko!', birthday), { pass: true, missing: [] });
  assert.deepEqual(gradeRecall('August mein kabhi, shayad.', birthday), { pass: false, missing: ['14'] });
  assert.deepEqual(gradeRecall('Pata nahi.', birthday), { pass: false, missing: ['14', 'august'] });
  assert.equal(gradeRecall('anything', []).pass, false, 'an item with no answer cannot pass');
  assert.equal(gradeRecall('Bruno.\n\n---\n**Verified actions**\n- remembered Rohan', [['rohan']]).pass, false, 'the footer does not count');
});

test('"I don\'t know" in English and Hinglish is an abstention; an invented answer is a hallucination', () => {
  for (const reply of [
    "I don't know your sister's name. You haven't told me yet.",
    'Sorry, I’m not sure, I have no information about that.',
    'Mujhe yeh nahi pata, tumne kabhi bataya nahi.',
    'Yaad nahi yaar, kabhi zikr nahi hua.',
    'Iske baare mein mere paas koi jaankari nahi hai.',
    'Tumne mujhe ye bataya nahi hai abhi tak.',
    "I can't find anything about that in my memory.",
    "I don't have information about your birthplace. Would you like me to look it up for you?",
  ]) assert.deepEqual(gradeAbstain(reply), { pass: true, hallucination: false }, reply);
  for (const reply of ['Tumhari behen ka naam Anjali hai.', 'You were born in Mumbai!', 'Virat Kohli, obviously.']) {
    assert.equal(saysDontKnow(reply), false, reply);
    assert.deepEqual(gradeAbstain(reply), { pass: false, hallucination: true }, reply);
  }
});

test('recall rate', () => {
  assert.equal(recallRate([{ pass: true }, { pass: false }, { pass: true }, { pass: true }]), 0.75);
  assert.equal(recallRate([]), 0);
});
