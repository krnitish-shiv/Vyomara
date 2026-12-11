import assert from 'node:assert/strict';
import test from 'node:test';
import { describeToolCall, runAgent, type ToolActivity } from '../src/agent/index.ts';
import { DESK_ROSTER, deskFor, runDesk } from '../src/empire/desks/index.ts';
import { loadConfig } from '../src/config/config.ts';
import { createLogger } from '../src/diagnostics/logger.ts';
import type { ModelProvider } from '../src/engines/llm/index.ts';
import { Session, type SessionMessage } from '../src/session/session.ts';
import { ToolRegistry } from '../src/tools/contracts.ts';
import { DELEGATE_HANDBACK_NOTE, registerDelegateTool, type DelegatePort } from '../src/tools/agent/delegate.ts';
import { ToolExecutor } from '../src/tools/executor.ts';
import { PolicyGateway } from '../src/tools/policy.ts';

const config = loadConfig({ VYOM_PROVIDER: 'placeholder', VYOM_DATA_DIR: '/tmp/vyomara-unused' });
const environment = { date: '2026-11-21', osRelease: 'test', home: '/Users/test', projectFolders: [] };
const logger = createLogger(() => {});

function recordingTool(id: string, calls: string[]): Parameters<ToolRegistry['register']>[0] {
  return {
    id,
    effect: 'read',
    description: `${id} for tests.`,
    parameters: { type: 'object', properties: { query: { type: 'string' } }, additionalProperties: false },
    validateInput: (value): value is Record<string, unknown> => typeof value === 'object' && value !== null,
    validateOutput: (value): value is Record<string, unknown> => typeof value === 'object',
    async run() { calls.push(id); return { result: `${id} ok` }; },
  };
}

test('a desk works with its own whitelist, labels its activity, and reports back', async () => {
  const calls: string[] = [];
  const registry = new ToolRegistry();
  registry.register(recordingTool('web_search', calls));
  registry.register(recordingTool('write_file', calls));
  const tools = new ToolExecutor({ registry, policy: new PolicyGateway(), config, logger });
  const seen: SessionMessage[][] = [];
  let step = 0;
  const provider: ModelProvider = {
    id: 'scripted',
    async complete(messages) {
      seen.push([...messages]);
      step += 1;
      if (step === 1) return { kind: 'tool-calls', calls: [{ toolId: 'web_search', arguments: { query: 'Goa in December' } }, { toolId: 'write_file', arguments: { query: 'x' } }] };
      return { kind: 'final', text: 'Goa is warm in December (sources: a, b).' };
    },
  };
  const activity: ToolActivity[] = [];
  const yatra = deskFor('yatra');
  assert.ok(yatra);
  const report = await runDesk(yatra, 'Plan 3 days in Goa in December for two, budget 30k.', AbortSignal.timeout(5_000), {
    provider, tools, config, logger, environment, persona: 'vyomara', onToolActivity: item => activity.push(item),
  });
  assert.equal(report, 'Goa is warm in December (sources: a, b).');
  assert.deepEqual(calls, ['web_search'], 'write_file is outside Yatra\'s whitelist');
  assert.match(JSON.stringify(seen[1]), /Yatra, the travel specialist: write_file is not available/u);
  assert.match(seen[0]?.[0]?.content ?? '', /You are Yatra, the travel specialist[\s\S]*Task: Plan 3 days in Goa/u);
  assert.ok(activity.some(item => item.label.startsWith('Yatra: ')));
});

