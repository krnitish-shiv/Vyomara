/** The scheduler's jobs (app/background-jobs.ts): model steps off by default, deterministic night, drift report. */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { backgroundJobs } from '../src/app/background-jobs.ts';
import { withTwinState } from '../src/app/twin-state.ts';
import { loadConfig, type AppConfig } from '../src/config/config.ts';
import type { ModelProvider } from '../src/engines/llm/index.ts';
import { diaryFor } from '../src/renderer/src/features/memory/yaad-khana.ts';
import { MemoryItemStore } from '../src/storage/memory-items.ts';

const signal = new AbortController().signal;

function setup(t: { after: (fn: () => void) => void }, env: Record<string, string> = {}): { config: AppConfig; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'vyomara-jobs-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { config: loadConfig({ VYOM_DATA_DIR: dir, ...env }), dir };
}

function seed(dir: string): void {
  const store = new MemoryItemStore(dir);
  store.add({ kind: 'fact', owner: 'shared', subject: 'user', visibility: 'household', heardBy: ['vyom'], source: 'user_said', importance: 6, text: 'Owner finished the tax filing today' });
  store.close();
}

function scripted(reply: string): ModelProvider & { calls: number } {
  const provider = {
    id: 'scripted',
    calls: 0,
    async complete() {
      provider.calls += 1;
      return { kind: 'final', text: reply };
    },
  };
  return provider;
}

const job = (jobs: ReturnType<typeof backgroundJobs>, id: string) => jobs.find(candidate => candidate.id === id)!;

test('VYOM_NIGHTLY_MODEL is off by default; the night is deterministic and never calls a model', async t => {
  const { config, dir } = setup(t);
  assert.equal(config.nightlyModel, undefined);
  seed(dir);
  const provider = scripted('never used');
  const jobs = backgroundJobs({ config: () => config, provider: () => provider });
  assert.deepEqual(jobs.map(entry => entry.id), ['nightly-life', 'reflection-threshold', 'weekly-forget', 'weekly-summaries', 'weekly-drift', 'knowledge-index', 'file-index']);
  const now = new Date(Date.now() + 1_000);
  assert.equal(await job(jobs, 'nightly-life').run(signal, { now, dueAt: now }), 'done');
  assert.equal(await job(jobs, 'reflection-threshold').run(signal, { now, dueAt: now }), 'skipped');
  assert.equal(await job(jobs, 'file-index').run(signal, { now, dueAt: now }), 'skipped', 'the file index is off without VYOM_KNOWLEDGE_FOLDERS');
  assert.equal(provider.calls, 0);

  const store = new MemoryItemStore(dir);
  t.after(() => store.close());
  const items = store.all();
  assert.equal(items.filter(item => item.kind === 'diary').length, 2, 'one diary entry per twin');
  assert.equal(items.filter(item => item.kind === 'fiction').length, 4, 'two invented events per twin');
  assert.equal(items.filter(item => item.kind === 'reflection').length, 0, 'no reflection without the model');
  const listed = items.map(item => ({
    id: item.id, text: item.text, createdAt: item.learnedAt, subject: item.subject, heardBy: item.heardBy, source: item.source,
    pinned: item.pinned, visibleTo: [], kind: item.kind,
    ...(item.visibility === 'private' && item.owner !== 'shared' ? { vault: item.owner } : {}),
  }));
  assert.equal(diaryFor('vyomara', listed).length, 1);
});

test('with VYOM_NIGHTLY_MODEL=on the scripted model writes the diary prose', async t => {
  const { config, dir } = setup(t, { VYOM_NIGHTLY_MODEL: 'on' });
  assert.equal(config.nightlyModel, true);
  seed(dir);
  const provider = scripted('Aaj ka din shaant tha. Tax ka kaam khatam hua, achha laga.');
  const jobs = backgroundJobs({ config: () => config, provider: () => provider });
  // A second later: the day's window ends before `now`, and the seed must not land in the same millisecond.
  const now = new Date(Date.now() + 1_000);
  await job(jobs, 'nightly-life').run(signal, { now, dueAt: now });
  assert.ok(provider.calls >= 2);
  const store = new MemoryItemStore(dir);
  t.after(() => store.close());
  const diaries = store.all().filter(item => item.kind === 'diary');
  assert.ok(diaries.some(item => item.text.startsWith('Aaj ka din shaant tha')));
});

test('the weekly drift job writes a report; weekly forget has nothing to do on a fresh store', async t => {
  const { config, dir } = setup(t);
  const jobs = backgroundJobs({ config: () => config, twinDataFolder: dir });
  const now = new Date();
  assert.equal(await job(jobs, 'weekly-drift').run(signal, { now, dueAt: now }), 'done');
  assert.ok(existsSync(join(dir, 'drift')) && readdirSync(join(dir, 'drift')).length === 1);
  assert.equal(await job(jobs, 'weekly-forget').run(signal, { now, dueAt: now }), 'skipped');
  await assert.rejects(backgroundJobs({ config: () => undefined })[0]!.run(signal, { now, dueAt: now }), /configuration/u);
});

test('a night that learns something moves that twin’s mood (learned_something)', async t => {
  const { config, dir } = setup(t, { VYOM_NIGHTLY_MODEL: 'on' });
  seed(dir);
  // Reflection gets JSON insights citing the first memory it is shown; the diary gets prose.
  const provider = {
    id: 'scripted',
    async complete(messages: readonly { content: string }[]) {
      const id = /\[([0-9a-f-]{36})\]/u.exec(messages[0]?.content ?? '')?.[1];
      return id && (messages[0]?.content ?? '').startsWith('Memories (data):')
        ? { kind: 'final', text: JSON.stringify({ insights: [{ text: 'The owner gets tax work done early', evidence: [id], importance: 5 }] }) }
        : { kind: 'final', text: 'Aaj ka din shaant tha.' };
    },
  } as unknown as ModelProvider;
  const jobs = backgroundJobs({ config: () => config, provider: () => provider });
  const now = new Date(Date.now() + 1_000);
  await job(jobs, 'nightly-life').run(signal, { now, dueAt: now });
  const recent = withTwinState(dir, ({ mood }) => mood.view('vyom').recent);
  assert.ok(recent.some(entry => entry.event === 'learned_something'), JSON.stringify(recent));
});
