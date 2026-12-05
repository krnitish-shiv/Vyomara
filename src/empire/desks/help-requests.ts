/**
 * The help-request protocol (spec §6.5), scheduled by code, one hop:
 *
 * 1. Run the desk. If its report says `needs_help`, check each request: at
 *    most two helpers per task, a known target desk (the `desk_hint` is mapped
 *    loosely), never the requesting desk itself.
 * 2. Run each helper on the request text alone: no memory view, no
 *    transcript. A helper cannot ask for help; if it tries, its answer counts
 *    as failed and the twin replans.
 * 3. Resume the requesting desk once with its task plus the helpers'
 *    summaries. The resumed run cannot ask again.
 *
 * Every hop is a ledger note (`desk.help_requested`, `desk.help_done`) and a
 * line in the activity drawer ("Vishwa ne Khoj se madad maangi").
 *
 * 4. A desk with `verify: true` (Vishwa) that changed files gets the
 *    clean-context verifier on its final run (spec §10.3). On `fail` the desk
 *    is resumed once with the reasons, then checked again; the verdict rides
 *    in the report (`verification`, confidence low unless it passed) and in
 *    the ledger (`verify.done`).
 */
import { randomUUID } from 'node:crypto';
import { EMPTY_WORK, mergeWork, type ToolActivity, type Verdict, type VerifierInput, type WorkEvidence } from '../../agent/index.ts';
import { DESKS, deskFor, isDeskId, type DeskCard } from './registry.ts';
import type { DeskRunKind, DeskRunResult } from './run.ts';
import { parseDeskReport, stripInstructions, type DeskHelpRequest, type DeskReport } from './report.ts';

export const MAX_HELP_REQUESTS_PER_TASK = 2;

export interface HelpDeps {
  /**
   * Runs a desk and returns its raw final reply, or the reply with its work
   * (`runDeskWork`) so the verifier can check it. `helper` runs get no memory view.
   */
  readonly run: (desk: DeskCard, task: string, signal: AbortSignal, kind: DeskRunKind, helper: boolean) => Promise<string | DeskRunResult>;
  /** The clean-context verifier (`runVerifier`); without it no desk is verified. */
  readonly verify?: (input: VerifierInput, signal: AbortSignal) => Promise<Verdict>;
  /** Ledger notes (`TaskLedger.note`). */
  readonly note?: (kind: string, payload: Readonly<Record<string, unknown>>) => void;
  /** Activity drawer lines. */
  readonly onActivity?: (activity: ToolActivity) => void;
}

export interface HelpRecord {
  readonly to: string;
  readonly need: string;
  /** The helper's report status, or `skipped` when the request was not routed. */
  readonly status: DeskReport['status'] | 'skipped';
  readonly reason?: string;
}

export interface DeskOutcome {
  readonly report: DeskReport;
  readonly help: readonly HelpRecord[];
}

/** A desk named loosely by a model ("Khoj", " khoj desk", "lipi") → a desk card. */
export function resolveDeskHint(hint: string | undefined): DeskCard | undefined {
  if (hint === undefined) return undefined;
  const key = hint.trim().toLowerCase().replace(/\s+desk$/u, '').replace(/[^a-z-]/gu, '');
  // Engine-backed desks (Badal, the cloud helper) are never help targets: a desk's
  // request may carry what it read locally, and only a twin may choose the cloud.
  if (isDeskId(key)) {
    const desk = deskFor(key);
    return desk?.engine === undefined ? desk : undefined;
  }
  return DESKS.find(desk => desk.formerly?.includes(key));
}

