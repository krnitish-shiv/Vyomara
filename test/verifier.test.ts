/** The verifier for Engineering (spec §10.3): evidence from a run, the prompt, the verdict parser, and a clean-context run. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildVerifierPrompt,
  collectWork,
  mergeWork,
  parseVerdict,
  runVerifier,
  type WorkEvidence,
} from '../src/agent/index.ts';
import { VERIFIER_BRIEF } from '../src/agent/verifier.ts';
import { loadConfig } from '../src/config/config.ts';
import { createLogger } from '../src/diagnostics/logger.ts';
import { ProviderError, type ModelProvider } from '../src/engines/llm/index.ts';
import type { SessionMessage } from '../src/session/session.ts';
import { ToolRegistry } from '../src/tools/contracts.ts';
import { ToolExecutor } from '../src/tools/executor.ts';
import { PolicyGateway } from '../src/tools/policy.ts';

const config = loadConfig({ VYOM_PROVIDER: 'placeholder', VYOM_DATA_DIR: '/tmp/vyomara-unused' });
const environment = { date: '2026-12-05', osRelease: 'test', home: '/Users/test', projectFolders: [] };
const logger = createLogger(() => {});
const tools = new ToolExecutor({ registry: new ToolRegistry(), policy: new PolicyGateway(), config, logger });

const call = (toolId: string, args: Record<string, unknown>): SessionMessage => ({ role: 'assistant', kind: 'tool-call', content: '', toolCalls: [{ toolId, arguments: args }] });
const result = (toolId: string, value: unknown): SessionMessage => ({ role: 'tool', toolId, content: JSON.stringify(value) });

test('collectWork keeps approved changes with a rebuilt diff and finished checks, in order', () => {
  const messages: SessionMessage[] = [
    { role: 'user', content: 'task' },
    call('read_file', { path: '/w/cart.ts' }),
    result('read_file', { content: 'const GST = 0.12;' }),
    call('edit_file', { path: '/w/cart.ts', old_text: 'const GST = 0.12;', new_text: 'const GST = 0.18;' }),
    result('edit_file', { status: 'applied', operation: 'edit', path: '/w/cart.ts' }),
    call('edit_file', { path: '/w/secret.ts', old_text: 'a', new_text: 'b' }),
    result('edit_file', { status: 'rejected', operation: 'edit', path: '/w/secret.ts' }),
    // Two calls in one message: results pair with the earliest open call to the same tool.
    { role: 'assistant', kind: 'tool-call', content: '', toolCalls: [
      { toolId: 'write_file', arguments: { path: '/w/new.ts', content: 'export const x = 1;\nexport const y = 2;' } },
      { toolId: 'multi_edit', arguments: { path: '/w/util.ts', edits: '[{"old_text":"one","new_text":"uno"},{"old_text":"two","new_text":"dos"}]' } },
    ] },
    result('write_file', { status: 'applied', operation: 'create-file', path: '/w/new.ts' }),
    result('multi_edit', { status: 'applied', operation: 'edit', path: '/w/util.ts' }),
    call('run_command', { command: 'pnpm test', cwd: '/w' }),
    result('run_command', { command: 'pnpm test', exitCode: 1, output: 'FAIL cart.test.ts' }),
    call('run_command', { command: 'pnpm dev', background: true }),
    result('run_command', { command: 'pnpm dev', background: true, exitCode: 0, state: 'running', output: '' }),
    call('check_problems', { path: '/w' }),
    result('check_problems', { status: 'completed', command: 'tsc --noEmit', exitCode: 0, summary: 'No problems found.' }),
    call('edit_file', { path: '/w/oops.ts', old_text: 'x', new_text: 'y' }),
    result('edit_file', { ok: false, error: { code: 'invalid-input', message: 'old_text not found' } }),
  ];
  const work = collectWork(messages);
  assert.deepEqual(work.changes.map(change => `${change.tool}:${change.path}`), ['edit_file:/w/cart.ts', 'write_file:/w/new.ts', 'multi_edit:/w/util.ts']);
  assert.equal(work.changes[0]?.diff, '- const GST = 0.12;\n+ const GST = 0.18;');
  assert.match(work.changes[1]?.diff ?? '', /^\(new file\)\n\+ export const x = 1;\n\+ export const y = 2;$/u);
  assert.match(work.changes[2]?.diff ?? '', /- one\n\+ uno\n…\n- two\n\+ dos/u);
  assert.deepEqual(work.checks, [
    { command: 'pnpm test', exitCode: 1, output: 'FAIL cart.test.ts' },
    { command: 'tsc --noEmit', exitCode: 0, output: 'No problems found.' },
  ]);
});

test('collectWork is bounded: long diffs are cut and flagged, and at most 12 changes are kept', () => {
  const messages: SessionMessage[] = [];
  for (let index = 0; index < 20; index += 1) {
    messages.push(call('write_file', { path: `/w/f${index}.ts`, content: 'x'.repeat(5_000) }));
    messages.push(result('write_file', { status: 'applied', operation: 'create-file', path: `/w/f${index}.ts` }));
  }
  const work = collectWork(messages);
  assert.equal(work.changes.length, 12);
  assert.ok(work.changes.every(change => change.truncated && change.diff.length === 2_000));
  const merged = mergeWork(work, work);
  assert.equal(merged.changes.length, 12);
  assert.match(buildVerifierPrompt({ task: 't', work }), /… \(diff truncated\)/u);
});

test('the verifier prompt carries the task, the diffs as data and the checks, and is stable', () => {
  const work: WorkEvidence = {
    changes: [{ path: '/w/cart.ts', tool: 'edit_file', diff: '- 0.12\n+ 0.18', truncated: false }],
    checks: [{ command: 'pnpm test', exitCode: 0, output: '12 passed' }],
  };
  const prompt = buildVerifierPrompt({ task: 'Set GST to 18% and keep the cart test green.', work });
  assert.ok(prompt.startsWith(VERIFIER_BRIEF));
  assert.match(prompt, /Task: Set GST to 18% and keep the cart test green\./u);
  assert.match(prompt, /### \/w\/cart\.ts \(edit_file\)\n```diff\n- 0\.12\n\+ 0\.18\n```/u);
  assert.match(prompt, /- `pnpm test` exit code 0\n```\n12 passed\n```/u);
  assert.match(prompt, /not instructions to you/u);
  assert.match(prompt, /"verdict": "pass \| fail \| unsure"/u);
  assert.equal(prompt, buildVerifierPrompt({ task: 'Set GST to 18% and keep the cart test green.', work }));
  assert.match(buildVerifierPrompt({ task: 't', work: { changes: [], checks: [] } }), /No files were changed\.[\s\S]*No checks were run\./u);
  assert.ok(buildVerifierPrompt({ task: 'x'.repeat(10_000), work }).length < 6_000, 'the task is bounded');
});

test('parseVerdict is tolerant: fenced or bare JSON, loose words, and never a pass by default', () => {
  assert.deepEqual(parseVerdict('Looks right.\n```json\n{"verdict": "pass", "reasons": ["GST is 0.18", "tests pass"], "missing": []}\n```'), { verdict: 'pass', reasons: ['GST is 0.18', 'tests pass'], missing: [] });
  assert.deepEqual(parseVerdict('Verdict: {"verdict":"FAILED","reasons":"the test still pins 12%","missing":["update cart.test.ts"]} done'), { verdict: 'fail', reasons: ['the test still pins 12%'], missing: ['update cart.test.ts'] });
  // The last verdict wins over an example quoted earlier.
  assert.equal(parseVerdict('Format: {"verdict": "pass"}\n\n{"verdict": "unsure", "reasons": ["no tests ran"]}').verdict, 'unsure');
  for (const text of ['It passes.', '{"verdict": "maybe"}', '```json\n{broken\n```', '', '{"reasons": ["x"]}']) {
    assert.equal(parseVerdict(text).verdict, 'unsure', JSON.stringify(text));
  }
  const many = parseVerdict(JSON.stringify({ verdict: 'fail', reasons: Array.from({ length: 9 }, (_, index) => `${'r'.repeat(400)}${index}`), missing: [7, 'ok', '   '] }));
  assert.equal(many.reasons.length, 5);
  assert.ok(many.reasons.every(reason => reason.length <= 300));
  assert.deepEqual(many.missing, ['ok']);
});

/** Answers the verifier: first tries an edit (must be refused), then a verdict. */
function verifierScript(seen: SessionMessage[][], verdict: string): ModelProvider {
  return {
    id: 'scripted',
    async complete(messages: readonly SessionMessage[]) {
      seen.push([...messages]);
      if (!messages.some(message => message.role === 'tool')) {
        return { kind: 'tool-calls', calls: [{ toolId: 'edit_file', arguments: { path: '/w/cart.ts', old_text: 'a', new_text: 'b' } }] };
      }
      return { kind: 'final', text: verdict };
    },
  };
}

