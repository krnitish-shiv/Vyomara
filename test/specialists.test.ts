import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSystemPrompt } from '../src/agent/prompt/system-prompt.ts';
import { isPersonaId, PERSONAS, personaFor } from '../src/core/persona.ts';
import { DESK_ROSTER, deskFor, isDeskId } from '../src/empire/desks/index.ts';
import { parseFrontAppName, parseIdleSeconds, UsageSampler } from '../src/connectors/mac/usage-sampler.ts';
import { SqliteStore } from '../src/storage/sqlite-store.ts';
import { ToolRegistry } from '../src/tools/contracts.ts';
import { registerUtilityTools } from '../src/tools/utility/index.ts';
import type { ActionToolPorts } from '../src/tools/actions/index.ts';

const environment = { date: '2026-11-15', osRelease: 'test', home: '/Users/test', projectFolders: [] } as unknown as Parameters<typeof buildSystemPrompt>[0];

test('only the twins are personas; the specialists are the inner team', () => {
  assert.deepEqual(Object.keys(PERSONAS), ['vyom', 'vyomara']);
  for (const id of ['vishwa', 'kavach', 'yatra', 'khoj', 'sandesh']) {
    assert.ok(!isPersonaId(id), `${id} is not user-facing`);
    assert.ok(isDeskId(id));
    const desk = deskFor(id);
    assert.ok(desk && desk.brief.length > 100);
    assert.ok(desk.tools.length > 0);
    assert.ok(!desk.tools.includes('delegate'), 'desks cannot delegate further');
  }
  assert.ok(!isPersonaId('toString'));
  assert.ok(!isDeskId('constructor'));
  assert.ok(!isDeskId('lipi'), 'lipi is now the sandesh desk');
  assert.equal(personaFor(undefined).id, 'vyom');
});

test('the twin knows their twin and the user\'s character reaches the turn context', async () => {
  const { buildTurnContext } = await import('../src/agent/prompt/system-prompt.ts');
  const vyom = buildTurnContext(environment, { persona: 'vyom' });
  assert.match(vyom, /You are Vyom \(male/);
  assert.match(vyom, /Your twin is Vyomara/);
  const withCharacter = buildTurnContext(environment, { persona: 'vyomara', character: 'Call me boss. Short answers.' });
  assert.match(withCharacter, /Your twin is Vyom\b/);
  assert.match(withCharacter, /Your character, set by the user[\s\S]*Call me boss/);
  assert.doesNotMatch(vyom, /Your character, set by the user/);
  const system = buildSystemPrompt(environment, [], { persona: 'vyom', character: 'Call me boss.' });
  assert.match(system, /Vyom \(male\) and Vyomara \(female\)/);
  assert.doesNotMatch(system, /Call me boss/, 'the character stays out of the cached system prompt');
  assert.doesNotMatch(system, /inner team/, 'no team guidance without the delegate tool');
  const delegateTool = [{ id: 'delegate', description: 'd', parameters: { type: 'object' as const, properties: {}, additionalProperties: false as const } }];
  const withTeam = buildSystemPrompt(environment, delegateTool, { persona: 'vyom', team: DESK_ROSTER });
  assert.match(withTeam, /inner team[\s\S]*Khoj \(khoj\)[\s\S]*Sandesh \(sandesh\)[\s\S]*Vishwa \(vishwa\) for a larger coding job/);
  assert.match(withTeam, /do small coding work \(a fix or change in one or two files\) yourself/u, 'small coding stays with the twin');
});

test('the usage sampler parses macOS probes and nudges once per threshold', () => {
  assert.equal(parseIdleSeconds('    | |     "HIDIdleTime" = 28728330250'), 28.72833025);
  assert.equal(parseIdleSeconds('no match'), undefined);
  assert.equal(parseFrontAppName('"LSDisplayName"="Code"'), 'Code');
  assert.equal(parseFrontAppName(''), undefined);

  const recorded: string[] = [];
  const nudges: number[] = [];
  const sampler = new UsageSampler({
    record: sample => recorded.push(`${sample.app}:${sample.seconds}`),
    nudge: seconds => nudges.push(seconds),
    nudgeAfterSeconds: 60,
  });
  sampler.apply(5, 'Code');
  sampler.apply(5, 'Code');
  assert.deepEqual(recorded, ['Code:30', 'Code:30']);
  assert.deepEqual(nudges, [60]);
  sampler.apply(130, undefined); // short idle: sitting continues, nothing recorded
  assert.equal(sampler.sittingSeconds, 60);
  sampler.apply(5, 'Safari');
  sampler.apply(5, 'Safari');
  assert.deepEqual(nudges, [60, 120]); // nudges again only after another full threshold
  sampler.apply(400, undefined); // a real break resets the sitting
  assert.equal(sampler.sittingSeconds, 0);
});

test('app usage accumulates per day and app in the local database', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'vyomara-usage-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new SqliteStore(root);
  t.after(() => store.close());
  store.addAppUsage('2026-11-15', 'Code', 30);
  store.addAppUsage('2026-11-15', 'Code', 30);
  store.addAppUsage('2026-11-14', 'Chrome', 90);
  assert.deepEqual(store.appUsageSince('2026-11-15'), [{ day: '2026-11-15', app: 'Code', seconds: 60 }]);
  assert.equal(store.appUsageSince('2026-11-01').length, 2);
  assert.throws(() => store.addAppUsage('yesterday', 'Code', 30), /invalid/u);
  assert.throws(() => store.addAppUsage('2026-11-15', 'Code', -1), /invalid/u);
});

test('screen_time sums the recorded days and is registered only with a usage port', async () => {
  const usage = {
    usageSince: () => [
      { day: '2026-11-15', app: 'Code', seconds: 3_600 },
      { day: '2026-11-14', app: 'Code', seconds: 600 },
      { day: '2026-11-15', app: 'Chrome', seconds: 300 },
    ],
  };
  const registry = new ToolRegistry();
  registerUtilityTools(registry, { approval: { request: async () => true }, usage } as unknown as ActionToolPorts);
  const tool = registry.get('screen_time');
  assert.ok(tool);
  const result = await tool.run({ days: '7' }, AbortSignal.timeout(1_000)) as { total: string; apps: readonly { app: string; minutes: number }[] };
  assert.equal(result.total, '1h 15m');
  assert.deepEqual(result.apps[0], { app: 'Code', minutes: 70 });
  assert.equal(tool.inputError?.({ days: '0' }), 'days must be a whole number from 1 to 30.');

  const bare = new ToolRegistry();
  registerUtilityTools(bare, { approval: { request: async () => true } } as unknown as ActionToolPorts);
  assert.equal(bare.get('screen_time'), undefined);
});

test('the spoken-request note keeps replies in Roman letters for every voice', async () => {
  const { spokenRequestNote } = await import('../src/agent/prompt/system-prompt.ts');
  // The owner reads Roman Hinglish: replies are never written in Devanagari, whatever the voice.
  for (const note of [spokenRequestNote('vyom', { devanagariVoice: true }), spokenRequestNote('vyomara')]) {
    assert.match(note, /Never write Devanagari/);
    assert.match(note, /Hinglish written in Roman letters/);
    assert.doesNotMatch(note, /Chrome/, 'no action example a weak model could copy into its reply');
  }
});