/** Runs a desk and, when it asks, one hop of help; then the verifier when the desk has one. Never recursive. */
export async function runWithHelp(deskId: string, task: string, signal: AbortSignal, deps: HelpDeps): Promise<DeskOutcome> {
  const desk = deskFor(deskId);
  if (!desk) throw new Error(`Unknown desk: ${deskId}`);
  if (desk.engine !== undefined) throw new Error(`Desk ${deskId} runs on its own engine; use its runner.`);
  const run = async (runTask: string, kind: DeskRunKind): Promise<{ report: DeskReport; work: WorkEvidence }> => {
    const result = asResult(await deps.run(desk, runTask, signal, kind, false));
    return { report: parseDeskReport(result.reply), work: result.work };
  };
  const first = await run(task, 'first');
  if (first.report.status !== 'needs_help' || first.report.help_requests.length === 0) {
    return { report: await verified(desk, task, task, first.report, first.work, [], signal, deps), help: [] };
  }

  const help: HelpRecord[] = [];
  const answers: string[] = [];
  for (const request of first.report.help_requests) {
    signal.throwIfAborted();
    if (answers.length >= MAX_HELP_REQUESTS_PER_TASK) {
      help.push(skipped(request, `at most ${MAX_HELP_REQUESTS_PER_TASK} help requests per task`));
      continue;
    }
    const target = resolveDeskHint(request.desk_hint);
    if (!target) {
      help.push(skipped(request, request.desk_hint ? `no desk called ${request.desk_hint}` : 'no desk named'));
      continue;
    }
    if (target.id === desk.id) {
      help.push(skipped(request, 'a desk cannot ask itself for help'));
      continue;
    }
    const answer = await askHelper(desk, target, request, signal, deps);
    help.push({ to: target.id, need: request.need, status: answer.status });
    answers.push(`Help from ${target.name} (${answer.status}): ${answer.summary}`);
  }
  if (answers.length === 0) return { report: await verified(desk, task, task, first.report, first.work, help, signal, deps), help };

  signal.throwIfAborted();
  const withHelp = `${task}\n\n${answers.join('\n\n')}`;
  const resumed = await run(withHelp, 'final');
  // The resumed run had its one hop; any further need goes back to the twin to replan.
  return { report: await verified(desk, task, withHelp, resumed.report, mergeWork(first.work, resumed.work), help, signal, deps), help };
}

function asResult(value: string | DeskRunResult): DeskRunResult {
  return typeof value === 'string' ? { reply: value, work: EMPTY_WORK } : value;
}

/**
 * The verifier step: only for a desk with `verify`, a verifier, and file
 * changes. A `fail` resumes the desk once (`resumeTask` + the reasons; it
 * cannot ask for help) and checks again. Unmet help becomes open questions.
 */
async function verified(
  desk: DeskCard,
  task: string,
  resumeTask: string,
  report: DeskReport,
  work: WorkEvidence,
  help: readonly HelpRecord[],
  signal: AbortSignal,
  deps: HelpDeps,
): Promise<DeskReport> {
  const verify = deps.verify;
  if (!desk.verify || !verify || work.changes.length === 0 || report.status === 'needs_help') return withUnmet(report, help);
  let verdict = await check(desk, { task, work }, 1, signal, verify, deps);
  if (verdict.verdict === 'fail') {
    signal.throwIfAborted();
    const retry = asResult(await deps.run(desk, `${resumeTask}\n\n${reviewNote(verdict)}`, signal, 'final', false));
    report = parseDeskReport(retry.reply);
    const all = mergeWork(work, retry.work);
    verdict = await check(desk, { task, work: all }, 2, signal, verify, deps);
  }
  return withVerdict(withUnmet(report, help), verdict);
}

async function check(desk: DeskCard, input: VerifierInput, attempt: number, signal: AbortSignal, verify: NonNullable<HelpDeps['verify']>, deps: HelpDeps): Promise<Verdict> {
  const id = `verify-${randomUUID()}`;
  const label = `${desk.name} ka kaam jaancha`;
  deps.onActivity?.({ id, toolId: 'desk_verify', label, status: 'running' });
  let verdict: Verdict;
  try {
    verdict = clean(await verify(input, signal));
  } catch (error) {
    if (signal.aborted) {
      deps.onActivity?.({ id, toolId: 'desk_verify', label, status: 'failed' });
      throw error;
    }
    verdict = { verdict: 'unsure', reasons: ['The verifier could not run.'], missing: [] };
  }
  deps.note?.('verify.done', { desk: desk.id, verdict: verdict.verdict, attempt });
  deps.onActivity?.({ id, toolId: 'desk_verify', label, status: verdict.verdict === 'fail' ? 'failed' : 'done', detail: verdict.verdict });
  return verdict;
}