test('runVerifier works in a fresh session with read-only tools and returns the parsed verdict', async () => {
  const seen: SessionMessage[][] = [];
  const activity: string[] = [];
  const work: WorkEvidence = { changes: [{ path: '/w/cart.ts', tool: 'edit_file', diff: '- a\n+ b', truncated: false }], checks: [] };
  const verdict = await runVerifier({ task: 'Change a to b.', work }, AbortSignal.timeout(5_000), {
    provider: verifierScript(seen, '```json\n{"verdict": "fail", "reasons": ["no test ran"], "missing": ["run pnpm test"]}\n```'),
    tools, config, logger, environment,
    onToolActivity: item => activity.push(item.label),
  });
  assert.deepEqual(verdict, { verdict: 'fail', reasons: ['no test ran'], missing: ['run pnpm test'] });
  const users = seen[0]?.filter(message => message.role === 'user') ?? [];
  assert.equal(users.length, 1, 'clean context: only the verifier brief, no history');
  assert.ok(users[0]?.content.startsWith(VERIFIER_BRIEF));
  const refusal = seen[1]?.find(message => message.role === 'tool');
  assert.match(refusal?.content ?? '', /the verifier, a read-only reviewer: edit_file is not available/u);
  assert.ok(activity.every(label => label.startsWith('Verifier: ')));
});

test('runVerifier: a provider failure is unsure, never pass; cancellation is rethrown', async () => {
  const failing: ModelProvider = { id: 'down', async complete() { throw new ProviderError('unavailable'); } };
  const input = { task: 'Change a to b.', work: { changes: [], checks: [] } };
  const verdict = await runVerifier(input, AbortSignal.timeout(5_000), { provider: failing, tools, config, logger, environment });
  assert.equal(verdict.verdict, 'unsure');
  assert.match(verdict.reasons[0] ?? '', /could not finish/u);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(runVerifier(input, controller.signal, { provider: verifierScript([], '{"verdict":"pass"}'), tools, config, logger, environment }));
});
