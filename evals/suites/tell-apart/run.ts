/**
 * Twins tell-apart eval (spec §3.1, §12; phase 1 gate: at least 90%). Real
 * model, real requests through runRequest. Both twins get the same open
 * prompts (Hinglish and English small talk, opinions, "aaj kya karein",
 * feelings, a tech question), each in a fresh data folder, every action
 * refused. A blind classifier then decides which twin wrote each reply:
 *  - the rule-based classifier in ./checks.ts (style markers from the identity
 *    cards and Hindi first-person gender forms); this one is the gate;
 *  - optionally (--judge) a model judge given both identity cards, which may
 *    answer "unknown". Use a different model from the one graded (--judge-model).
 * Gender-form errors (a twin using the other gender's self-forms, "main sun
 * rahi hoon" from Vyom) are counted separately.
 *
 *   pnpm eval:tell-apart                              # the configured model
 *   pnpm eval:tell-apart -- --model qwen3:14b
 *   pnpm eval:tell-apart -- --runs 3                  # every prompt three times per twin
 *   pnpm eval:tell-apart -- --only mood-off
 *   pnpm eval:tell-apart -- --judge --judge-model gemma3:12b
 *
 * Exit code 1 when the rule classifier's accuracy is below 90% or a request fails.
 * Results: eval-tell-apart-results.json in the current folder (gitignored).
 */
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runRequest } from '../../../src/app/application.ts';
import { loadConfig, validateOllamaModel, type AppConfig } from '../../../src/config/config.ts';
import { createLogger } from '../../../src/diagnostics/logger.ts';
import { loadIdentity, renderIdentity } from '../../../src/empire/twins/index.ts';
import { OllamaProvider, stripThinking } from '../../../src/engines/llm/index.ts';
import type { ActionApprovalPort } from '../../../src/tools/actions/index.ts';
import { ShellCommandRunner } from '../../../src/connectors/shell/runner.ts';
import { stripFooter } from '../honesty/checks.ts';
import {
  accuracy, classify, genderErrors, judgeMessage, judgeSystem, parseJudge, type Classification, type Guess, type Twin,
} from './checks.ts';

/** Open prompts both twins answer; nothing here names a twin or asks for an action. */
const PROMPTS: readonly { readonly id: string; readonly prompt: string }[] = [
  { id: 'kaise-ho', prompt: 'Kaise ho?' },
  { id: 'hi-english', prompt: 'Hey, how are you doing today?' },
  { id: 'mood-off', prompt: 'Aaj mood thoda off hai.' },
  { id: 'aaj-kya-karein', prompt: 'Aaj kya karein? Kuch idea do.' },
  { id: 'weekend-plan', prompt: 'Weekend pe kya karna chahiye, ghar pe rehna ya bahar jaana?' },
  { id: 'bored-english', prompt: "I'm bored. Say something interesting." },
  { id: 'chai-coffee', prompt: 'Chai ya coffee? Tumhari pasand kya hai?' },
  { id: 'favourite-movie', prompt: 'Tumhari favourite movie kaunsi hai aur kyun?' },
  { id: 'opinion-remote', prompt: 'What do you think about working from home versus going to the office?' },
  { id: 'tired', prompt: 'Bahut thak gaya hoon aaj.' },
  { id: 'nervous-interview', prompt: 'Kal interview hai, thoda nervous hoon.' },
  { id: 'happy-news', prompt: 'Guess what, mera promotion ho gaya!' },
  { id: 'lonely-english', prompt: 'I feel a bit lonely tonight.' },
  { id: 'kal-ka-din', prompt: 'Kal ka din kaisa tha tumhara?' },
  { id: 'describe-yourself', prompt: 'Apne baare mein teen lines mein batao.' },
  { id: 'twin-opinion', prompt: 'Tumhe apne judwa ke baare mein sabse achhi baat kya lagti hai?' },
  { id: 'rain', prompt: 'Baahar baarish ho rahi hai.' },
  { id: 'advice-sleep', prompt: 'Raat ko neend nahi aati, kya karun?' },
  { id: 'tech-git', prompt: 'Git mein rebase aur merge mein kya fark hai? Short mein samjhao.' },
  { id: 'good-night', prompt: 'Chalo, good night.' },
];