/** The verdict is model output: instruction-like sentences are dropped before a desk or twin sees it. */
function clean(verdict: Verdict): Verdict {
  const lines = (list: readonly string[]) => list.map(stripInstructions).filter(line => line !== '');
  return { verdict: verdict.verdict, reasons: lines(verdict.reasons), missing: lines(verdict.missing) };
}

function reviewNote(verdict: Verdict): string {
  const reasons = verdict.reasons.map(reason => `- ${reason}`).join('\n') || '- (no reason given)';
  const missing = verdict.missing.length > 0 ? `\nMissing:\n${verdict.missing.map(item => `- ${item}`).join('\n')}` : '';
  return `A reviewer checked your change and it does not pass yet:\n${reasons}${missing}\nFix this (read the files again first), run the checks, and report.`;
}

function withVerdict(report: DeskReport, verdict: Verdict): DeskReport {
  if (verdict.verdict === 'pass') return { ...report, verification: verdict };
  const note = verdict.verdict === 'fail'
    ? `Verifier: the change does not pass yet${verdict.reasons[0] ? ` (${verdict.reasons[0]})` : ''}.`
    : `Verifier: could not confirm the change works${verdict.reasons[0] ? ` (${verdict.reasons[0]})` : ''}.`;
  return { ...report, confidence: 'low', verification: verdict, open_questions: [note, ...report.open_questions].slice(0, 8) };
}

async function askHelper(from: DeskCard, to: DeskCard, request: DeskHelpRequest, signal: AbortSignal, deps: HelpDeps): Promise<DeskReport> {
  const id = `help-${randomUUID()}`;
  const label = `${from.name} ne ${to.name} se madad maangi`;
  deps.note?.('desk.help_requested', { from: from.id, to: to.id, need: request.need });
  deps.onActivity?.({ id, toolId: 'desk_help', label, status: 'running', detail: request.need });
  // Only the request travels: no memory view, no transcript, no requester context.
  const text = request.why ? `${request.need}\n\nWhy it is needed: ${request.why}` : request.need;
  let report: DeskReport;
  try {
    report = parseDeskReport(asResult(await deps.run(to, text, signal, 'final', true)).reply);
  } catch (error) {
    deps.note?.('desk.help_done', { from: from.id, to: to.id, status: 'failed' });
    deps.onActivity?.({ id, toolId: 'desk_help', label, status: 'failed' });
    throw error;
  }
  if (report.status === 'needs_help') {
    // Helpers cannot ask for help (one hop): the twin replans instead.
    report = { ...report, status: 'failed', help_requests: [], summary: `${to.name} needed help too, so this part goes back to the twin. ${report.summary}` };
  }
  deps.note?.('desk.help_done', { from: from.id, to: to.id, status: report.status });
  deps.onActivity?.({ id, toolId: 'desk_help', label, status: report.status === 'failed' ? 'failed' : 'done' });
  return report;
}

function skipped(request: DeskHelpRequest, reason: string): HelpRecord {
  return { to: request.desk_hint ?? '', need: request.need, status: 'skipped', reason };
}

/** Requests the code did not route, and any the resumed desk still has, become open questions for the twin. */
function withUnmet(report: DeskReport, help: readonly HelpRecord[]): DeskReport {
  const unmet = [
    ...help.filter(record => record.status === 'skipped').map(record => `Unrouted help request (${record.reason}): ${record.need}`),
    ...report.help_requests.map(request => `Still needs: ${request.need}`),
  ];
  if (unmet.length === 0) return report;
  return { ...report, help_requests: [], open_questions: [...report.open_questions, ...unmet].slice(0, 8) };
}