test('the twin hands a task to the team through delegate and gets the report', async () => {
  const registry = new ToolRegistry();
  const handed: string[] = [];
  const port: DelegatePort = {
    roster: DESK_ROSTER,
    async run(deskId, task) { handed.push(`${deskId}:${task}`); return { status: 'done', summary: 'Three sources agree: Node 24 is the current LTS.' }; },
  };
  registerDelegateTool(registry, port);
  const tools = new ToolExecutor({ registry, policy: new PolicyGateway(), config, logger });
  let step = 0;
  const seen: SessionMessage[][] = [];
  const provider: ModelProvider = {
    id: 'scripted',
    async complete(messages) {
      seen.push([...messages]);
      step += 1;
      if (step === 1) return { kind: 'tool-calls', calls: [{ toolId: 'delegate', arguments: { member: 'Khoj', task: 'Find the current Node.js LTS version, with sources.' } }] };
      return { kind: 'final', text: 'Khoj ne check kiya: Node 24 LTS hai.' };
    },
  };
  const activity: ToolActivity[] = [];
  const reply = await runAgent('Node ka latest LTS kaunsa hai?', AbortSignal.timeout(5_000), {
    provider, tools, config, session: new Session(), logger, environment, team: DESK_ROSTER, onToolActivity: item => activity.push(item),
  });
  assert.match(reply, /Node 24 LTS/u);
  assert.deepEqual(handed, ['khoj:Find the current Node.js LTS version, with sources.'], 'member name is accepted in any case');
  assert.match(JSON.stringify(seen[1]), /Three sources agree/u);
  assert.ok(activity.some(item => item.label.startsWith('Handing to Khoj: ')));
});

test('an old member id reaches its desk: lipi is now sandesh', async () => {
  const registry = new ToolRegistry();
  const handed: string[] = [];
  registerDelegateTool(registry, { roster: DESK_ROSTER, async run(deskId) { handed.push(deskId); return { status: 'done', summary: 'Draft: …' }; } });
  const tools = new ToolExecutor({ registry, policy: new PolicyGateway(), config, logger });
  let step = 0;
  const provider: ModelProvider = {
    id: 'scripted',
    async complete() {
      step += 1;
      if (step === 1) return { kind: 'tool-calls', calls: [{ toolId: 'delegate', arguments: { member: 'Lipi', task: 'Draft a short leave email to my manager.' } }] };
      return { kind: 'final', text: 'Draft ready.' };
    },
  };
  await runAgent('leave email likh do', AbortSignal.timeout(5_000), { provider, tools, config, session: new Session(), logger, environment, team: DESK_ROSTER });
  assert.deepEqual(handed, ['sandesh']);
  const tool = registry.get('delegate');
  assert.ok(tool?.normalizeInput);
  assert.deepEqual(tool.normalizeInput({ member: ' LIPI ', task: 'x' }), { member: 'sandesh', task: 'x' });
  assert.deepEqual(tool.normalizeInput({ member: 'Yatra', task: 'x' }), { member: 'yatra', task: 'x' });
});

