/** Spec §8 door: who is addressed by name, and the active twin per conversation. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { ActiveTwins, addressee, decideTwin } from '../src/empire/door/index.ts';

const CALLS: readonly (readonly [string, 'vyom' | 'vyomara'])[] = [
  ['Vyomara, kaise ho?', 'vyomara'],
  ['Vyomara kaise ho', 'vyomara'],
  ['Vyom, test chala do', 'vyom'],
  ['Vyom bhai test chala do', 'vyom'],
  ['Vyom bhai, ek kaam hai', 'vyom'],
  ['Vyomara ji, plan banao', 'vyomara'],
  ['hey Vyom', 'vyom'],
  ['hey Vyom, kya haal hai', 'vyom'],
  ['hello Vyomara aaj ka plan batao', 'vyomara'],
  ['Vyom kya kar rahe ho', 'vyom'],
  ['Vyom yeh kya hai', 'vyom'],
  ['Vyomara?', 'vyomara'],
  ['Viomera kaise ho', 'vyomara'],
  ['suno Vyomara, ek baat', 'vyomara'],
  ['acha, Vyomara?', 'vyomara'],
  ['kaise ho, Vyom bhai', 'vyom'],
  ['व्योमारा, कैसी हो?', 'vyomara'],
  ['नमस्ते व्योम', 'vyom'],
  ['Vyomara, Vyom ko mat batana', 'vyomara'],
  ['Vyom ko mat batana, Vyomara', 'vyomara'],
  ['Vyom, Vyomara kaisi hai?', 'vyom'],
  // asking for a twin, wherever the name sits
  ['mujhe Vyomara se baat karni hai', 'vyomara'],
  ['Vyomara se baat karo na', 'vyomara'],
  ['Vyom ko bulao', 'vyom'],
  ['can I talk to Vyomara?', 'vyomara'],
  ['Vyom, Vyomara ko bolo', 'vyom'],
];

const NOT_CALLS: readonly string[] = [
  'Vyom ko mat batana',
  'Vyomara kaisi hai',
  'Vyomara kaisi hai?',
  'Vyom kya kar raha hai',
  'Vyomara kahan hai',
  'Vyom bhai ko batao',
  'Vyom aur Vyomara dono aao',
  'Vyom se poochna',
  'Vyomara se poocho',
  'Vyom se baat ho gayi kal',
  'Vyomara ne kya kaha',
  "Vyom's code dekho",
  'Vyom is my brother',
  'kal Vyom ko mat batana',
  'mujhe Vyomara ki yaad aati hai',
  'व्योम को मत बताना',
  'व्योमारा कैसी है',
  'test chala do',
  'view the logs',
  'what are you doing',
  'acha, what are you doing?',
  'theek hai, bye',
  'ok, view',
  '',
  '   ',
];

test('a twin called by name, at the start or closing the sentence, is the addressee', () => {
  for (const [text, twin] of CALLS) assert.equal(addressee(text), twin, text);
});

test('a twin only talked about is not addressed', () => {
  for (const text of NOT_CALLS) assert.equal(addressee(text), undefined, text);
});

test('the addressed twin answers that request; with no name the active twin answers', () => {
  assert.deepEqual(decideTwin('Vyomara, kaise ho?', 'vyom'), { twin: 'vyomara', addressed: true, switched: true });
  assert.deepEqual(decideTwin('Vyomara kaisi hai?', 'vyom'), { twin: 'vyom', addressed: false, switched: false });
  assert.deepEqual(decideTwin('Vyom, suno', 'vyom'), { twin: 'vyom', addressed: true, switched: false });
  assert.deepEqual(decideTwin('test chala do', 'vyomara'), { twin: 'vyomara', addressed: false, switched: false });
});

test('the active twin is kept per conversation, and an address switches it', () => {
  const twins = new ActiveTwins();
  assert.equal(twins.get('a', 'vyom'), 'vyom');
  assert.equal(twins.answer('a', 'Vyomara, kaise ho?', 'vyom').twin, 'vyomara');
  assert.equal(twins.answer('a', 'aaj ka plan batao', 'vyom').twin, 'vyomara');
  assert.equal(twins.answer('b', 'aaj ka plan batao', 'vyom').twin, 'vyom');
  assert.equal(twins.answer('a', 'Vyom ko mat batana', 'vyom').twin, 'vyomara');
  assert.equal(twins.answer('a', 'Vyom bhai, ek kaam', 'vyom').twin, 'vyom');
  assert.equal(twins.get(undefined, 'vyomara'), 'vyomara');
});

test('the active-twin memory stays bounded', () => {
  const twins = new ActiveTwins();
  for (let index = 0; index < 250; index += 1) twins.set(`s${index}`, 'vyomara');
  assert.equal(twins.get('s0', 'vyom'), 'vyom', 'the oldest conversation was dropped');
  assert.equal(twins.get('s249', 'vyom'), 'vyomara');
});
