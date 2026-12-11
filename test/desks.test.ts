import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { loadConfig } from '../src/config/config.ts';
import {
  checkDeskCard, DESK_ROSTER, deskCatalog, deskFor, deskHelper, deskIds, deskName, deskRoster, DESKS, ENGINE_DESKS, isDeskId, loadSkill, resolveDeskHint, skillSummary,
} from '../src/empire/desks/index.ts';
import type { ActionToolPorts } from '../src/tools/actions/index.ts';
import { createDefaultToolRegistry } from '../src/tools/default-tools.ts';

const DATA = resolve(import.meta.dirname, '..', 'data', 'desks');

test('the registry loads all ten desks from data/desks, in spec order', () => {
  assert.deepEqual(deskIds, ['vishwa', 'khoj', 'sandesh', 'samay', 'kosh', 'griha', 'yatra', 'guru', 'kala', 'kavach']);
  assert.deepEqual(DESKS.map(desk => desk.number), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const engineIds = ENGINE_DESKS.map(desk => desk.id);
  const folders = readdirSync(DATA).filter(name => existsSync(join(DATA, name, 'desk.json')) && !engineIds.includes(name));
  for (const id of deskIds) assert.ok(folders.includes(id), `${id} has a folder`);
  // Folders not in the registry are the scaffold for later padaav: they must say so.
  for (const id of folders.filter(name => !(deskIds as readonly string[]).includes(name))) {
    const card = JSON.parse(readFileSync(join(DATA, id, 'desk.json'), 'utf8')) as { status?: string; delegable?: boolean };
    assert.equal(card.status, 'planned', `${id} is a planned desk`);
    assert.equal(card.delegable, false, `${id} is not delegable yet`);
  }
  assert.equal(folders.length, 10, 'all ten desks of the empire have a folder');
  for (const desk of DESKS) {
    assert.ok(isDeskId(desk.id));
    assert.equal(deskName(desk.id), desk.name);
    assert.deepEqual(deskHelper(desk.id), { name: desk.name, gender: desk.gender });
    assert.ok(desk.brief.startsWith(`You are ${desk.name}, `), desk.id);
    assert.match(desk.brief, /You work for the assistant who handed you this task/u, `${desk.id} keeps the report paragraph`);
    assert.ok(desk.brief.length <= 1_200, `${desk.id} brief stays within about 250 tokens`);
  }
  assert.equal(deskName('lipi'), undefined);
  assert.ok(!isDeskId('__proto__'));
});

test('Badal is an engine-backed desk outside the ten, on the roster only when the cloud helper is on', () => {
  assert.deepEqual(ENGINE_DESKS.map(desk => desk.id), ['badal']);
  const badal = deskFor('badal');
  assert.equal(badal?.engine, 'cloud');
  assert.equal(badal?.number, undefined);
  assert.ok(badal?.brief.startsWith('You are Badal, '));
  assert.match(badal?.brief ?? '', /You work for the assistant who handed you this task/u);
  assert.ok(!(deskIds as readonly string[]).includes('badal'));
  // Off: exactly the old roster object, so the delegate text and system prompt are unchanged.
  assert.equal(deskRoster(false), DESK_ROSTER);
  assert.deepEqual(deskRoster(true).map(entry => entry.id), ['khoj', 'yatra', 'kavach', 'sandesh', 'samay', 'griha', 'kosh', 'guru', 'kala', 'vishwa', 'badal']);
  assert.equal(deskRoster(true), deskRoster(true));
  assert.ok(Object.isFrozen(deskRoster(true)));
  // Desks can never route a help request to the cloud.
  assert.equal(resolveDeskHint('badal'), undefined);
  for (const skill of badal?.skills ?? []) assert.ok(skillSummary('badal', skill).startsWith(`${skill} — `));
  assert.throws(() => checkDeskCard({ ...badal, number: 11 }), /no number/u);
  assert.throws(() => checkDeskCard({ ...badal, engine: 'mars' }), /engine/u);
});

test('every desk tool exists in the default tool registry', () => {
  const config = loadConfig({ VYOM_PROVIDER: 'placeholder', VYOM_ALLOWED_ROOTS: '["/tmp"]', VYOM_DATA_DIR: '/tmp/vyomara-test-unused' });
  const ports = {
    approval: { request: async () => true },
    commandRunner: { run: async () => ({}) },
    launcher: { openApplication: async () => {}, openUrl: async () => {} },
    web: { searchHost: undefined, fetch: async () => ({}), search: async () => [], fetchRaw: async () => '' },
    browser: { perform: async () => ({}) },
    system: {},
    planner: { perform: async () => ({ detail: '' }) },
    mail: { perform: async () => ({ detail: '' }) },
    macApps: { perform: async () => ({ detail: '' }) },
    messages: { open: async () => ({ detail: '', openedIn: 'app' }) },
    maps: { open: async () => {} },
    shortcuts: { list: async () => ({ names: [], truncated: false }), run: async () => ({ output: '', truncated: false }) },
    usage: { usage: () => [] },
  } as unknown as ActionToolPorts;
  const ids = new Set(createDefaultToolRegistry(config, {
    includeFilesystemTools: true,
    actions: ports,
    fileOperationApproval: { request: async () => true } as never,
    fileKnowledge: { search: async () => ({ hits: [], indexedFiles: 0, byMeaning: false }) },
  }).modelTools().map(tool => tool.id));
  for (const desk of [...DESKS, ...ENGINE_DESKS]) {
    for (const tool of desk.tools) assert.ok(ids.has(tool), `${desk.id}: ${tool} is not a registered tool`);
  }
});

test('the delegate roster keeps the old team order, with sandesh in lipi\'s place, the padaav 2 desks, then vishwa', () => {
  assert.deepEqual(DESK_ROSTER.map(entry => entry.id), ['khoj', 'yatra', 'kavach', 'sandesh', 'samay', 'griha', 'kosh', 'guru', 'kala', 'vishwa']);
  assert.equal(deskFor('vishwa')?.verify, true, 'Engineering changes get the verifier');
  assert.ok(DESKS.filter(desk => desk.id !== 'vishwa').every(desk => desk.verify !== true), 'only Engineering is verified today');
  assert.throws(() => checkDeskCard({ ...deskFor('vishwa'), verify: 'yes' }), /verify/u);
  assert.deepEqual(DESK_ROSTER.find(entry => entry.id === 'sandesh')?.formerly, ['lipi']);
  assert.ok(Object.isFrozen(DESK_ROSTER));
});

test('the catalog is one stable line per desk', () => {
  const catalog = deskCatalog();
  assert.equal(catalog.length, DESKS.length);
  assert.deepEqual(deskCatalog(), catalog);
  assert.ok(catalog.every(line => !line.includes('\n')));
  assert.equal(catalog[0], `Vishwa (vishwa, Engineering): ${deskFor('vishwa')?.when}. Skills: coder, debugger, tester, reviewer, devops, architect.`);
});

test('skills load on demand, and every listed skill has a SKILL.md', () => {
  for (const desk of DESKS) {
    assert.ok(desk.skills.length >= 2, desk.id);
    for (const skill of desk.skills) {
      assert.ok(existsSync(join(DATA, desk.id, 'skills', skill, 'SKILL.md')), `${desk.id}/${skill}`);
      const body = loadSkill(desk.id, skill);
      assert.match(body.split('\n')[0] ?? '', new RegExp(`^# ${skill} — \\S`, 'u'), `${desk.id}/${skill} starts with "# name — description"`);
      assert.ok(skillSummary(desk.id, skill).startsWith(`${skill} — `));
    }
  }
  assert.throws(() => loadSkill('khoj', 'coder'), /no skill/u);
  assert.throws(() => loadSkill('nobody', 'web'), /Unknown desk/u);
});

test('a malformed desk card is refused with the reason', () => {
  const good = { ...deskFor('khoj') };
  assert.doesNotThrow(() => checkDeskCard(good));
  assert.throws(() => checkDeskCard({ ...good, gender: 'other' }), /gender/u);
  assert.throws(() => checkDeskCard({ ...good, tools: [...(good.tools ?? []), 'delegate'] }), /cannot delegate/u);
  assert.throws(() => checkDeskCard({ ...good, brief: 'x'.repeat(2_000) }), /brief/u);
  assert.throws(() => checkDeskCard({ ...good, when: 'two\nlines' }), /one line/u);
  assert.throws(() => checkDeskCard({ ...good, skills: ['Web Search'] }), /skills/u);
});
