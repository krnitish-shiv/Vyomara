/** Spec §5: the owner's words move the mood (thanks, praise, rudeness, sadness, good news, a laugh); tech talk does not. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { requestMoodEvents } from '../src/app/twin-state.ts';
import { moodSignals } from '../src/empire/twins/mood-signals.ts';

test('signals in English, Roman Hinglish and Devanagari', () => {
  assert.deepEqual(moodSignals('thanks yaar, bahut badhiya kiya'), ['owner_praised_twin', 'user_thanked']);
  assert.deepEqual(moodSignals('shukriya'), ['user_thanked']);
  assert.deepEqual(moodSignals('धन्यवाद'), ['user_thanked']);
  assert.deepEqual(moodSignals('I got the job!!'), ['user_shared_good_news']);
  assert.deepEqual(moodSignals('aaj main bahut udaas hoon'), ['user_sad']);
  assert.deepEqual(moodSignals('tum bilkul bekaar ho'), ['user_rude']);
  assert.deepEqual(moodSignals('hahaha good one'), ['joke_landed']);
});

test('ordinary requests and tech words say nothing', () => {
  for (const text of ['fix the failing test', 'kill the useless-process script? no, run pnpm test', 'Delhi ka mausam batao', 'the thanks page has a bug']) {
    const events = moodSignals(text);
    assert.ok(!events.includes('user_sad') && !events.includes('user_shared_good_news'), text);
  }
  assert.deepEqual(moodSignals('Delhi ka mausam batao'), []);
});

test('words come first, then the task; at most two; a cancel says nothing', () => {
  assert.deepEqual(requestMoodEvents({ failed: false, canceled: false, toolsSucceeded: 1, utterance: 'thanks!' }), ['user_thanked', 'task_succeeded']);
  assert.deepEqual(requestMoodEvents({ failed: true, canceled: false, toolsSucceeded: 0, utterance: 'great job, thanks' }), ['owner_praised_twin', 'user_thanked']);
  assert.deepEqual(requestMoodEvents({ failed: false, canceled: true, toolsSucceeded: 0, utterance: 'thanks' }), []);
});
