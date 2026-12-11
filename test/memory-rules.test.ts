import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveDate, secretFrom } from '../src/empire/memory/index.ts';

test('secrets: who a fact is kept from, by rules', () => {
  assert.deepEqual(secretFrom('Vyom ko mat batana, main uske liye gift la raha hoon', 'vyomara'), ['vyom']);
  assert.deepEqual(secretFrom('Vyomara ko mat batana ki party hai', 'vyom'), ['vyomara']);
  assert.deepEqual(secretFrom('yeh sirf tumhe bata raha hoon', 'vyom'), ['vyomara']);
  assert.deepEqual(secretFrom("don't tell Vyomara about the trip", 'vyom'), ['vyomara']);
  assert.deepEqual(secretFrom('kisi ko mat batana', 'vyomara'), ['vyom']);
  assert.deepEqual(secretFrom('mujhe chai pasand hai', 'vyom'), []);
  assert.deepEqual(secretFrom('Vyom ko bata dena ki main late aaunga', 'vyomara'), []);
});

test('dates: Hinglish day words resolve in code, kal by tense', () => {
  const now = new Date(2026, 10, 29, 15, 0); // 29 Nov 2026
  assert.equal(resolveDate('aaj meeting hai', now), '2026-11-29');
  assert.equal(resolveDate('kal doctor ke paas jaana hai', now), '2026-11-30');
  assert.equal(resolveDate('kal main doctor ke paas gaya tha', now), '2026-11-28');
  assert.equal(resolveDate('parso flight hai', now), '2026-12-01');
  assert.equal(resolveDate('pichle hafte Goa gaye the', now), '2026-11-22');
  assert.equal(resolveDate('agle mahine shaadi hai', now), '2026-12-29');
  assert.equal(resolveDate('next year I will move', now), '2027-11-29');
  assert.equal(resolveDate('mujhe chai pasand hai', now), undefined);
});
