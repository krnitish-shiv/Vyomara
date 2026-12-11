/** Screen understanding (phase 3): approved, on-device OCR, the picture deleted, secret-looking lines hidden. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { MacSystemControl } from '../src/connectors/mac/system-control.ts';
import type { ActionProposal } from '../src/tools/actions/index.ts';
import { ToolRegistry } from '../src/tools/contracts.ts';
import { hideSecretLines, registerSystemTool } from '../src/tools/system/index.ts';

const signal = new AbortController().signal;
const FIXTURE = join(import.meta.dirname, 'fixtures', 'screen-text.png');

test('read_screen asks first, and hides lines that look like a password or key', async () => {
  const asked: ActionProposal[] = [];
  const registry = new ToolRegistry();
  registerSystemTool(
    registry,
    { async perform() { return { detail: 'Screen text', text: 'npm ERR! missing script\npassword: hunter2-very-secret\nok' }; } },
    { async request(action) { asked.push(action); return true; } },
  );
  const result = await registry.get('mac_control')!.run({ action: 'read_screen' }, signal) as Record<string, unknown>;
  assert.equal(asked[0]?.kind, 'system');
  assert.match(String((asked[0] as { detail?: string }).detail), /picture is deleted at once/u);
  assert.equal(result.text, 'npm ERR! missing script\n[hidden: looks like a password or key]\nok');
  assert.equal(hideSecretLines('just text'), 'just text');
});

test('on this Mac: Vision reads the screenshot and the picture is deleted', { skip: process.platform !== 'darwin' }, async () => {
  let shot = '';
  const control = new MacSystemControl((file, args, wait) => {
    if (file === '/usr/sbin/screencapture') {
      shot = String(args.at(-1));
      copyFileSync(FIXTURE, shot);
      return Promise.resolve('');
    }
    return new Promise((resolve, reject) => {
      const child = execFile(file, [...args], { timeout: 20_000 }, (error, stdout, stderr) => (error ? reject(new Error(stderr || error.message)) : resolve(stdout)));
      wait.addEventListener('abort', () => child.kill(), { once: true });
    });
  });
  const result = await control.perform({ kind: 'read_screen' }, signal);
  assert.match(result.text ?? '', /TypeError: cart is undefined/u);
  assert.ok(shot !== '' && !existsSync(shot) && !existsSync(dirname(shot)), 'the screenshot and its folder are gone');
});
