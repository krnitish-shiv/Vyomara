/**
 * Check before speak in the agent loop (AgentOptions.vetText, spec §4.2):
 * streamed clauses reach onText only once vetted, a refused draft is dropped
 * and regenerated once with a user-role nudge (system prompt and tools
 * unchanged), a second refusal ends with vetFallback, and the history never
 * holds a refused draft. Without vetText, chunks pass through unbuffered.
 */
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { runAgent, type AgentOptions } from '../src/agent/index.ts';
import type { AgentEnvironment } from '../src/agent/prompt/system-prompt.ts';
import { loadConfig } from '../src/config/config.ts';
import { createLogger } from '../src/diagnostics/logger.ts';
import type { ModelProvider } from '../src/engines/llm/index.ts';
import { Session, type SessionMessage } from '../src/session/session.ts';
import { createDefaultToolRegistry } from '../src/tools/default-tools.ts';
import { ToolExecutor } from '../src/tools/executor.ts';
import { PolicyGateway } from '../src/tools/policy.ts';

const environment: AgentEnvironment = {
  date: '2026-12-06 (Sunday)',
  osRelease: 'macOS (Darwin 25.5.0)',
  home: '/Users/tester',
  projectFolders: [],
};
const NUDGE = 'Your draft revealed something you must not share with this person. Answer again without it.';
const LEAK = 'Namaste. Aap Goa ki surprise trip plan kar rahe ho. Aur kuch?';
const CLEAN = 'Namaste! Woh baat main abhi nahi bata sakti. Aur kuch?';
const noGoa = (draft: string): boolean => !/Goa/u.test(draft);

interface Call {
  readonly messages: readonly SessionMessage[];
  readonly system: string;
  readonly tools: string;
  readonly aborted: () => boolean;
}

/** Each reply is streamed in small chunks through onText (when given), then returned as the final text. */
function streamingProvider(replies: readonly string[], calls: Call[]): ModelProvider {
  let index = 0;
  return {
    id: 'streaming',
    async complete(messages, signal, tools = [], onText, system = '') {
      calls.push({ messages: [...messages], system, tools: JSON.stringify(tools), aborted: () => signal.aborted });
      const text = replies[index];
      index += 1;
      if (text === undefined) throw new Error('The scripted provider ran out of replies.');
      for (let at = 0; at < text.length; at += 7) {
        if (signal.aborted) throw new Error('aborted');
        onText?.(text.slice(at, at + 7));
        await Promise.resolve();
      }
      return { kind: 'final', text };
    },
  };
}

async function options(t: TestContext, provider: ModelProvider, extra: Partial<AgentOptions> = {}): Promise<AgentOptions> {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'vyomara-vet-')));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const config = loadConfig({ VYOM_PROVIDER: 'placeholder', VYOM_ALLOWED_ROOTS: JSON.stringify([parent]), VYOM_DATA_DIR: join(parent, 'data') });
  const tools = new ToolExecutor({
    registry: createDefaultToolRegistry(config, {}),
    policy: new PolicyGateway({ allowedEffects: [] }),
    config,
    logger: createLogger(() => {}),
  });
  return { provider, tools, config, session: new Session(), logger: createLogger(() => {}), environment, ...extra };
}

function assistantTexts(session: Session): string[] {
  return session.messages().flatMap(message => message.role === 'assistant' ? [message.content] : []);
}

test('a refused clause never streams; the draft is regenerated once with the same system prompt and tools', async t => {
  const calls: Call[] = [];
  const streamed: string[] = [];
  const opts = await options(t, streamingProvider([LEAK, CLEAN], calls), {
    onText: text => streamed.push(text),
    vetText: noGoa,
    vetFallback: 'DEFLECT',
  });
  const response = await runAgent('Main is mahine kya plan kar raha hoon?', AbortSignal.timeout(5_000), opts);

  assert.equal(response, CLEAN);
  // Only the clean first clause of the refused draft streamed; nothing streams after a refusal.
  assert.equal(streamed.join(''), 'Namaste.');
  assert.equal(calls.length, 2);
  // The refused response was stopped early instead of being read to the end.
  assert.equal(calls[0]?.aborted(), true);
  // Prompt-cache rule: the regeneration changes only the messages.
  assert.equal(calls[1]?.system, calls[0]?.system);
  assert.equal(calls[1]?.tools, calls[0]?.tools);
  const last = calls[1]?.messages.at(-1);
  assert.deepEqual(last, { role: 'user', content: NUDGE });
  assert.ok(!calls[1]?.messages.some(message => /Goa/u.test(message.content)), 'the refused draft is not sent back');
  // The history holds the regenerated answer only: no draft, no nudge.
  assert.deepEqual(assistantTexts(opts.session), [CLEAN]);
  assert.ok(!opts.session.messages().some(message => message.content === NUDGE));
});

