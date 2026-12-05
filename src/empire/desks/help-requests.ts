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
 */
import { randomUUID } from 'node:crypto';
import type { ToolActivity } from '../../agent/index.ts';
import { DESKS, deskFor, isDeskId, type DeskCard } from './registry.ts';
import type { DeskRunKind } from './run.ts';
import { parseDeskReport, type DeskHelpRequest, type DeskReport } from './report.ts';

export const MAX_HELP_REQUESTS_PER_TASK = 2;

export interface HelpDeps {
  /** Runs a desk and returns its raw final reply. `helper` runs get no memory view. */
  readonly run: (desk: DeskCard, task: string, signal: AbortSignal, kind: DeskRunKind, helper: boolean) => Promise<string>;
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

/** Runs a desk and, when it asks, one hop of help. Never recursive; at most 2 helpers and 1 resume. */
export async function runWithHelp(deskId: string, task: string, signal: AbortSignal, deps: HelpDeps): Promise<DeskOutcome> {
  const desk = deskFor(deskId);
  if (!desk) throw new Error(`Unknown desk: ${deskId}`);
  if (desk.engine !== undefined) throw new Error(`Desk ${deskId} runs on its own engine; use its runner.`);
  const first = parseDeskReport(await deps.run(desk, task, signal, 'first', false));
  if (first.status !== 'needs_help' || first.help_requests.length === 0) return { report: first, help: [] };

  const help: HelpRecord[] = [];
  const answers: string[] = [];
  for (const request of first.help_requests) {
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
  if (answers.length === 0) return { report: withUnmet(first, help), help };

  signal.throwIfAborted();
  const resumed = parseDeskReport(await deps.run(desk, `${task}\n\n${answers.join('\n\n')}`, signal, 'final', false));
  // The resumed run had its one hop; any further need goes back to the twin to replan.
  return { report: withUnmet(resumed, help), help };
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
    report = parseDeskReport(await deps.run(to, text, signal, 'final', true));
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
