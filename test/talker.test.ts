import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSmallTalk } from '../src/agent/index.ts';
import { routesToTalker, runTalker, talkerHistory, talkerSystemPrompt, withoutEmoji } from '../src/engines/talker.ts';
import type { ModelProvider } from '../src/engines/llm/index.ts';

const route = (prompt: string, extra: Partial<{ hasImages: boolean; planOnly: boolean }> = {}) =>
  routesToTalker({ prompt, smallTalk: isSmallTalk(prompt), hasImages: false, planOnly: false, ...extra });

test('only confident chit-chat goes to the talker; any task stays with the worker', () => {
  for (const chat of ['hi', 'Hi Vyomara, kaise ho?', 'acha ji', 'thank you', 'good morning bhai']) assert.ok(route(chat), chat);
  for (const task of [
    'mausam kaisa hai aaj',
    'fix the bug in cart.js',
    'VS Code kholo',
    'hi, can you open Chrome',
    'kya haal hai, aaj ki news batao',
    'what is 2+2',
  ]) assert.ok(!route(task), task);
  assert.ok(!route('hi', { hasImages: true }));
  assert.ok(!route('hi', { planOnly: true }));
});

test('the talker prompt is static per twin and keeps Roman Hinglish', () => {
  assert.equal(talkerSystemPrompt('vyomara'), talkerSystemPrompt('vyomara'));
  assert.match(talkerSystemPrompt('vyomara'), /You are Vyomara/u);
  assert.match(talkerSystemPrompt('vyomara'), /theek rahi hoon/u);
  assert.match(talkerSystemPrompt('vyom'), /theek raha hoon/u);
  assert.match(talkerSystemPrompt(undefined), /never Devanagari/u);
});

test('the talker sees only recent chat turns, and an empty reply hands over to the worker', async () => {
  const history = talkerHistory([
    { role: 'user', content: 'a', context: 'cwd: /x' },
    { role: 'tool', toolId: 'read_file', content: '{}' },
    { role: 'assistant', content: 'b' },
  ]);
  assert.deepEqual(history, [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }]);

  let seen: { tools: unknown; system: unknown } | undefined;
  const reply = (text: string): ModelProvider => ({
    id: 'scripted',
    async complete(_m, _s, tools, _o, system) {
      seen = { tools, system };
      return { kind: 'final', text };
    },
  });
  const signal = new AbortController().signal;
  assert.equal(await runTalker(reply('Main badhiya hoon!'), 'vyom', [], 'kaise ho', signal), 'Main badhiya hoon!');
  assert.deepEqual(seen?.tools, []);
  assert.match(String(seen?.system), /You are Vyom/u);
  assert.equal(await runTalker(reply('<think>hmm</think>  '), 'vyom', [], 'hi', signal), undefined);
});

test('emojis are removed from the talker reply and its stream', async () => {
  assert.equal(withoutEmoji('Good morning bhai! Tu bhi theek rehna 😊'), 'Good morning bhai! Tu bhi theek rehna');
  assert.equal(withoutEmoji('Haal acha hai 👍🏽, aur aap?'), 'Haal acha hai, aur aap?');
  const chunks: string[] = [];
  const provider: ModelProvider = {
    id: 'scripted',
    async complete(_m, _s, _t, onText) {
      onText?.('Theek hoon ');
      onText?.('😊');
      return { kind: 'final', text: 'Theek hoon 😊' };
    },
  };
  assert.equal(await runTalker(provider, 'vyom', [], 'kaise ho', new AbortController().signal, chunk => chunks.push(chunk)), 'Theek hoon');
  assert.deepEqual(chunks, ['Theek hoon ']);
});
