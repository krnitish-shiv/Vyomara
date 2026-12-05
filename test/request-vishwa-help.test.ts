/**
 * Phase 1 acceptance (spec §14): a help request Vishwa → Khoj works end to end
 * and shows in the drawer. Through runRequest against a fake local Ollama: the
 * twin delegates a multi-file job to Vishwa; Vishwa asks Khoj; Khoj answers;
 * Vishwa is resumed, edits a file and runs the tests; the clean-context
 * verifier passes it; the twin gets the report with the verdict. The ledger
 * holds desk.help_requested, desk.help_done and verify.done.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runRequest } from '../src/app/application.ts';
import { loadConfig } from '../src/config/config.ts';
import { createLogger } from '../src/diagnostics/logger.ts';
import { LedgerStore } from '../src/empire/ledger/index.ts';
import type { ActionToolPorts } from '../src/tools/actions/index.ts';

interface OllamaMessage { role: string; content: string }
interface OllamaBody { model?: string; messages?: OllamaMessage[] }

const json = (value: unknown): string => `Report.\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\``;

/** Plays the twin, Vishwa, Khoj and the verifier, told apart by the run's first user message. */
async function fakeOllama(cart: string, verdict: string): Promise<{ server: Server; url: string; firsts: string[]; delegateResults: string[] }> {
  const firsts: string[] = [];
  const delegateResults: string[] = [];
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => { raw += chunk; });
    request.on('end', () => {
      const body = raw ? JSON.parse(raw) as OllamaBody : {};
      response.setHeader('content-type', 'application/json');
      if (request.url === '/api/show') return response.end(JSON.stringify({ capabilities: ['completion', 'tools'] }));
      const reply = (message: Record<string, unknown>) =>
        response.end(`${JSON.stringify({ model: body.model, message: { role: 'assistant', content: '', ...message }, done: true })}\n`);
      const call = (name: string, args: Record<string, unknown>) => reply({ tool_calls: [{ function: { name, arguments: args } }] });
      const messages = body.messages ?? [];
      const first = messages.find(message => message.role === 'user')?.content ?? '';
      firsts.push(first);
      const tools = messages.filter(message => message.role === 'tool');
      if (first.includes('You are the verifier')) return reply({ content: verdict });
      if (first.includes('You are Khoj, ')) {
        return reply({ content: json({ status: 'done', summary: 'GST on laptops is 18% in 2026 (CBIC).', evidence: [{ kind: 'url', ref: 'https://cbic.gov.in' }], confidence: 'high' }) });
      }
      if (first.includes('You are Vishwa, ')) {
        if (!first.includes('Help from Khoj')) {
          return reply({ content: json({ status: 'needs_help', summary: 'Blocked on the current GST rate.', help_requests: [{ need: 'What is the 2026 GST rate on laptops in India?', why: 'The cart pins it.', desk_hint: 'khoj', blocking: true }] }) });
        }
        if (tools.length === 0) return call('edit_file', { path: cart, old_text: 'export const GST = 0.12;', new_text: 'export const GST = 0.18;' });
        if (tools.length === 1) return call('run_command', { command: 'pnpm test', cwd: join(cart, '..') });
        return reply({ content: json({ status: 'done', summary: 'Set GST to 18% in cart.ts; pnpm test passes.', artifacts: [{ path: cart, kind: 'diff' }], confidence: 'high' }) });
      }
      // The twin: hand the job to Vishwa, then pass the report on.
      if (tools.length === 0) {
        return call('delegate', { member: 'vishwa', task: `Update the GST rate in the shop project at ${join(cart, '..')} across the cart and its tests, and run the tests.` });
      }
      delegateResults.push(tools.at(-1)?.content ?? '');
      return reply({ content: 'Vishwa ne kaam kar diya: GST ab 18% hai.' });
    });
  });
  const url = await new Promise<string>(resolve => server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    resolve(`http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`);
  }));
  return { server, url, firsts, delegateResults };
}

