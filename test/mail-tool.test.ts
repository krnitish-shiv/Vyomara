/** mail (desk 3 Sandesh): inbox and reading free, drafts approved and opened for the owner, no send anywhere; the connector never splices model text into scripts. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { MacMail } from '../src/connectors/mac/mail.ts';
import type { MailAction } from '../src/core/mail.ts';
import type { ActionProposal } from '../src/tools/actions/index.ts';
import { ToolFailure, ToolRegistry } from '../src/tools/contracts.ts';
import { actionFor, describeMailAction, MAX_BODY_CHARS, registerMailTool } from '../src/tools/mail/index.ts';

const signal = new AbortController().signal;

function setup(approve: boolean, body = 'Hi,\nYour OTP is 482913.\nThanks') {
  const asked: ActionProposal[] = [];
  const performed: MailAction[] = [];
  const registry = new ToolRegistry();
  registerMailTool(
    registry,
    {
      async perform(action) {
        performed.push(action);
        if (action.kind === 'inbox') return { detail: '1 message.', messages: [{ id: 7, from: 'Bank <alerts@bank.in>', subject: 'Your OTP is 482913', date: '2026-12-06T09:00', unread: true }] };
        if (action.kind === 'read') return { detail: 'ok', message: { id: 7, from: 'Bank', subject: 'Hello', date: '2026-12-06T09:00', unread: false, body } };
        return { detail: 'opened' };
      },
    },
    { async request(action) { asked.push(action); return approve; } },
  );
  return { tool: registry.get('mail')!, asked, performed };
}

test('the inbox and one message are read without approval; secret-looking lines are hidden', async () => {
  const { tool, asked } = setup(true);
  const inbox = await tool.run({ action: 'inbox', limit: 5 }, signal) as { status: string; messages: { subject: string; body?: string }[] };
  assert.equal(inbox.status, 'done');
  assert.equal(inbox.messages.length, 1);
  assert.ok(!inbox.messages[0]!.subject.includes('482913'));
  assert.equal(inbox.messages[0]!.body, undefined, 'the inbox list carries no bodies');
  const read = await tool.run({ action: 'read', id: 7 }, signal) as { message: { body: string } };
  assert.ok(!read.message.body.includes('482913'));
  assert.match(read.message.body, /^Hi,\n\[hidden/u);
  assert.equal(asked.length, 0);
});

test('long bodies are cut to about 8k characters', async () => {
  const { tool } = setup(true, 'a'.repeat(MAX_BODY_CHARS + 500));
  const read = await tool.run({ action: 'read', id: 7 }, signal) as { message: { body: string; truncated?: boolean } };
  assert.equal(read.message.body.length, MAX_BODY_CHARS);
  assert.equal(read.message.truncated, true);
});

test('a draft is shown and approved first, and a rejected draft is never created', async () => {
  const yes = setup(true);
  const done = await yes.tool.run({ action: 'draft', to: 'riya@example.com, dev@example.org', subject: 'Kal ki meeting', body: 'Namaste Riya,\nKal 4 baje milte hain.' }, signal) as Record<string, unknown>;
  assert.equal(done.status, 'done');
  assert.equal(done.sent, false);
  assert.equal(yes.asked.length, 1);
  assert.equal(yes.asked[0]!.kind, 'system');
  assert.match((yes.asked[0] as { detail: string }).detail, /not sent; you send it\) to riya@example\.com, dev@example\.org/u);
  assert.deepEqual(yes.performed.at(-1), { kind: 'draft', to: ['riya@example.com', 'dev@example.org'], subject: 'Kal ki meeting', body: 'Namaste Riya,\nKal 4 baje milte hain.' });
  const no = setup(false);
  const rejected = await no.tool.run({ action: 'draft', to: 'riya@example.com', subject: 'x', body: 'y' }, signal) as Record<string, unknown>;
  assert.equal(rejected.status, 'rejected');
  assert.equal(no.performed.length, 0);
});

test('there is no send action, and input is checked', () => {
  const { tool } = setup(true);
  const error = (value: unknown) => tool.inputError?.(value);
  assert.match(error({ action: 'send', to: 'a@b.co', subject: 's', body: 'b' }) ?? '', /no send/u);
  assert.match(error({ action: 'draft', to: 'a@b.co', subject: 's', body: 'b', send: true }) ?? '', /no send/u);
  assert.match(error({ action: 'draft', to: 'Riya <riya@example.com>', subject: 's', body: 'b' }) ?? '', /plain email address/u);
  assert.match(error({ action: 'draft', to: 'a@b.co', subject: 'one\nBcc: x@y.z', body: 'b' }) ?? '', /one line/u);
  assert.match(error({ action: 'inbox', limit: 50 }) ?? '', /limit must be/u);
  assert.match(error({ action: 'read' }) ?? '', /needs id/u);
  assert.equal(error({ action: 'inbox', unread_only: true }), undefined);
  assert.deepEqual(actionFor({ action: 'inbox' }), { kind: 'inbox', limit: 10, unreadOnly: false });
  assert.equal(describeMailAction({ kind: 'read', id: 3 }), 'Read mail message 3');
  assert.ok(!/\bsend\b/u.test(JSON.stringify(tool.parameters)), 'the schema offers no send');
});

test('the Mac connector passes the request as one JSON argument, never inside the script, and no script sends', async () => {
  const calls: { script: string; args: readonly string[] }[] = [];
  const mail = new MacMail(async (script, args) => {
    calls.push({ script, args });
    if (script.includes('OutgoingMessage')) return '{"opened":true}';
    if (script.includes('content()')) return 'null';
    return '[{"id":1,"from":"a@b.co","subject":"Hi","date":"2026-12-06T08:00","unread":true}]';
  });
  const subject = '"); Application("Mail").outgoingMessages[0].send(); ("';
  const drafted = await mail.perform({ kind: 'draft', to: ['a@b.co'], subject, body: 'hello' }, signal);
  assert.match(drafted.detail, /not sent/u);
  assert.ok(!calls[0]!.script.includes(subject), 'model text never enters the script');
  assert.deepEqual(JSON.parse(calls[0]!.args[0]!), { kind: 'draft', to: ['a@b.co'], subject, body: 'hello' });
  const inbox = await mail.perform({ kind: 'inbox', limit: 5, unreadOnly: false }, signal);
  assert.equal(inbox.messages?.length, 1);
  const missing = await mail.perform({ kind: 'read', id: 99 }, signal);
  assert.equal(missing.message, undefined);
  for (const { script } of calls) assert.ok(!/\.send\s*\(/u.test(script), 'no Mail script ever sends');
  const broken = new MacMail(async () => 'not json');
  await assert.rejects(broken.perform({ kind: 'inbox', limit: 1, unreadOnly: false }, signal), (error: unknown) => error instanceof Error && !(error instanceof ToolFailure));
});
