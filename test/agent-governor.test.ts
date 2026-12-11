import assert from 'node:assert/strict';
import test from 'node:test';
import { runAgent, type GovernedStep, type GovernorVerdict, type StepGovernor } from '../src/agent/index.ts';
import type { AgentEnvironment } from '../src/agent/prompt/system-prompt.ts';
import { loadConfig } from '../src/config/config.ts';
import { createLogger } from '../src/diagnostics/logger.ts';
import { ResourceGovernor } from '../src/empire/governance/resources.ts';
import { interactiveBudget } from '../src/empire/ledger/budget.ts';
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

function setup() {
  const config = loadConfig({ VYOM_PROVIDER: 'placeholder', VYOM_ALLOWED_ROOTS: '[]', VYOM_DATA_DIR: '/tmp/vyom-governor-test' });
  const tools = new ToolExecutor({
    registry: createDefaultToolRegistry(config, {}),
    policy: new PolicyGateway({ allowedEffects: [] }),
    config,
    logger: createLogger(() => {}),
  });
  return { config, tools, logger: createLogger(() => {}) };
}

/** A model that asks for the same calculation every time and records what it was sent. */
function loopingProvider(seen: SessionMessage[][], expression = '6*7'): ModelProvider {
  return {
    id: 'looping',
    async complete(messages) {
      seen.push([...messages]);
      return { kind: 'tool-calls', calls: [{ toolId: 'calculate', arguments: { expression } }] };
    },
  };
}

test('the agent stops a model that repeats the same call with the same result (spec §7.3)', async () => {
  const { config, tools, logger } = setup();
  const seen: SessionMessage[][] = [];
  const notes: string[] = [];
  const governor = new ResourceGovernor({ budget: interactiveBudget(config.maxToolCalls), note: kind => notes.push(kind) });
  const session = new Session();
  const reply = await runAgent('what is 6 times 7, keep checking', AbortSignal.timeout(10_000), {
    provider: loopingProvider(seen), tools, config, session, logger, environment, governor,
  });
  assert.match(reply, /loop na bane/u);
  assert.equal(governor.stopped, 'repeats');
  assert.ok(notes.includes('loop.stopped'));
  // Stopped long before the config's 40 iterations / 80 tool calls: two identical results, then
  // the loop's own "already made this call" refusal three times (that refusal repeating is the loop).
  assert.equal(seen.length, 5);
  // Every tool call in the history has its tool message.
  const calls = session.messages().filter(message => message.role === 'assistant' && message.kind === 'tool-call').length;
  const results = session.messages().filter(message => message.role === 'tool').length;
  assert.equal(results, calls);
});

test('a governor nudge travels as a user message with the next call only; the system prompt is unchanged', async () => {
  const { config, tools, logger } = setup();
  const systems: (string | undefined)[] = [];
  const sent: SessionMessage[][] = [];
  let calls = 0;
  const provider: ModelProvider = {
    id: 'scripted',
    async complete(messages, _signal, _tools, _onText, system) {
      systems.push(system);
      sent.push([...messages]);
      calls += 1;
      return calls === 1
        ? { kind: 'tool-calls', calls: [{ toolId: 'calculate', arguments: { expression: '2+2' } }] }
        : { kind: 'final', text: 'Chaar.' };
    },
  };
  const governor: StepGovernor = {
    beforeModelCall: (): GovernorVerdict => ({ kind: 'continue' }),
    afterTool: (_step: GovernedStep): GovernorVerdict => ({ kind: 'nudge', message: 'CHANGE APPROACH' }),
  };
  const session = new Session();
  const reply = await runAgent('2+2 kitna hai?', AbortSignal.timeout(10_000), { provider, tools, config, session, logger, environment, governor });
  assert.match(reply, /Chaar/u);
  assert.equal(systems[0], systems[1], 'the cached system prompt never changes');
  assert.equal(sent[1]?.at(-1)?.role, 'user');
  assert.equal(sent[1]?.at(-1)?.content, 'CHANGE APPROACH');
  assert.ok(!session.messages().some(message => message.content === 'CHANGE APPROACH'), 'the nudge is not stored in the history');
});

test('a wall-clock stop before the first model call ends the run honestly without calling the model', async () => {
  const { config, tools, logger } = setup();
  const seen: SessionMessage[][] = [];
  let now = 0;
  const governor = new ResourceGovernor({ budget: interactiveBudget(80, 60), now: () => now });
  now = 120_000;
  const reply = await runAgent('kuch karo', AbortSignal.timeout(10_000), {
    provider: loopingProvider(seen), tools, config, session: new Session(), logger, environment, governor,
  });
  assert.equal(seen.length, 0);
  assert.match(reply, /time budget/u);
});

test('without a governor the loop behaves as before (config limits only)', async () => {
  const { config, tools, logger } = setup();
  const seen: SessionMessage[][] = [];
  const reply = await runAgent('calc', AbortSignal.timeout(10_000), {
    provider: loopingProvider(seen), tools, config: { ...config, maxToolCalls: 5 }, session: new Session(), logger, environment,
  });
  assert.match(reply, /limit of 5 tool calls/u);
});
