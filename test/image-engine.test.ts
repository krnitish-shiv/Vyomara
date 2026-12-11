/** Image engine (spec §9.1–9.2, phase 3): exclusive jobs, mflux arguments, an approved tool that exists only when configured. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadConfig } from '../src/config/config.ts';
import { ExclusiveImageJobs, MfluxImageEngine } from '../src/engines/image.ts';
import { ToolRegistry } from '../src/tools/contracts.ts';
import { registerImageTool } from '../src/tools/image/index.ts';

const signal = new AbortController().signal;

test('image jobs run one at a time, freeing memory before and restoring it after', async () => {
  const events: string[] = [];
  const engine = { name: 'fake', async generate(request: { prompt: string }) { events.push(`start ${request.prompt}`); await new Promise(resolve => setTimeout(resolve, 20)); events.push(`end ${request.prompt}`); } };
  const jobs = new ExclusiveImageJobs(engine, { before: async () => { events.push('unload'); }, after: async () => { events.push('reload'); } });
  await Promise.all(['a', 'b'].map(prompt => jobs.generate({ prompt, width: 1, height: 1, output: '/tmp/x' }, signal)));
  assert.deepEqual(events, ['unload', 'start a', 'end a', 'reload', 'unload', 'start b', 'end b', 'reload']);
});

test('mflux runs as a program with the prompt as one argument', async () => {
  const calls: { file: string; args: readonly string[] }[] = [];
  await new MfluxImageEngine({ run: async (file, args) => { calls.push({ file, args }); } })
    .generate({ prompt: 'a chai cup; rm -rf ~', width: 1024, height: 768, output: '/tmp/out.png' }, signal);
  assert.equal(calls[0]?.file, 'mflux-generate');
  assert.equal(calls[0]?.args[calls[0].args.indexOf('--prompt') + 1], 'a chai cup; rm -rf ~');
  assert.ok(calls[0]?.args.includes('--output') && calls[0].args.includes('/tmp/out.png'));
});

test('make_image asks first, saves under the given folder, and is configured only by VYOM_IMAGE_ENGINE', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-image-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let approve = false;
  const made: string[] = [];
  const registry = new ToolRegistry();
  registerImageTool(registry, { name: 'fake', async generate(request) { made.push(request.output); } }, { async request() { return approve; } }, dir);
  const tool = registry.get('make_image')!;
  assert.equal((await tool.run({ prompt: 'a sunset over Goa' }, signal) as { status: string }).status, 'rejected');
  approve = true;
  const done = await tool.run({ prompt: 'a sunset over Goa', shape: 'landscape' }, signal) as { status: string; path: string };
  assert.equal(done.status, 'done');
  assert.ok(done.path.startsWith(dir) && made[0] === done.path);
  assert.match(tool.inputError?.({ prompt: 'x' }) ?? '', /prompt must describe/u);
  assert.equal(loadConfig({ VYOM_PROVIDER: 'placeholder', VYOM_DATA_DIR: dir }).imageEngine, undefined);
  assert.deepEqual(loadConfig({ VYOM_PROVIDER: 'placeholder', VYOM_DATA_DIR: dir, VYOM_IMAGE_ENGINE: 'mflux' }).imageEngine, { kind: 'mflux', model: 'schnell' });
});
