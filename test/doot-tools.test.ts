/**
 * The Doot connectors: draft_message (WhatsApp/Slack drafts opened for the
 * owner, never sent), open_maps (Apple Maps, approved like opening an app),
 * and shortcuts (list freely, each run approved every time, even in full
 * control). Fake ports for the tools; a fake process runner for the Mac side.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { MacMaps } from '../src/connectors/mac/maps.ts';
import { MacMessageDrafts } from '../src/connectors/mac/messages.ts';
import { runProcess, type ProcessOptions, type RunProcess } from '../src/connectors/mac/process.ts';
import { MacShortcuts } from '../src/connectors/mac/shortcuts.ts';
import { mapsUrl } from '../src/core/maps.ts';
import { normalizePhone, slackUrl, waMeUrl, whatsappUrl, type MessageDraft } from '../src/core/messages.ts';
import { MAX_SHORTCUT_OUTPUT, MAX_SHORTCUTS, type ShortcutsPort } from '../src/core/shortcuts.ts';
import { fullControlAllows } from '../src/empire/governance/safety/full-control.ts';
import { ApprovalMemory, type ActionProposal, type ApprovalDecision } from '../src/tools/actions/index.ts';
import { ToolFailure, ToolRegistry } from '../src/tools/contracts.ts';
import { registerMapsTool } from '../src/tools/maps/index.ts';
import { describeDraft, registerMessageDraftTool } from '../src/tools/messages/index.ts';
import { matchShortcut, registerShortcutsTool, SHORTCUT_RUN_ACTION } from '../src/tools/shortcuts/index.ts';

const signal = new AbortController().signal;

function approvals(answer: ApprovalDecision) {
  const asked: ActionProposal[] = [];
  return { asked, port: { async request(action: ActionProposal) { asked.push(action); return answer; } } };
}

interface Call { readonly file: string; readonly args: readonly string[]; readonly options: ProcessOptions }

function fakeRunner(reply: (call: Call) => { code?: number; stdout?: string; truncated?: boolean } = () => ({})) {
  const calls: Call[] = [];
  const run: RunProcess = async (file, args, _signal, options) => {
    const call = { file, args, options };
    calls.push(call);
    const answer = reply(call);
    return { code: answer.code ?? 0, stdout: answer.stdout ?? '', stderr: '', truncated: answer.truncated ?? false };
  };
  return { calls, run };
}

// ---- draft_message ----

function messageSetup(answer: ApprovalDecision) {
  const opened: MessageDraft[] = [];
  const { asked, port } = approvals(answer);
  const registry = new ToolRegistry();
  registerMessageDraftTool(registry, { async open(draft) { opened.push(draft); return { openedIn: 'app', detail: 'opened' }; } }, port);
  return { tool: registry.get('draft_message')!, asked, opened };
}

test('phone numbers need a country code and become digits only', () => {
  assert.equal(normalizePhone('+91 98765-43210'), '919876543210');
  assert.equal(normalizePhone('0091 98765 43210'), '919876543210');
  assert.equal(normalizePhone('+1 (415) 555-0100'), '14155550100');
  assert.equal(normalizePhone('9876543210'), undefined, 'a bare 10-digit number has no country');
  assert.equal(normalizePhone('Riya'), undefined);
  assert.equal(normalizePhone('+91 98765 43210; rm -rf'), undefined);
  assert.equal(normalizePhone('+1234567890123456'), undefined, 'longer than E.164');
});

test('deep links are URL-encoded: spaces, new lines, &, #, Hindi and emoji survive', () => {
  const text = 'Namaste ji 🙏\nKal 4 baje & chai? #plan नमस्ते';
  const url = whatsappUrl({ phone: '919876543210', text });
  assert.ok(url.startsWith('whatsapp://send?phone=919876543210&text='));
  assert.ok(!/[\s#]/u.test(url) && !url.slice(url.indexOf('text=')).includes('&'));
  assert.equal(decodeURIComponent(url.slice(url.indexOf('text=') + 5)), text);
  assert.ok(url.includes('%20') && url.includes('%0A'), 'spaces as %20 (not +) and new lines as %0A');
  assert.equal(whatsappUrl({ text: 'hi' }), 'whatsapp://send?text=hi');
  assert.equal(waMeUrl({ phone: '919876543210', text: 'a b' }), 'https://wa.me/919876543210?text=a%20b');
  assert.equal(slackUrl({}), 'slack://open');
  assert.equal(slackUrl({ team: 'T01ABC' }), 'slack://open?team=T01ABC');
  assert.equal(slackUrl({ team: 'T01ABC', channel: 'C02XYZ' }), 'slack://channel?team=T01ABC&id=C02XYZ');
  assert.equal(slackUrl({ team: 'T01ABC', channel: 'U02XYZ' }), 'slack://user?team=T01ABC&id=U02XYZ');
});

test('draft_message input is checked, and there is no send', () => {
  const { tool } = messageSetup(true);
  const error = (value: unknown) => tool.inputError?.(value);
  assert.equal(error({ app: 'whatsapp', to: '+91 98765 43210', text: 'hi' }), undefined);
  assert.equal(error({ app: 'whatsapp', text: 'hi' }), undefined);
  assert.match(error({ app: 'whatsapp', to: 'Riya', text: 'hi' }) ?? '', /country code/u);
  assert.match(error({ app: 'whatsapp', to: '9876543210', text: 'hi' }) ?? '', /country code/u);
  assert.match(error({ app: 'whatsapp', text: '' }) ?? '', /1–4000/u);
  assert.match(error({ app: 'whatsapp', text: 'x'.repeat(4_001) }) ?? '', /1–4000/u);
  assert.match(error({ app: 'whatsapp', text: 'hi', send: true }) ?? '', /no send/u);
  assert.match(error({ app: 'telegram', text: 'hi' }) ?? '', /whatsapp or slack/u);
  assert.match(error({ app: 'slack', to: '#general', team: 'T01ABC', text: 'hi' }) ?? '', /channel or user id/u);
  assert.match(error({ app: 'slack', to: 'C01ABC', text: 'hi' }) ?? '', /needs team/u);
  assert.match(error({ app: 'slack', team: 'acme', text: 'hi' }) ?? '', /workspace id/u);
  assert.match(error({ app: 'whatsapp', team: 'T01ABC', text: 'hi' }) ?? '', /only for slack/u);
  assert.ok(!/\bsend\b"/u.test(JSON.stringify(tool.parameters.properties)), 'no send argument');
});

test('a draft is approved with recipient and full text first; a refusal opens nothing', async () => {
  const yes = messageSetup(true);
  const done = await yes.tool.run({ app: 'whatsapp', to: '+91 98765 43210', text: 'Kal milte hain' }, signal) as Record<string, unknown>;
  assert.equal(done.status, 'opened');
  assert.equal(done.sent, false);
  assert.equal(yes.asked.length, 1);
  const card = yes.asked[0] as Extract<ActionProposal, { kind: 'system' }>;
  assert.equal(card.kind, 'system');
  assert.equal(card.action, 'message_draft');
  assert.match(card.detail, /\+919876543210/u);
  assert.match(card.detail, /Kal milte hain/u);
  assert.match(card.detail, /not sent; you send it/u);
  assert.deepEqual(yes.opened, [{ app: 'whatsapp', phone: '919876543210', text: 'Kal milte hain' }]);

  const no = messageSetup(false);
  const rejected = await no.tool.run({ app: 'slack', team: 'T01ABC', to: 'C02XYZ', text: 'Standup notes' }, signal) as Record<string, unknown>;
  assert.equal(rejected.status, 'rejected');
  assert.equal(no.opened.length, 0);
  assert.match(describeDraft({ app: 'slack', team: 'T01ABC', channel: 'C02XYZ', text: 'x' }), /clipboard.*C02XYZ.*T01ABC/su);
  // Full control may open a draft (the owner still sends it).
  assert.equal(fullControlAllows(no.asked[0]!), true);
});

test('the Mac side opens the link as one argv item, falls back to wa.me, and puts Slack text on the clipboard', async () => {
  const text = 'hi"; rm -rf ~; echo "';
  const ok = fakeRunner();
  const drafts = new MacMessageDrafts(ok.run);
  const opened = await drafts.open({ app: 'whatsapp', phone: '919876543210', text }, signal);
  assert.equal(opened.openedIn, 'app');
  assert.equal(ok.calls.length, 1);
  assert.equal(ok.calls[0]!.file, '/usr/bin/open');
  assert.deepEqual(ok.calls[0]!.args, [whatsappUrl({ phone: '919876543210', text })]);

  const noApp = fakeRunner(call => ({ code: call.args[0]!.startsWith('whatsapp:') ? 1 : 0 }));
  const fallback = await new MacMessageDrafts(noApp.run).open({ app: 'whatsapp', text: 'hi' }, signal);
  assert.equal(fallback.openedIn, 'browser');
  assert.deepEqual(noApp.calls.map(call => call.args[0]), ['whatsapp://send?text=hi', 'https://wa.me/?text=hi']);

  const slack = fakeRunner();
  const result = await new MacMessageDrafts(slack.run).open({ app: 'slack', team: 'T01ABC', channel: 'C02XYZ', text }, signal);
  assert.equal(result.copied, true);
  assert.equal(slack.calls[0]!.file, '/usr/bin/pbcopy');
  assert.equal(slack.calls[0]!.options.stdin, text, 'the text goes through stdin, never an argument');
  assert.deepEqual(slack.calls[0]!.args, []);
  assert.deepEqual(slack.calls[1]!.args, ['slack://channel?team=T01ABC&id=C02XYZ']);

  const broken = fakeRunner(() => ({ code: 1 }));
  await assert.rejects(new MacMessageDrafts(broken.run).open({ app: 'whatsapp', text: 'hi' }, signal));
});

// ---- open_maps ----

function mapsSetup(answer: ApprovalDecision, memory?: ApprovalMemory) {
  const opened: unknown[] = [];
  const { asked, port } = approvals(answer);
  const registry = new ToolRegistry();
  registerMapsTool(registry, { async open(request) { opened.push(request); } }, port, memory);
  return { tool: registry.get('open_maps')!, asked, opened };
}

test('maps links are encoded and carry the travel mode', () => {
  assert.equal(mapsUrl({ kind: 'directions', from: 'Connaught Place', to: 'India Gate, New Delhi', mode: 'driving' }),
    'maps://?saddr=Connaught%20Place&daddr=India%20Gate%2C%20New%20Delhi&dirflg=d');
  assert.equal(mapsUrl({ kind: 'directions', to: 'A&B', mode: 'walking' }), 'maps://?daddr=A%26B&dirflg=w');
  assert.equal(mapsUrl({ kind: 'directions', to: 'Airport', mode: 'transit' }), 'maps://?daddr=Airport&dirflg=r');
  assert.equal(mapsUrl({ kind: 'search', query: 'chai near Hauz Khas #1' }), 'maps://?q=chai%20near%20Hauz%20Khas%20%231');
});

test('open_maps is approved like opening an app, remembers "always", and a refusal opens nothing', async () => {
  const { tool } = mapsSetup(true);
  const error = (value: unknown) => tool.inputError?.(value);
  assert.match(error({ action: 'directions' }) ?? '', /needs to/u);
  assert.match(error({ action: 'directions', to: 'x', mode: 'flying' }) ?? '', /driving, walking, or transit/u);
  assert.match(error({ action: 'search' }) ?? '', /needs query/u);
  assert.match(error({ action: 'search', query: 'x', to: 'y' }) ?? '', /only for directions/u);
  assert.match(error({ action: 'directions', to: 'a\nb' }) ?? '', /one line/u);
  assert.match(error({ action: 'directions', to: 'x'.repeat(201) }) ?? '', /1–200/u);

  const memory = new ApprovalMemory();
  const always = mapsSetup('always', memory);
  const first = await always.tool.run({ action: 'directions', to: 'India Gate', mode: 'walking' }, signal) as Record<string, unknown>;
  assert.equal(first.status, 'opened');
  const card = always.asked[0] as Extract<ActionProposal, { kind: 'application' }>;
  assert.equal(card.kind, 'application');
  assert.equal(card.application, 'Maps');
  assert.match(card.target ?? '', /walking directions to “India Gate” from your current location/u);
  assert.deepEqual(always.opened[0], { kind: 'directions', to: 'India Gate', mode: 'walking' });
  const second = await always.tool.run({ action: 'search', query: 'petrol pump' }, signal) as Record<string, unknown>;
  assert.equal(second.approval, 'remembered');
  assert.equal(always.asked.length, 1);

  const no = mapsSetup(false);
  const rejected = await no.tool.run({ action: 'search', query: 'chai' }, signal) as Record<string, unknown>;
  assert.equal(rejected.status, 'rejected');
  assert.equal(no.opened.length, 0);

  const ran = fakeRunner();
  await new MacMaps(ran.run).open({ kind: 'search', query: 'a; b' }, signal);
  assert.deepEqual(ran.calls[0]!.args, ['maps://?q=a%3B%20b']);
});

// ---- shortcuts ----

function shortcutsSetup(answer: ApprovalDecision, names: readonly string[] = ['Bedroom Light Off', 'Bedroom Light On', 'Good Night', 'AC 24'], output = '') {
  const ran: string[] = [];
  const { asked, port } = approvals(answer);
  const shortcuts: ShortcutsPort = {
    async list() { return { names, truncated: false }; },
    async run(name) { ran.push(name); return { output, truncated: false }; },
  };
  const registry = new ToolRegistry();
  registerShortcutsTool(registry, shortcuts, port);
  return { tool: registry.get('shortcuts')!, asked, ran };
}

test('listing shortcuts needs no approval and is bounded and filterable', async () => {
  const { tool, asked } = shortcutsSetup(true);
  const all = await tool.run({ action: 'list' }, signal) as { names: string[] };
  assert.equal(all.names.length, 4);
  const lights = await tool.run({ action: 'list', filter: 'LIGHT' }, signal) as { names: string[] };
  assert.deepEqual(lights.names, ['Bedroom Light Off', 'Bedroom Light On']);
  assert.equal(asked.length, 0);
  const many = shortcutsSetup(true, Array.from({ length: MAX_SHORTCUTS + 50 }, (_, index) => `S${index}`));
  const capped = await many.tool.run({ action: 'list' }, signal) as { names: string[]; truncated?: boolean };
  assert.equal(capped.names.length, MAX_SHORTCUTS);
  assert.equal(capped.truncated, true);
});

test('a shortcut runs only by a listed name, after the owner approves; refusal runs nothing', async () => {
  const yes = shortcutsSetup(true, undefined, 'Done. OTP 482913 here\nlight off');
  const done = await yes.tool.run({ action: 'run', name: 'bedroom light off' }, signal) as Record<string, unknown>;
  assert.equal(done.status, 'done');
  assert.equal(done.name, 'Bedroom Light Off', 'a case-only difference resolves to the listed name');
  assert.deepEqual(yes.ran, ['Bedroom Light Off']);
  assert.ok(!String(done.output).includes('482913'), 'secret-looking output lines are hidden');
  const card = yes.asked[0] as Extract<ActionProposal, { kind: 'system' }>;
  assert.equal(card.action, SHORTCUT_RUN_ACTION);
  assert.match(card.detail, /“Bedroom Light Off”/u);

  await assert.rejects(yes.tool.run({ action: 'run', name: 'Unlock Front Door' }, signal), (error: unknown) => error instanceof ToolFailure && error.code === 'not-found');
  assert.equal(yes.ran.length, 1);

  const no = shortcutsSetup(false);
  const rejected = await no.tool.run({ action: 'run', name: 'Good Night' }, signal) as Record<string, unknown>;
  assert.equal(rejected.status, 'rejected');
  assert.equal(no.ran.length, 0);

  const error = (value: unknown) => no.tool.inputError?.(value);
  assert.match(error({ action: 'run' }) ?? '', /needs name/u);
  assert.match(error({ action: 'run', name: '--help' }) ?? '', /needs name/u);
  assert.match(error({ action: 'run', name: 'a\nb' }) ?? '', /needs name/u);
  assert.match(error({ action: 'delete', name: 'x' }) ?? '', /list or run/u);
  assert.equal(matchShortcut(['Light', 'LIGHT'], 'light'), undefined, 'an ambiguous case-only match is refused');
});

test('full control still asks before a shortcut runs; other Mac actions it allows', () => {
  assert.equal(fullControlAllows({ kind: 'system', action: SHORTCUT_RUN_ACTION, detail: 'Run the shortcut “Unlock”' }), false);
  assert.equal(fullControlAllows({ kind: 'system', action: 'volume', detail: 'Set volume to 30' }), true);
  assert.equal(fullControlAllows({ kind: 'application', application: 'Maps', target: 'x' }), true);
});

test('the Mac side runs shortcuts with an argv array after --, and keeps output bounded', async () => {
  const name = 'Lights "$(rm -rf ~)"; off';
  const fake = fakeRunner(call => call.args[0] === 'list'
    ? { stdout: 'Good Night\nAC 24\nHalf a na', truncated: true }
    : { stdout: '  ok  \n' });
  const shortcuts = new MacShortcuts(fake.run);
  const listed = await shortcuts.list(signal);
  assert.deepEqual(listed.names, ['Good Night', 'AC 24'], 'a cut last line is dropped');
  assert.equal(listed.truncated, true);
  const ran = await shortcuts.run(name, signal);
  assert.equal(ran.output, 'ok');
  assert.equal(fake.calls[1]!.file, '/usr/bin/shortcuts');
  assert.deepEqual(fake.calls[1]!.args, ['run', '--', name]);
  assert.equal(fake.calls[1]!.options.maxBytes, MAX_SHORTCUT_OUTPUT);
  const failing = new MacShortcuts(fakeRunner(() => ({ code: 1 })).run);
  await assert.rejects(failing.run('x', signal));
});

test('runProcess passes arguments without a shell and cuts long output', async () => {
  const literal = '$(echo injected); echo two';
  const echoed = await runProcess('/bin/echo', [literal], signal, { timeoutMs: 5_000, maxBytes: 1_000 });
  assert.equal(echoed.code, 0);
  assert.equal(echoed.stdout.trim(), literal);
  const long = await runProcess(process.execPath, ['-e', 'process.stdout.write("x".repeat(50000))'], signal, { timeoutMs: 10_000, maxBytes: 100 });
  assert.equal(long.stdout.length, 100);
  assert.equal(long.truncated, true);
  const piped = await runProcess('/bin/cat', [], signal, { timeoutMs: 5_000, maxBytes: 1_000, stdin: 'from stdin' });
  assert.equal(piped.stdout, 'from stdin');
  const controller = new AbortController();
  const pending = runProcess('/bin/sleep', ['5'], controller.signal, { timeoutMs: 10_000, maxBytes: 100 });
  controller.abort();
  await assert.rejects(pending, /Cancelled/u);
});