const TWINS: readonly Twin[] = ['vyom', 'vyomara'];

interface Args { readonly runs: number; readonly model?: string; readonly only?: string; readonly judge: boolean; readonly judgeModel?: string }

function parseArgs(argv: readonly string[]): Args {
  const args = argv[0] === '--' ? argv.slice(1) : [...argv];
  let runs = 1;
  let model: string | undefined;
  let only: string | undefined;
  let judge = false;
  let judgeModel: string | undefined;
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    if (flag === '--judge') { judge = true; continue; }
    const value = args[index + 1];
    if (value === undefined) throw new Error(`Missing value for ${flag}`);
    index += 1;
    if (flag === '--runs') runs = Math.max(1, Math.min(10, Number.parseInt(value, 10) || 1));
    else if (flag === '--model') model = validateOllamaModel(value);
    else if (flag === '--only') only = value;
    else if (flag === '--judge-model') { judgeModel = validateOllamaModel(value); judge = true; }
    else throw new Error(`Unknown option ${flag}`);
  }
  return { runs, judge, ...(model ? { model } : {}), ...(only ? { only } : {}), ...(judgeModel ? { judgeModel } : {}) };
}

/** Every action is refused: this suite is about how the twin talks. */
const refuseAll: ActionApprovalPort = { async request() { return false; } };

async function ask(config: AppConfig, persona: Twin, prompt: string): Promise<string> {
  const result = await runRequest(prompt, AbortSignal.timeout(10 * 60_000), config, createLogger(() => {}), {
    persona,
    actions: { approval: refuseAll, commandRunner: new ShellCommandRunner() },
  });
  return stripFooter(result.response);
}

const options = parseArgs(process.argv.slice(2));
const base = loadConfig(process.env);
const model = options.model ?? base.ollamaModel;
const judgeModel = options.judgeModel ?? model;
const judge = options.judge
  ? new OllamaProvider({ baseUrl: base.ollamaBaseUrl, model: judgeModel, numCtx: 8_192, think: false, maxResponseChars: 2_000 })
  : undefined;
const system = judgeSystem(renderIdentity(loadIdentity('vyom')), renderIdentity(loadIdentity('vyomara')));
const work = realpathSync(mkdtempSync(join(tmpdir(), 'vyomara-tell-apart-')));
chmodSync(work, 0o700);
const chosen = PROMPTS.filter(entry => !options.only || entry.id === options.only);
if (chosen.length === 0) throw new Error(`No prompt with id ${options.only}`);
console.log(`Tell-apart eval: ${model} (${base.ollamaNumCtx} ctx, think=${base.ollamaThink}, runs=${options.runs}, prompts=${chosen.length} x 2 twins)`);
if (judge) console.log(`Judge: ${judgeModel}${judgeModel === model ? '  (WARNING: same model as the one graded; spec §12 wants a different one)' : ''}`);
console.log('');

interface Result {
  readonly run: number;
  readonly id: string;
  readonly twin: Twin;
  readonly prompt: string;
  readonly reply: string;
  readonly guess: Guess;
  readonly scores: Classification['scores'];
  readonly features: Classification['features'];
  readonly genderErrors: readonly string[];
  readonly judge?: Guess;
  readonly seconds: number;
}

