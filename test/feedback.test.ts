/** Reply feedback (code-organisation §5.3): ratings are kept, re-rating replaces, 👎 are the eval candidates, secrets are dropped. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { FeedbackStore } from '../src/storage/feedback.ts';

function store(t: { after: (fn: () => void) => void }): FeedbackStore {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-feedback-'));
  const feedback = new FeedbackStore(dir);
  t.after(() => {
    feedback.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return feedback;
}

test('every 👎 is an eval candidate with its request, reply and note; 👍 are not', t => {
  const feedback = store(t);
  feedback.record({ rating: 'up', replyId: 's1:1', prompt: 'hi', reply: 'Hello!' });
  feedback.record({ rating: 'down', replyId: 's1:3', sessionId: 's1', twin: 'vyomara', prompt: 'Delhi ka mausam?', reply: 'Mujhe nahi pata.', note: 'weather tool use karna tha' });
  assert.deepEqual(feedback.candidates().map(item => ({ prompt: item.prompt, reply: item.reply, note: item.note, twin: item.twin })), [
    { prompt: 'Delhi ka mausam?', reply: 'Mujhe nahi pata.', note: 'weather tool use karna tha', twin: 'vyomara' },
  ]);
});

test('rating the same reply again replaces the earlier rating', t => {
  const feedback = store(t);
  feedback.record({ rating: 'down', replyId: 's1:3', reply: 'x' });
  feedback.record({ rating: 'up', replyId: 's1:3', reply: 'x' });
  assert.equal(feedback.candidates().length, 0);
  feedback.record({ rating: 'down', replyId: 's1:3', reply: 'x', note: 'actually wrong' });
  assert.equal(feedback.candidates()[0]?.note, 'actually wrong');
});

test('text that looks like a password or key is never kept; the rating still is', t => {
  const feedback = store(t);
  const saved = feedback.record({ rating: 'down', replyId: 'a', prompt: 'my password is hunter2-very-secret', reply: 'ok', note: 'api key sk-abcdefghijklmnopqrstuvwxyz123456' });
  assert.equal(saved.prompt, undefined);
  assert.equal(saved.note, undefined);
  assert.equal(feedback.candidates()[0]?.reply, 'ok');
});
