/** Small talk carries the twin's mood and self as per-turn context; the talker's system prompt never changes. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { ModelProvider } from '../src/engines/llm/index.ts';
import { runTalker, talkerSystemPrompt } from '../src/engines/talker.ts';

test('the mood line rides on the message; the system prompt stays byte-identical', async () => {
  const calls: { messages: readonly { content: string; context?: string }[]; system?: string }[] = [];
  const provider = {
    id: 'fake',
    async complete(messages: readonly { content: string; context?: string }[], _signal: AbortSignal, _tools: unknown, _onText: unknown, system?: string) {
      calls.push({ messages, ...(system ? { system } : {}) });
      return { kind: 'final', text: 'Main theek hoon!' };
    },
  } as unknown as ModelProvider;
  const signal = new AbortController().signal;
  await runTalker(provider, 'vyomara', [], 'kaise ho?', signal, undefined, 'Mood: khush, kyunki kaam ho gaya.');
  await runTalker(provider, 'vyomara', [], 'kaise ho?', signal);
  assert.equal(calls[0]?.messages.at(-1)?.context, 'Mood: khush, kyunki kaam ho gaya.');
  assert.equal(calls[1]?.messages.at(-1)?.context, undefined);
  assert.equal(calls[0]?.system, talkerSystemPrompt('vyomara'));
  assert.equal(calls[0]?.system, calls[1]?.system);
});
