/** The welcome twins take the room above the intro: as large as fits, hidden when cramped. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { heroBustSize } from '../src/renderer/src/features/twin-stage/stage-state.ts';

test('bust size follows the free room above the intro', () => {
  assert.equal(heroBustSize(400), 230);
  assert.equal(heroBustSize(130), 100, 'the default window (130 px of room) still shows them');
  assert.equal(heroBustSize(105), 0, 'too little room: no twins rather than clipped ones');
});