async function scenario(t: test.TestContext, verdict: string) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'vyomara-vishwa-')));
  const project = join(root, 'shop');
  mkdirSync(project);
  const cart = join(project, 'cart.ts');
  writeFileSync(cart, 'export const GST = 0.12;\n');
  const ollama = await fakeOllama(cart, verdict);
  t.after(() => {
    ollama.server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const config = loadConfig({
    VYOM_DATA_DIR: join(root, 'data'),
    VYOM_ALLOWED_ROOTS: JSON.stringify([project]),
    VYOM_OLLAMA_BASE_URL: ollama.url,
    VYOM_OLLAMA_MODEL: 'fake-worker:14b',
    VYOM_TALKER_MODEL: 'off',
  });
  const commands: string[] = [];
  const actions = {
    approval: { request: async () => true },
    commandRunner: {
      run: async (command: string) => {
        commands.push(command);
        return { exitCode: 0, signal: null, timedOut: false, output: 'tests 3, pass 3', truncated: false, durationMs: 5 };
      },
    },
    launcher: { openApplication: async () => {}, openUrl: async () => {} },
  } as unknown as ActionToolPorts;
  const fileRequests: string[] = [];
  const activity: string[] = [];
  const result = await runRequest('Shop project mein GST 18% kar do, cart aur tests dono mein.', AbortSignal.timeout(20_000), config, createLogger(() => {}), {
    persona: 'vyom',
    includeFilesystemTools: true,
    fileOperationApproval: { request: async request => { fileRequests.push(request.path); return { status: 'applied' }; } },
    actions,
    onToolActivity: event => activity.push(`${event.toolId}:${event.status}:${event.label}`),
  });
  const ledger = new LedgerStore(join(root, 'data'));
  const [task] = ledger.recent();
  const events = ledger.events(task?.id ?? '');
  ledger.close();
  return { result, activity, events, commands, fileRequests, cart, ...ollama };
}

test('Vishwa asks Khoj, is resumed, the verifier passes, and the twin gets the report', async t => {
  const { result, activity, events, commands, fileRequests, cart, firsts, delegateResults } = await scenario(t, '```json\n{"verdict": "pass", "reasons": ["GST is 0.18 and the tests pass"], "missing": []}\n```');
  assert.equal(result.response, 'Vishwa ne kaam kar diya: GST ab 18% hai.');
  assert.deepEqual(fileRequests, [cart], 'the edit went through the owner\'s approval');
  assert.deepEqual(commands, ['pnpm test']);

  // The drawer shows the help hop and the check.
  assert.ok(activity.includes('desk_help:running:Vishwa ne Khoj se madad maangi'));
  assert.ok(activity.includes('desk_help:done:Vishwa ne Khoj se madad maangi'));
  assert.ok(activity.includes('desk_verify:done:Vishwa ka kaam jaancha'));
  assert.ok(activity.some(line => line.startsWith('delegate:done:Handing to Vishwa')));

  // The ledger: help requested, help done, verified.
  const desk = events.filter(event => event.kind.startsWith('desk.') || event.kind.startsWith('verify.'));
  assert.deepEqual(desk.map(event => [event.kind, event.payload]), [
    ['desk.help_requested', { from: 'vishwa', to: 'khoj', need: 'What is the 2026 GST rate on laptops in India?' }],
    ['desk.help_done', { from: 'vishwa', to: 'khoj', status: 'done' }],
    ['verify.done', { desk: 'vishwa', verdict: 'pass', attempt: 1 }],
  ]);

  // The verifier ran in a clean context on the diff and the test result, not on Vishwa's talk.
  const verifier = firsts.find(first => first.includes('You are the verifier')) ?? '';
  assert.match(verifier, /Task: Update the GST rate in the shop project/u);
  assert.match(verifier, /- export const GST = 0\.12;\n\+ export const GST = 0\.18;/u);
  assert.match(verifier, /`pnpm test` exit code 0/u);
  assert.doesNotMatch(verifier, /Help from Khoj|Blocked on the current GST rate/u);
  // Khoj saw only the request.
  const khoj = firsts.find(first => first.includes('You are Khoj, ')) ?? '';
  assert.doesNotMatch(khoj, /shop project/u);

  // The twin got the report with the verdict.
  const report = JSON.parse(delegateResults[0] ?? '{}') as { member?: string; status?: string; summary?: string; verification?: { verdict?: string } };
  assert.equal(report.member, 'Vishwa');
  assert.equal(report.status, 'done');
  assert.match(report.summary ?? '', /GST to 18%/u);
  assert.equal(report.verification?.verdict, 'pass');
});

test('a failing verdict resumes Vishwa once and the twin hears the change is not confirmed', async t => {
  const { events, firsts, delegateResults } = await scenario(t, '{"verdict": "fail", "reasons": ["the test file still expects 12%"], "missing": ["update cart.test.ts"]}');
  const verifies = events.filter(event => event.kind === 'verify.done').map(event => event.payload);
  assert.deepEqual(verifies, [{ desk: 'vishwa', verdict: 'fail', attempt: 1 }, { desk: 'vishwa', verdict: 'fail', attempt: 2 }]);
  assert.equal(firsts.filter(first => first.includes('A reviewer checked your change')).length > 0, true, 'Vishwa was resumed with the reasons');
  const report = JSON.parse(delegateResults[0] ?? '{}') as { open_questions?: string[]; verification?: { verdict?: string; missing?: string[] } };
  assert.equal(report.verification?.verdict, 'fail');
  assert.deepEqual(report.verification?.missing, ['update cart.test.ts']);
  assert.match(report.open_questions?.[0] ?? '', /^Verifier: the change does not pass yet/u);
});
