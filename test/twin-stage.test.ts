/** Twin stage (code-organisation §5.3): which twin is lit (door feedback) and what it is doing. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { activityOf, litTwin } from '../src/renderer/src/features/twin-stage/stage-state.ts';

test('the twin called by name lights up before any reply; a mention does not', () => {
  assert.equal(litTwin('vyom', {}), 'vyom');
  assert.equal(litTwin('vyom', { draft: 'Vyomara, kaise ho?' }), 'vyomara');
  assert.equal(litTwin('vyom', { draft: 'Vyomara ko mat batana' }), 'vyom');
  assert.equal(litTwin('vyomara', { heard: 'Vyom bhai, test chala do' }), 'vyom');
  // The sent request wins over a new draft until its reply arrives.
  assert.equal(litTwin('vyom', { sent: 'Vyomara, plan banao', draft: 'Vyom, ek aur baat' }), 'vyomara');
});

test('speaking beats thinking beats listening', () => {
  assert.equal(activityOf({ speaking: true, thinking: true, listening: true }), 'speaking');
  assert.equal(activityOf({ speaking: false, thinking: true, listening: true }), 'thinking');
  assert.equal(activityOf({ speaking: false, thinking: false, listening: true }), 'listening');
  assert.equal(activityOf({ speaking: false, thinking: false, listening: false }), 'idle');
});