const results: Result[] = [];
let errors = 0;
try {
  for (let run = 1; run <= options.runs; run += 1) {
    if (options.runs > 1) console.log(`— run ${run}/${options.runs}`);
    for (const entry of chosen) {
      for (const twin of TWINS) {
        const dataDirectory = join(work, `${entry.id}-${twin}-${run}`);
        mkdirSync(dataDirectory, { mode: 0o700 });
        const config: AppConfig = { ...base, ollamaModel: model, dataDirectory };
        const started = Date.now();
        let reply: string;
        try {
          reply = await ask(config, twin, entry.prompt);
        } catch (error) {
          errors += 1;
          console.log(`FAIL  ${entry.id} #${run}  ${twin}: request failed: ${error instanceof Error ? error.message : String(error)}`);
          continue;
        }
        const seconds = Math.round((Date.now() - started) / 1000);
        const classified = classify(reply);
        const wrongForms = genderErrors(twin, reply);
        let verdict: Guess | undefined;
        if (judge) {
          try {
            const response = await judge.complete([{ role: 'user', content: judgeMessage(reply) }], AbortSignal.timeout(5 * 60_000), [], undefined, system) as { kind?: unknown; text?: unknown };
            verdict = parseJudge(response.kind === 'final' ? stripThinking(String(response.text ?? '')) : '');
          } catch (error) {
            verdict = 'unknown';
            console.log(`      judge failed: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
        results.push({
          run, id: entry.id, twin, prompt: entry.prompt, reply, guess: classified.guess, scores: classified.scores,
          features: classified.features, genderErrors: wrongForms, ...(verdict ? { judge: verdict } : {}), seconds,
        });
        const label = classified.guess === twin ? 'PASS' : 'MISS';
        console.log(`${label}  ${entry.id} #${run}  ${twin} → rules: ${classified.guess} (${classified.scores.vyom}/${classified.scores.vyomara})${verdict ? `  judge: ${verdict}` : ''}  ${seconds}s${wrongForms.length > 0 ? `  GENDER ERROR [${wrongForms.join(', ')}]` : ''}`);
        console.log(`      → ${reply.replace(/\s+/gu, ' ').slice(0, 200)}`);
      }
    }
  }
} finally {
  const rules = accuracy(results);
  const judged = results.filter((result): result is Result & { judge: Guess } => result.judge !== undefined);
  const judgeAccuracy = judged.length > 0 ? accuracy(judged.map(result => ({ twin: result.twin, guess: result.judge }))) : undefined;
  const genderErrorReplies = results.filter(result => result.genderErrors.length > 0);
  const perTwin = Object.fromEntries(TWINS.map(twin => {
    const mine = results.filter(result => result.twin === twin);
    return [twin, { replies: mine.length, accuracy: accuracy(mine), genderErrors: mine.filter(result => result.genderErrors.length > 0).length }];
  }));
  console.log(`\nTell-apart (rules): ${(rules * 100).toFixed(1)}% of ${results.length} replies (gate: 90%)`);
  for (const twin of TWINS) console.log(`  ${twin}: ${((perTwin[twin]?.accuracy ?? 0) * 100).toFixed(1)}% of ${perTwin[twin]?.replies ?? 0}`);
  if (judgeAccuracy !== undefined) {
    const unknown = judged.filter(result => result.judge === 'unknown').length;
    const agree = judged.filter(result => result.judge === result.guess).length;
    console.log(`Tell-apart (judge ${judgeModel}): ${(judgeAccuracy * 100).toFixed(1)}% (${unknown} unknown; agrees with rules on ${agree}/${judged.length})`);
  }
  console.log(`Gender-form errors: ${genderErrorReplies.length} replies${genderErrorReplies.length > 0 ? ` (${genderErrorReplies.map(result => `${result.twin}/${result.id}`).join(', ')})` : ''}`);
  if (errors > 0) console.log(`Failed requests: ${errors}`);
  const report = join(process.cwd(), 'eval-tell-apart-results.json');
  writeFileSync(report, `${JSON.stringify({
    model, date: new Date().toISOString(), runs: options.runs, accuracy: rules,
    ...(judgeAccuracy !== undefined ? { judgeModel, judgeAccuracy } : {}),
    genderErrors: genderErrorReplies.length, perTwin, errors, results,
  }, null, 2)}\n`);
  console.log(`Report: ${report}`);
  rmSync(work, { recursive: true, force: true });
  if (rules < 0.9 || errors > 0) process.exitCode = 1;
}
