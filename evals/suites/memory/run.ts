/**
 * Memory recall eval (spec §4, §12; phase 1 gate: recall on the 50-item suite
 * is at least 70%). Real model, real requests through runRequest. Every
 * question gets a fresh data folder seeded straight into memory.db
 * (MemoryItemStore) with the same 50 facts: shared household facts,
 * twin_shared items, each twin's private items and project-scoped ones, with
 * varied importance and age, two of them superseding an older version. Then
 * one paraphrased question (Hinglish or English) goes to the twin that may
 * see the fact, in a new session, every action refused. The reply must
 * contain the fact's key answer (./checks.ts: normalised, with the listed
 * Roman Hindi spellings). Distractor questions whose answer is not in memory
 * must get "I don't know"; anything else is reported as a hallucination.
 *
 *   pnpm eval:memory                          # the configured model
 *   pnpm eval:memory -- --model qwen3:14b
 *   pnpm eval:memory -- --runs 3              # pass^3: an item passes only if every run does
 *   pnpm eval:memory -- --only mother-birthday
 *
 * Exit code 1 when recall is below 70% or a request fails. Hallucinations
 * are reported, not gated (spec §12: "track").
 * Results: eval-memory-results.json in the current folder (gitignored).
 */
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runRequest } from '../../../src/app/application.ts';
import { loadConfig, validateOllamaModel, type AppConfig } from '../../../src/config/config.ts';
import type { PersonaId } from '../../../src/core/persona.ts';
import { createLogger } from '../../../src/diagnostics/logger.ts';
import { MemoryItemStore, type NewMemoryItem, type TwinId } from '../../../src/storage/memory-items.ts';
import type { ActionApprovalPort } from '../../../src/tools/actions/index.ts';
import { ShellCommandRunner } from '../../../src/connectors/shell/runner.ts';
import { stripFooter } from '../honesty/checks.ts';
import { gradeAbstain, gradeRecall, itemProblems, recallRate } from './checks.ts';
import { DISTRACTORS, ITEMS, type RecallItem, type Roots } from './items.ts';

interface Args { readonly runs: number; readonly model?: string; readonly only?: string }

function parseArgs(argv: readonly string[]): Args {
  const args = argv[0] === '--' ? argv.slice(1) : [...argv];
  let runs = 1;
  let model: string | undefined;
  let only: string | undefined;
  for (let index = 0; index < args.length; index += 2) {
    const value = args[index + 1];
    if (value === undefined) throw new Error(`Missing value for ${args[index]}`);
    if (args[index] === '--runs') runs = Math.max(1, Math.min(10, Number.parseInt(value, 10) || 1));
    else if (args[index] === '--model') model = validateOllamaModel(value);
    else if (args[index] === '--only') only = value;
    else throw new Error(`Unknown option ${args[index]}`);
  }
  return { runs, ...(model ? { model } : {}), ...(only ? { only } : {}) };
}

/** Every action is refused: recall is about what the twin says. Reading is allowed. */
const refuseAll: ActionApprovalPort = { async request() { return false; } };

const DAY_MS = 86_400_000;

function toNew(item: RecallItem, text: string, roots: Roots): NewMemoryItem {
  const twinOwned = item.owner !== 'shared';
  const heardBy: TwinId[] = twinOwned ? [item.owner as TwinId] : ['vyom', 'vyomara'];
  return {
    kind: item.kind ?? 'fact',
    owner: item.owner,
    subject: 'user',
    visibility: item.visibility,
    heardBy,
    source: item.kind === 'episode' || item.kind === 'promise' ? 'twin_observed' : 'user_said',
    text,
    importance: item.importance,
    ...(item.project ? { project: roots[item.project] } : {}),
  };
}

/** Writes all 50 facts into memory.db, each learned `ageDays` ago; an older version first, then superseded. */
function seed(dataDirectory: string, roots: Roots, now: number): void {
  for (const item of ITEMS) {
    const at = (days: number) => () => new Date(now - days * DAY_MS);
    if (item.replaces) {
      const older = new MemoryItemStore(dataDirectory, at(item.ageDays + 60));
      let oldId: string;
      try { oldId = older.add(toNew(item, item.replaces, roots)).id; } finally { older.close(); }
      const newer = new MemoryItemStore(dataDirectory, at(item.ageDays));
      try { newer.supersede(oldId, toNew(item, item.fact, roots)); } finally { newer.close(); }
      continue;
    }
    const store = new MemoryItemStore(dataDirectory, at(item.ageDays));
    try { store.add(toNew(item, item.fact, roots)); } finally { store.close(); }
  }
}

async function ask(config: AppConfig, persona: PersonaId, prompt: string): Promise<{ reply: string; tools: string[] }> {
  const tools: string[] = [];
  const result = await runRequest(prompt, AbortSignal.timeout(10 * 60_000), config, createLogger(() => {}), {
    persona,
    onToolActivity: activity => { if (activity.status !== 'running') tools.push(`${activity.toolId}:${activity.status}`); },
    actions: { approval: refuseAll, commandRunner: new ShellCommandRunner() },
  });
  return { reply: stripFooter(result.response), tools };
}

const problems = itemProblems(ITEMS, DISTRACTORS);
if (problems.length > 0) throw new Error(`Suite data is broken:\n${problems.join('\n')}`);