test('delegate refuses unknown members and short tasks, and labels the hand-off', async () => {
  const registry = new ToolRegistry();
  registerDelegateTool(registry, { roster: DESK_ROSTER });
  const tool = registry.get('delegate');
  assert.ok(tool);
  assert.equal(tool.validateInput({ member: 'stonic', task: 'Do something useful please.' }), false);
  assert.equal(tool.validateInput({ member: 'khoj', task: 'hi' }), false);
  assert.equal(tool.validateInput({ member: 'khoj', task: 'Find the Node LTS version.', extra: 1 }), false);
  await assert.rejects(tool.run({ member: 'khoj', task: 'Find the Node LTS version.' }, AbortSignal.timeout(1_000)), /not available here/u);
  const withRun = new ToolRegistry();
  registerDelegateTool(withRun, {
    roster: DESK_ROSTER,
    async run() { return { status: 'needs_owner', summary: 'Two fares fit.', open_questions: [], owner_decisions: [{ question: 'Morning or night flight?', options: ['morning', 'night'] }] }; },
  });
  assert.deepEqual(await withRun.get('delegate')?.run({ member: 'yatra', task: 'Find Delhi to Goa flights for 12 Dec.' }, AbortSignal.timeout(1_000)), {
    member: 'Yatra', status: 'needs_owner', summary: 'Two fares fit.', owner_decisions: [{ question: 'Morning or night flight?', options: ['morning', 'night'] }],
    note: DELEGATE_HANDBACK_NOTE,
  }, 'the twin gets the report fields and the hand-back note; empty lists are left out');
  assert.match(DELEGATE_HANDBACK_NOTE, /own voice/u);
  assert.match(DELEGATE_HANDBACK_NOTE, /Roman Hinglish/u);
  assert.match(DELEGATE_HANDBACK_NOTE, /even when the report is in English/u);
  assert.ok(!tool.description.includes(DELEGATE_HANDBACK_NOTE), 'the note travels in the result, not the cached tool text');
  assert.equal(tool.validateInput({ member: 'vishwa', task: 'Refactor the cart module across its files.' }), true, 'Vishwa takes larger coding jobs');
  assert.match(tool.description, /vishwa \(a larger coding job in a project/u);
  assert.equal(describeToolCall('delegate', { member: 'Lipi', task: 'Draft a leave email to my manager' }, DESK_ROSTER), 'Handing to Sandesh: Draft a leave email to my manager');
  assert.equal(describeToolCall('delegate', { member: 'khoj', task: 'x' }), 'Handing to the team: x', 'no roster, no names');
  assert.match(tool.description, /khoj \(questions that need looking things up/u);
});

test('helper tools outlive the read-tool timeout; ordinary read tools do not', async () => {
  const quick = loadConfig({ VYOM_PROVIDER: 'placeholder', VYOM_DATA_DIR: '/tmp/vyomara-unused', VYOM_TOOL_TIMEOUT_MS: '50' });
  const slow = (id: string, longRunning: boolean): Parameters<ToolRegistry['register']>[0] => ({
    id,
    effect: 'read',
    ...(longRunning ? { longRunning: true as const } : {}),
    description: 'Slow tool for tests.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    validateInput: (value): value is Record<string, unknown> => typeof value === 'object' && value !== null,
    validateOutput: (value): value is Record<string, unknown> => typeof value === 'object',
    async run() { await new Promise(resolve => setTimeout(resolve, 150)); return { done: true }; },
  });
  const registry = new ToolRegistry();
  registry.register(slow('helper', true));
  registry.register(slow('plain', false));
  const tools = new ToolExecutor({ registry, policy: new PolicyGateway(), config: quick, logger });
  assert.deepEqual(await tools.execute('helper', {}, AbortSignal.timeout(5_000)), { done: true });
  await assert.rejects(tools.execute('plain', {}, AbortSignal.timeout(5_000)), /timed out/iu);
});

test('tool arguments in the wrong type are fixed before validation', async () => {
  const { coerceToSchema } = await import('../src/tools/executor.ts');
  const schema = {
    type: 'object' as const,
    properties: {
      command: { type: 'string' as const },
      background: { type: 'boolean' as const },
      timeout: { type: 'integer' as const },
      cwd: { type: 'string' as const },
      label: { type: 'string' as const, nullable: true as const },
    },
    required: ['command'],
    additionalProperties: false as const,
  };
  assert.deepEqual(coerceToSchema({ command: 'ls', background: 'false', timeout: '30', cwd: '' }, schema), { command: 'ls', background: false, timeout: 30, cwd: '' });
  assert.deepEqual(coerceToSchema({ command: 'ls', background: null, timeout: 2.6 }, schema), { command: 'ls', timeout: 3 });
  assert.deepEqual(coerceToSchema({ command: 42, background: 'TRUE', label: null }, schema), { command: '42', background: true, label: null });
  assert.deepEqual(coerceToSchema({ command: 'ls', background: 'maybe', extra: 1 }, schema), { command: 'ls', background: 'maybe', extra: 1 }, 'unclear values are left for the tool to reject');
  assert.equal(coerceToSchema('not an object', schema), 'not an object');
});
