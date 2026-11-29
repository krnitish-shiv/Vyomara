/**
 * Run a desk on a standalone task, in its own context, and return its report
 * (was runTeamMember). The desk keeps the twin's system prompt and tool list,
 * so the cached prefix holds; its brief comes in the first message and its
 * tool whitelist is enforced by the agent loop. Effects still ask the owner.
 */
import { runAgent, stripAppFooters, type AgentOptions } from '../../agent/index.ts';
import { Session } from '../../session/session.ts';
import type { DeskCard } from './registry.ts';

export type DeskRunOptions = Pick<AgentOptions, 'provider' | 'tools' | 'config' | 'logger' | 'persona' | 'character' | 'environment' | 'onToolActivity' | 'memory' | 'team'>;

export async function runDesk(desk: DeskCard, task: string, signal: AbortSignal, options: DeskRunOptions): Promise<string> {
  const config = { ...options.config, maxAgentIterations: Math.min(options.config.maxAgentIterations, 20), maxToolCalls: Math.min(options.config.maxToolCalls, 40) };
  const report = await runAgent(`${desk.brief}\n\nTask: ${task}`, signal, {
    provider: options.provider,
    tools: options.tools,
    config,
    session: new Session(),
    logger: options.logger,
    allowedTools: new Set(desk.tools),
    helperRole: `${desk.name}, the ${desk.role} specialist`,
    ...(options.persona ? { persona: options.persona } : {}),
    ...(options.character ? { character: options.character } : {}),
    ...(options.team ? { team: options.team } : {}),
    ...(options.memory ? { memory: options.memory } : {}),
    ...(options.environment ? { environment: options.environment } : {}),
    ...(options.onToolActivity ? { onToolActivity: activity => options.onToolActivity?.({ ...activity, label: `${desk.name}: ${activity.label}` }) } : {}),
  });
  return stripAppFooters(report).slice(0, 8_000);
}