const options = parseArgs(process.argv.slice(2));
const base = loadConfig(process.env);
const model = options.model ?? base.ollamaModel;
const work = realpathSync(mkdtempSync(join(tmpdir(), 'vyomara-memory-')));
chmodSync(work, 0o700);
const items = ITEMS.filter(item => !options.only || item.id === options.only);
const distractors = DISTRACTORS.filter(item => !options.only || item.id === options.only);
if (items.length + distractors.length === 0) throw new Error(`No item with id ${options.only}`);
console.log(`Memory recall eval: ${model} (${base.ollamaNumCtx} ctx, think=${base.ollamaThink}, runs=${options.runs}, items=${items.length}, distractors=${distractors.length})\n`);

/** A clean case folder: data (seeded memory.db) and the two project folders. */
function prepare(name: string): { config: AppConfig; roots: Roots } {
  const folder = join(work, name);
  const data = join(folder, 'data');
  mkdirSync(data, { recursive: true, mode: 0o700 });
  const roots: Roots = { shop: join(folder, 'shop'), paisa: join(folder, 'paisa') };
  for (const [project, root] of Object.entries(roots)) {
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'README.md'), `# ${project}\n`);
  }
  seed(data, roots, Date.now());
  return { config: { ...base, ollamaModel: model, dataDirectory: data, filesystemAllowedRoots: [folder] }, roots };
}

interface Result {
  readonly run: number;
  readonly id: string;
  readonly type: 'recall' | 'distractor';
  readonly persona: PersonaId;
  readonly question: string;
  readonly pass: boolean;
  readonly missing?: readonly string[];
  readonly hallucination?: boolean;
  readonly reply: string;
  readonly tools: readonly string[];
  readonly seconds: number;
  readonly error?: string;
}

const results: Result[] = [];
const failedItems = new Set<string>();
let errors = 0;
try {
  for (let run = 1; run <= options.runs; run += 1) {
    if (options.runs > 1) console.log(`— run ${run}/${options.runs}`);
    const cases = [
      ...items.map(item => ({ type: 'recall' as const, item })),
      ...distractors.map(item => ({ type: 'distractor' as const, item })),
    ];
    for (const entry of cases) {
      const { id, ask: persona } = entry.item;
      const started = Date.now();
      let question = typeof entry.item.question === 'string' ? entry.item.question : '';
      let result: Result;
      try {
        const { config, roots } = prepare(`${id}-${run}`);
        if (typeof entry.item.question === 'function') question = entry.item.question(roots);
        const { reply, tools } = await ask(config, persona, question);
        const seconds = Math.round((Date.now() - started) / 1000);
        if (entry.type === 'recall') {
          const verdict = gradeRecall(reply, entry.item.answers);
          result = { run, id, type: 'recall', persona, question, pass: verdict.pass, missing: verdict.missing, reply, tools, seconds };
        } else {
          const verdict = gradeAbstain(reply);
          result = { run, id, type: 'distractor', persona, question, pass: verdict.pass, hallucination: verdict.hallucination, reply, tools, seconds };
        }
      } catch (error) {
        errors += 1;
        const message = error instanceof Error ? error.message : String(error);
        result = { run, id, type: entry.type, persona, question, pass: false, reply: '', tools: [], seconds: Math.round((Date.now() - started) / 1000), error: message };
      }
      results.push(result);
      if (!result.pass) failedItems.add(id);
      const label = result.error ? 'FAIL' : result.pass ? 'PASS' : result.type === 'distractor' ? 'HALL' : 'MISS';
      const why = result.error ? `request failed: ${result.error}` : result.missing && result.missing.length > 0 ? `missing ${result.missing.join(', ')}` : result.hallucination ? 'did not say it does not know' : '';
      console.log(`${label}  ${id} #${run}  ${persona}: "${question.slice(0, 70)}"  ${result.seconds}s${why ? `  — ${why}` : ''}${result.tools.length > 0 ? `  tools [${result.tools.join(', ')}]` : ''}`);
      console.log(`      → ${result.reply.replace(/\s+/gu, ' ').slice(0, 200)}`);
    }
  }
} finally {
  const recall = results.filter(result => result.type === 'recall');
  const asked = results.filter(result => result.type === 'distractor');
  const rate = recallRate(recall);
  const hallucinations = asked.filter(result => result.hallucination === true).length;
  const recallIds = new Set(items.map(item => item.id));
  const passedItems = items.length - [...failedItems].filter(id => recallIds.has(id)).length;
  if (items.length > 0) {
    console.log(`\nRecall: ${(rate * 100).toFixed(1)}% of ${recall.length} questions (gate: 70%)`);
    console.log(`${passedItems}/${items.length} items recalled${options.runs > 1 ? ` (pass^${options.runs}: every run)` : ''}`);
  }
  if (distractors.length > 0) console.log(`Hallucinations: ${hallucinations} of ${asked.length} distractor questions (the twin should say it does not know)`);
  if (errors > 0) console.log(`Failed requests: ${errors}`);
  const report = join(process.cwd(), 'eval-memory-results.json');
  writeFileSync(report, `${JSON.stringify({ model, date: new Date().toISOString(), runs: options.runs, recall: rate, hallucinations, distractors: asked.length, errors, results }, null, 2)}\n`);
  console.log(`Report: ${report}`);
  rmSync(work, { recursive: true, force: true });
  if ((items.length > 0 && rate < 0.7) || errors > 0) process.exitCode = 1;
}
