/**
 * Run a desk on a standalone task, in its own context, and return its report
 * (was runTeamMember). The desk keeps the twin's system prompt and tool list,
 * so the cached prefix holds; its brief comes in the first message and its
 * tool whitelist is enforced by the agent loop. Effects still ask the owner.
 */
import { collectWork, runAgent, stripAppFooters, type AgentOptions, type WorkEvidence } from '../../agent/index.ts';
import { Session } from '../../session/session.ts';
import { ResourceGovernor, type GovernorNote } from '../governance/resources.ts';
import { deskBudget } from '../ledger/budget.ts';
import type { DeskCard } from './registry.ts';
import { DESK_FINAL_REPORT_BRIEF, DESK_REPORT_BRIEF } from './report.ts';

export type DeskRunOptions = Pick<AgentOptions, 'provider' | 'tools' | 'config' | 'logger' | 'persona' | 'character' | 'environment' | 'onToolActivity' | 'memory' | 'team'> & {
  /** Ledger notes from the desk run's Resources governor (budget hits, loop stops). */
  readonly budgetNote?: GovernorNote;
};

/**
 * `first` runs may ask another desk for help in their report; `final` runs
 * (a helper, or a desk resumed with help) may not. Either way the report
 * format rides in the first message, never in the cached system prompt.
 */
export type DeskRunKind = 'first' | 'final';

/** A desk's final reply and what it did: approved file changes and checks run (for the verifier). */
export interface DeskRunResult {
  readonly reply: string;
  readonly work: WorkEvidence;
}

export async function runDesk(desk: DeskCard, task: string, signal: AbortSignal, options: DeskRunOptions, kind: DeskRunKind = 'first'): Promise<string> {
  return (await runDeskWork(desk, task, signal, options, kind)).reply;
}

/** `runDesk`, keeping the run's evidence (its session's tool calls and results). */
export async function runDeskWork(desk: DeskCard, task: string, signal: AbortSignal, options: DeskRunOptions, kind: DeskRunKind = 'first'): Promise<DeskRunResult> {
  const session = new Session();
  // Spec §7.3: 15 tool calls per desk run (a card's `budgets.toolCalls` may change it), loops stopped.
  const budget = deskBudget(options.config.maxToolCalls, undefined, desk.budgets?.toolCalls);
  const config = { ...options.config, maxAgentIterations: Math.min(options.config.maxAgentIterations, 20), maxToolCalls: budget.toolCalls };
  const governor = new ResourceGovernor({
    budget,
    ...(options.budgetNote ? { note: (kind: string, payload: Readonly<Record<string, unknown>>) => options.budgetNote?.(kind, { desk: desk.id, ...payload }) } : {}),
  });
  const report = await runAgent(`${desk.brief}\n\nTask: ${task}\n\n${kind === 'first' ? DESK_REPORT_BRIEF : DESK_FINAL_REPORT_BRIEF}`, signal, {
    provider: options.provider,
    tools: options.tools,
    config,
    session,
    logger: options.logger,
    allowedTools: new Set(desk.tools),
    helperRole: `${desk.name}, the ${desk.role} specialist`,
    governor,
    ...(options.persona ? { persona: options.persona } : {}),
    ...(options.character ? { character: options.character } : {}),
    ...(options.team ? { team: options.team } : {}),
    ...(options.memory ? { memory: options.memory } : {}),
    ...(options.environment ? { environment: options.environment } : {}),
    ...(options.onToolActivity ? { onToolActivity: activity => options.onToolActivity?.({ ...activity, label: `${desk.name}: ${activity.label}` }) } : {}),
  });
  return { reply: stripAppFooters(report).slice(0, 8_000), work: collectWork(session.messages()) };
}
