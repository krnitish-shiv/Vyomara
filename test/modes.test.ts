import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config/config.ts';
import { DEEP_NUM_CTX, modeProfile, switchModels, withMode, type ModeEngine } from '../src/engines/modes.ts';
import { switchMode } from '../src/app/modes.ts';
import { LedgerStore } from '../src/empire/ledger/index.ts';
import { WorkModeService } from '../src/main/services/work-mode.ts';

async function folder(t: TestContext): Promise<string> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'vyomara-modes-')));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function fakeEngine(installed: readonly string[]): ModeEngine & { readonly log: string[] } {
  const log: string[] = [];
  return {
    log,
    installed: async model => installed.includes(model),
    unload: async model => { log.push(`unload ${model}`); },
    load: async (model, numCtx) => { log.push(`load ${model} ${numCtx}`); },
  };
}

test('VYOM_MODE and VYOM_DEEP_MODEL: normal by default, deep on request, the deep tag configurable', () => {
  const plain = loadConfig({ VYOM_DATA_DIR: '/tmp/x' });
  assert.equal(plain.mode, undefined);
  assert.equal(plain.deepModel, 'vyom-deep');
  const deep = loadConfig({ VYOM_DATA_DIR: '/tmp/x', VYOM_MODE: 'deep', VYOM_DEEP_MODEL: 'gemma4:26b' });
  assert.equal(deep.mode, 'deep');
  assert.equal(deep.deepModel, 'gemma4:26b');
  assert.throws(() => loadConfig({ VYOM_DATA_DIR: '/tmp/x', VYOM_MODE: 'turbo' }), /VYOM_MODE/u);
  assert.throws(() => loadConfig({ VYOM_DATA_DIR: '/tmp/x', VYOM_DEEP_MODEL: 'bad model' }));
});

test('withMode keeps normal mode exactly as today and turns Deep work into the deep model, 16k, no talker', () => {
  const config = loadConfig({ VYOM_DATA_DIR: '/tmp/x' });
  assert.equal(withMode(config), config, 'normal mode is the same object: nothing changes');
  assert.equal(withMode({ ...config, mode: 'normal' }).ollamaModel, config.ollamaModel);
  const deep = withMode({ ...config, mode: 'deep' });
  assert.equal(deep.ollamaModel, 'vyom-deep');
  assert.equal(deep.ollamaNumCtx, DEEP_NUM_CTX);
  assert.equal(deep.talkerModel, undefined);
  assert.equal(withMode(deep), deep, 'idempotent');
  assert.equal(modeProfile(config, 'normal').talker, true);
  assert.equal(modeProfile(config, 'deep').label, 'Deep work');
});

test('a switch to Deep work unloads the worker and talker and loads exactly one model', async () => {
  const config = loadConfig({ VYOM_DATA_DIR: '/tmp/x' });
  const engine = fakeEngine(['vyom-deep', 'qwen3:14b']);
  const result = await switchModels(config, 'normal', 'deep', engine);
  assert.equal(result.ok, true);
  assert.deepEqual(engine.log, [`unload qwen3:14b`, `unload ${config.talkerModel}`, `load vyom-deep ${DEEP_NUM_CTX}`]);
  assert.equal(engine.log.filter(line => line.startsWith('load')).length, 1, 'one load per switch');
  const back = fakeEngine(['vyom-deep', 'qwen3:14b']);
  assert.equal((await switchModels(config, 'deep', 'normal', back)).ok, true);
  assert.deepEqual(back.log, ['unload vyom-deep', `load qwen3:14b ${config.ollamaNumCtx}`]);
});

test('a missing deep model refuses the switch and unloads nothing (deny path)', async () => {
  const config = loadConfig({ VYOM_DATA_DIR: '/tmp/x' });
  const engine = fakeEngine(['qwen3:14b']);
  const result = await switchModels(config, 'normal', 'deep', engine);
  assert.deepEqual(result, { ok: false, reason: 'not-installed', model: 'vyom-deep' });
  assert.deepEqual(engine.log, []);
});

test('every switch is recorded in the ledger, refused ones too', async t => {
  const dir = await folder(t);
  const config = loadConfig({ VYOM_DATA_DIR: dir });
  assert.equal((await switchMode(config, 'normal', 'deep', 'vyom', fakeEngine(['vyom-deep']))).ok, true);
  assert.equal((await switchMode(config, 'deep', 'normal', 'vyom', fakeEngine([]))).ok, false);
  const store = new LedgerStore(dir);
  try {
    const tasks = store.recent();
    assert.equal(tasks.length, 2);
    const ok = tasks.find(task => task.request === 'Mode: Deep work');
    assert.equal(ok?.state, 'completed');
    assert.deepEqual(store.events(ok?.id ?? '').map(event => event.kind), ['mode.switched']);
    const refused = tasks.find(task => task.request === 'Mode: Voice + work');
    assert.equal(refused?.state, 'failed');
    assert.ok(store.events(refused?.id ?? '').some(event => event.kind === 'mode.switch_failed'));
  } finally {
    store.close();
  }
});

test('the work mode persists like other settings (mode.json, 600), and a broken file means normal', async t => {
  const dir = await folder(t);
  const path = join(dir, 'mode.json');
  const service = new WorkModeService(path);
  await service.load();
  assert.equal(service.mode, 'normal');
  await service.save('deep');
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { mode: 'deep' });
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  const again = new WorkModeService(path);
  await again.load();
  assert.equal(again.mode, 'deep');
  const view = again.view(loadConfig({ VYOM_DATA_DIR: dir }));
  assert.equal(view.label, 'Deep work');
  assert.equal(view.model, 'vyom-deep');
  assert.equal(view.contextTokens, DEEP_NUM_CTX);
  await writeFile(path, '{not json');
  const broken = new WorkModeService(path);
  await broken.load('normal');
  assert.equal(broken.mode, 'normal');
  // VYOM_MODE is the default only before the owner ever switched.
  const fresh = new WorkModeService(join(dir, 'none.json'));
  await fresh.load('deep');
  assert.equal(fresh.mode, 'deep');
});
