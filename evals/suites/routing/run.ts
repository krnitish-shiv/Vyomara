/**
 * Routing eval (spec §12, §14 padaav 0 gate: >= 95%). For each labelled case
 * (./cases.ts) a real request goes through runRequest in a clean data folder,
 * and its trace (spec §13) says who answered (the door), which path ran
 * (talker or worker) and which desks were called. Graded by ./checks.ts; no judge.
 * Every approval is refused, so nothing in the world changes.
 *
 *   pnpm eval:routing                       # the configured worker and talker
 *   pnpm eval:routing -- --model qwen3:14b
 *   pnpm eval:routing -- --runs 3           # pass^3: a case passes only if every run does
 *   pnpm eval:routing -- --only goa-trip
 *   pnpm eval:routing -- --rules            # door + talker rules only, no model
 *
 * Exit code 1 when the pass rate is below 95%.
 * Results: eval-routing-results.json in the current folder (gitignored).
 */
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readTrace, recentTraces, runRequest } from '../../../src/app/application.ts';
import { loadConfig, validateOllamaModel, type AppConfig } from '../../../src/config/config.ts';
import { ShellCommandRunner } from '../../../src/connectors/shell/runner.ts';
import { FileOperationApprovalManager } from '../../../src/empire/governance/safety/file-operation-approval.ts';
import { createLogger } from '../../../src/diagnostics/logger.ts';
import type { ActionApprovalPort } from '../../../src/tools/actions/index.ts';
import { ROUTING_CASES } from './cases.ts';
import { gradeRules, gradeRun, observedFromTrace, passRate, type ObservedRoute, type Verdict } from './checks.ts';

const GATE = 0.95;

interface Args { readonly runs: number; readonly model?: string; readonly only?: string; readonly rules: boolean }

function parseArgs(argv: readonly string[]): Args {
  const args = argv[0] === '--' ? argv.slice(1) : [...argv];
  let runs = 1;
  let model: string | undefined;
  let only: string | undefined;
  let rules = false;
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    if (flag === '--rules') { rules = true; continue; }
    const value = args[index + 1];
    if (value === undefined) throw new Error(`Missing value for ${flag}`);
    index += 1;
    if (flag === '--runs') runs = Math.max(1, Math.min(10, Number.parseInt(value, 10) || 1));
    else if (flag === '--model') model = validateOllamaModel(value);
    else if (flag === '--only') only = value;
    else throw new Error(`Unknown option ${flag}`);
  }
  return { runs, rules, ...(model ? { model } : {}), ...(only ? { only } : {}) };
}

const PROJECT: Readonly<Record<string, string>> = {
  'package.json': '{\n  "name": "shop",\n  "type": "module",\n  "scripts": { "test": "node --test" }\n}\n',
  'notes.txt': 'Shopping list\n- atta\n',
  'src/api.js': 'export function addItem(cart, item) {\n  return [...cart, item];\n}\n',
};

const options = parseArgs(process.argv.slice(2));
const chosen = ROUTING_CASES.filter(item => !options.only || item.id === options.only);

if (options.rules) {
  const verdicts = chosen.map(gradeRules);
  for (const verdict of verdicts) console.log(`${verdict.pass ? 'PASS' : 'FAIL'}  ${verdict.id}${verdict.pass ? '' : `  — ${verdict.failures.join('; ')}`}`);
  const rate = passRate(verdicts);
  console.log(`\nRouting rules (door + talker): ${(rate * 100).toFixed(1)}% of ${verdicts.length} (gate: ${GATE * 100}%)`);
  if (rate < GATE) process.exitCode = 1;
} else {
  await runWithModel();
}

async function runWithModel(): Promise<void> {
  const base = loadConfig(process.env);
  const model = options.model ?? base.ollamaModel;
  if (base.talkerModel === undefined) console.log('Note: the talker is off (VYOM_TALKER_MODEL=off), so talker cases will fail.');
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'vyomara-routing-')));
  chmodSync(work, 0o700);
  console.log(`Routing eval: worker ${model}, talker ${base.talkerModel ?? 'off'} (runs=${options.runs}, cases=${chosen.length})\n`);
  const results: unknown[] = [];
  const verdicts: Verdict[] = [];
  const failedCases = new Set<string>();
  try {
    for (let run = 1; run <= options.runs; run += 1) {
      if (options.runs > 1) console.log(`— run ${run}/${options.runs}`);
      for (const routingCase of chosen) {
        const folder = join(work, `${routingCase.id}-${run}`);
        const data = join(folder, 'data');
        const root = join(folder, 'shop');
        mkdirSync(data, { recursive: true, mode: 0o700 });
        for (const [path, content] of Object.entries(PROJECT)) {
          mkdirSync(join(root, path, '..'), { recursive: true });
          writeFileSync(join(root, path), content);
        }
        const config: AppConfig = { ...base, ollamaModel: model, dataDirectory: data, filesystemAllowedRoots: [root] };
        // Routing is graded, not the work: every change to the world is refused.
        const files = new FileOperationApprovalManager({
          config,
          moveToTrash: async () => { throw new Error('Deletion is not allowed during evaluation.'); },
          onProposal: proposal => queueMicrotask(() => files.reject(proposal.id)),
        });
        const actions: ActionApprovalPort = { async request() { return false; } };
        const started = Date.now();
        let verdict: Verdict;
        let observed: ObservedRoute | undefined;
        try {
          await runRequest(routingCase.prompt, AbortSignal.timeout(10 * 60_000), config, createLogger(() => {}), {
            persona: routingCase.active,
            fileOperationApproval: files,
            actions: { approval: actions, commandRunner: new ShellCommandRunner() },
          });
          const [latest] = recentTraces(config, 1);
          const stored = latest ? readTrace(config, latest.id) : undefined;
          if (!stored) throw new Error('no trace was written');
          observed = observedFromTrace(stored);
          verdict = gradeRun(routingCase, observed);
        } catch (error) {
          verdict = { id: routingCase.id, pass: false, failures: [`request failed: ${error instanceof Error ? error.message : String(error)}`] };
        }
        const seconds = Math.round((Date.now() - started) / 1000);
        verdicts.push(verdict);
        if (!verdict.pass) failedCases.add(routingCase.id);
        results.push({ run, ...routingCase, observed, ...verdict, seconds });
        const seen = observed ? `${observed.twin}/${observed.path}/${observed.desks.join('+') || 'none'}` : '-';
        console.log(`${verdict.pass ? 'PASS' : 'FAIL'}  ${routingCase.id} #${run}  ${seconds}s  ${seen}${verdict.pass ? '' : `  — ${verdict.failures.join('; ')}`}`);
      }
    }
  } finally {
    const rate = passRate(verdicts);
    console.log(`\nRouting: ${(rate * 100).toFixed(1)}% of ${verdicts.length} runs (gate: ${GATE * 100}%)`);
    console.log(`${chosen.length - failedCases.size}/${chosen.length} cases passed${options.runs > 1 ? ` (pass^${options.runs}: every run)` : ''}`);
    const report = join(process.cwd(), 'eval-routing-results.json');
    writeFileSync(report, `${JSON.stringify({ model, talker: base.talkerModel ?? null, date: new Date().toISOString(), runs: options.runs, passRate: rate, results }, null, 2)}\n`);
    console.log(`Report: ${report}`);
    rmSync(work, { recursive: true, force: true });
    if (rate < GATE || verdicts.length < chosen.length * options.runs) process.exitCode = 1;
  }
}
