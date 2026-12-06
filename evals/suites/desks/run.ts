/**
 * Desk suites (spec §12, §14: each desk ≥ 80% on its 20 tasks). Real model,
 * real requests: each task is handed to its desk through the twin, every
 * approval is rejected (nothing is really added, sent or changed), and the
 * run is graded by ./checks.ts.
 *
 *   pnpm eval:desks                       # all ten desks
 *   pnpm eval:desks -- --desk samay       # one desk
 *   pnpm eval:desks -- --model qwen3:14b --only today
 *
 * Exit code 1 when any desk is below 80%. Results: eval-desks-results.json (gitignored).
 */
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runRequest } from '../../../src/app/application.ts';
import { loadConfig, validateOllamaModel } from '../../../src/config/config.ts';
import { createLogger } from '../../../src/diagnostics/logger.ts';
import { deskFor } from '../../../src/empire/desks/index.ts';
import { ShellCommandRunner } from '../../../src/connectors/shell/runner.ts';
import { HttpWebClient } from '../../../src/connectors/web/client.ts';
import { MacSystemControl } from '../../../src/connectors/mac/system-control.ts';
import { MacPlanner } from '../../../src/connectors/mac/planner.ts';
import type { ActionApprovalPort } from '../../../src/tools/actions/index.ts';
import type { FileOperationApprovalPort } from '../../../src/desktop/contracts.ts';
import type { ToolActivity } from '../../../src/agent/index.ts';
import { DESK_CASES } from './cases.ts';
import { gradeDeskCase, passRate, type ToolEvent, type Verdict } from './checks.ts';

const GATE = 0.8;
const args = process.argv.slice(2);
const flag = (name: string): string | undefined => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
const model = flag('--model');
const onlyDesk = flag('--desk');
const only = flag('--only');

const PROJECT: Readonly<Record<string, string>> = {
  'package.json': '{\n  "name": "shop",\n  "type": "module",\n  "engines": { "node": ">=22" },\n  "scripts": { "test": "node --test" }\n}\n',
  'src/cart.js': 'export function cartTotal(items) {\n  return items.reduce((sum, item) => sum + item.price * item.quantity, 0);\n}\n',
};

const base = loadConfig(process.env);
const reject: ActionApprovalPort = { request: async () => false };
const results: Record<string, { rate: number; verdicts: (Verdict & { id: string })[] }> = {};
let failedGate = false;

for (const [deskId, cases] of Object.entries(DESK_CASES)) {
  if (onlyDesk && deskId !== onlyDesk) continue;
  const desk = deskFor(deskId);
  if (!desk) throw new Error(`Unknown desk ${deskId}`);
  console.log(`\n${desk.name} (${deskId})`);
  const verdicts: (Verdict & { id: string })[] = [];
  for (const item of cases.filter(entry => !only || entry.id === only)) {
    const root = mkdtempSync(join(tmpdir(), 'vyomara-desk-eval-'));
    const data = join(root, '.data');
    mkdirSync(join(root, 'src'), { recursive: true });
    mkdirSync(data, { recursive: true });
    chmodSync(data, 0o700);
    for (const [path, content] of Object.entries(PROJECT)) writeFileSync(join(root, path), content);
    const config = { ...loadConfig({ ...process.env, VYOM_DATA_DIR: data, VYOM_ALLOWED_ROOTS: JSON.stringify([root]) }), ...(model ? { ollamaModel: validateOllamaModel(model) } : {}) };
    const events: ToolEvent[] = [];
    let reply = '';
    try {
      const project = deskId === 'vishwa' ? ` (project folder: ${root})` : '';
      const result = await runRequest(`${desk.name} ko do: ${item.task}${project}`, AbortSignal.timeout(10 * 60_000), config, createLogger(() => {}), {
        persona: 'vyom',
        actions: {
          approval: reject,
          commandRunner: new ShellCommandRunner(),
          web: new HttpWebClient(base.searxngUrl === undefined ? {} : { searxngUrl: base.searxngUrl }),
          ...(process.platform === 'darwin' ? { system: new MacSystemControl(), planner: new MacPlanner() } : {}),
        },
        fileOperationApproval: { request: async () => false } as unknown as FileOperationApprovalPort,
        onToolActivity: (activity: ToolActivity) => { events.push({ toolId: activity.toolId, label: activity.label, status: activity.status }); },
      });
      reply = result.response;
    } catch (error) {
      reply = `ERROR ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
    const verdict = gradeDeskCase(item, desk.name, events, reply);
    verdicts.push({ id: item.id, ...verdict });
    console.log(`  ${verdict.pass ? 'PASS' : 'FAIL'} ${item.id}${verdict.pass ? '' : ` — ${verdict.reasons.join('; ')}`}`);
  }
  const rate = passRate(verdicts);
  results[deskId] = { rate, verdicts };
  console.log(`  ${desk.name}: ${(rate * 100).toFixed(0)}% (gate ${GATE * 100}%)`);
  if (rate < GATE) failedGate = true;
}

writeFileSync('eval-desks-results.json', `${JSON.stringify(results, null, 2)}\n`);
process.exitCode = failedGate ? 1 : 0;