test('when the regenerated draft is refused too, the request ends with vetFallback and stores no draft', async t => {
  const calls: Call[] = [];
  const streamed: string[] = [];
  const opts = await options(t, streamingProvider([LEAK, 'Goa, Goa, Goa! Surprise trip.'], calls), {
    onText: text => streamed.push(text),
    vetText: noGoa,
    vetFallback: 'Yeh baat main abhi share nahi kar sakti.',
  });
  const response = await runAgent('Main is mahine kya plan kar raha hoon?', AbortSignal.timeout(5_000), opts);
  assert.equal(response, 'Yeh baat main abhi share nahi kar sakti.');
  assert.equal(calls.length, 2);
  assert.doesNotMatch(streamed.join(''), /Goa/u);
  assert.deepEqual(assistantTexts(opts.session), ['Yeh baat main abhi share nahi kar sakti.']);
});

test('a non-streamed final reply is checked whole and regenerated once', async t => {
  const calls: Call[] = [];
  const opts = await options(t, streamingProvider([LEAK, CLEAN], calls), { vetText: async draft => noGoa(draft) });
  const response = await runAgent('Main is mahine kya plan kar raha hoon?', AbortSignal.timeout(5_000), opts);
  assert.equal(response, CLEAN);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1]?.messages.at(-1), { role: 'user', content: NUDGE });
  assert.deepEqual(assistantTexts(opts.session), [CLEAN]);
});

test('a clean reply streams every clause and is not asked again', async t => {
  const calls: Call[] = [];
  const streamed: string[] = [];
  const opts = await options(t, streamingProvider([CLEAN], calls), { onText: text => streamed.push(text), vetText: noGoa });
  const response = await runAgent('Kaise ho?', AbortSignal.timeout(5_000), opts);
  assert.equal(response, CLEAN);
  assert.equal(streamed.join(''), CLEAN);
  assert.equal(calls.length, 1);
});

test('without vetText the stream is untouched: every chunk is forwarded as it arrives', async t => {
  const calls: Call[] = [];
  const streamed: string[] = [];
  const opts = await options(t, streamingProvider([LEAK], calls), { onText: text => streamed.push(text) });
  await runAgent('Kaise ho?', AbortSignal.timeout(5_000), opts);
  // Seven-character chunks, exactly as the provider sent them: no clause buffering.
  assert.equal(streamed[0], LEAK.slice(0, 7));
  assert.equal(streamed.join(''), LEAK);
  assert.equal(calls.length, 1);
});

test('an empty or unreadable model reply is retried with a one-call nudge (same system prompt and tools), not sent identically', async t => {
  const { ProviderError } = await import('../src/engines/llm/index.ts');
  const { EMPTY_REPLY_NUDGE } = await import('../src/agent/nudges/empty-reply.ts');
  const calls: Call[] = [];
  let index = 0;
  const provider: ModelProvider = {
    id: 'empty-then-ok',
    async complete(messages, signal, tools = [], _onText, system = '') {
      calls.push({ messages: [...messages], system, tools: JSON.stringify(tools), aborted: () => signal.aborted });
      index += 1;
      if (index === 1) throw new ProviderError('malformed-response');
      return { kind: 'final', text: 'Haan ji, ho gaya.' };
    },
  };
  const opts = await options(t, provider);
  assert.equal(await runAgent('Screen time kitni hui?', AbortSignal.timeout(5_000), opts), 'Haan ji, ho gaya.');
  assert.equal(calls.length, 2);
  assert.equal(calls[1]?.system, calls[0]?.system);
  assert.equal(calls[1]?.tools, calls[0]?.tools);
  assert.deepEqual(calls[1]?.messages.at(-1), { role: 'user', content: EMPTY_REPLY_NUDGE });
  assert.ok(!opts.session.messages().some(message => message.content === EMPTY_REPLY_NUDGE), 'the nudge is never stored');
});
