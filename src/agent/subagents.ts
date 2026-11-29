/** Read-only explorer and inner team member runs (padaav 1 moves these to desks). */
import { TEAM, type TeamMemberId } from './team.ts';
import { Session } from '../session/session.ts';
import { runAgent } from './loop/run.ts';
import type { AgentOptions } from './loop/types.ts';
import { stripAppFooters } from './loop/verified-actions.ts';

/** Tools the explore helper may use: looking only. */
export const EXPLORE_TOOLS: ReadonlySet<string> = new Set([
  'list_directory', 'directory_tree', 'find_files', 'search_text', 'read_file', 'git_info', 'current_time',
]);

const EXPLORE_BRIEF = 'You are a read-only research helper for another assistant. Answer the task below by searching and reading files yourself (find_files, search_text, read_file, directory_tree, git_info). Do not change anything. Finish with a compact report: the answer, then the key places as `path:line` with one line each on what is there. No greetings.';

/**
 * Run a read-only helper on a self-contained question, in its own context,
 * and return its report. Used by the explore tool so broad searches do not
 * fill the main conversation.
 */
export async function runExplorer(
  task: string,
  signal: AbortSignal,
  options: Pick<AgentOptions, 'provider' | 'tools' | 'config' | 'logger' | 'persona' | 'character' | 'environment' | 'onToolActivity'>,
): Promise<string> {
  const config = { ...options.config, maxAgentIterations: Math.min(options.config.maxAgentIterations, 16), maxToolCalls: Math.min(options.config.maxToolCalls, 30) };
  const report = await runAgent(`${EXPLORE_BRIEF}\n\nTask: ${task}`, signal, {
    provider: options.provider,
    tools: options.tools,
    config,
    session: new Session(),
    logger: options.logger,
    allowedTools: EXPLORE_TOOLS,
    ...(options.persona ? { persona: options.persona } : {}),
    // The twin's character is part of the system prompt: keep it so the cached prefix matches.
    ...(options.character ? { character: options.character } : {}),
    ...(options.environment ? { environment: options.environment } : {}),
    ...(options.onToolActivity ? { onToolActivity: activity => options.onToolActivity?.({ ...activity, label: `Explorer: ${activity.label}` }) } : {}),
  });
  return stripAppFooters(report).slice(0, 8_000);
}

/**
 * Run a member of the twins' inner team on a standalone task, in its own
 * context, and return its report. The member keeps the twin's system prompt
 * and tool list (so the cached prefix holds); its role comes in the first
 * message and its whitelist is enforced. Effects still ask the user.
 */
export async function runTeamMember(
  memberId: TeamMemberId,
  task: string,
  signal: AbortSignal,
  options: Pick<AgentOptions, 'provider' | 'tools' | 'config' | 'logger' | 'persona' | 'character' | 'environment' | 'onToolActivity' | 'memory'>,
): Promise<string> {
  const member = TEAM[memberId];
  const config = { ...options.config, maxAgentIterations: Math.min(options.config.maxAgentIterations, 20), maxToolCalls: Math.min(options.config.maxToolCalls, 40) };
  const report = await runAgent(`${member.brief}\n\nTask: ${task}`, signal, {
    provider: options.provider,
    tools: options.tools,
    config,
    session: new Session(),
    logger: options.logger,
    allowedTools: member.tools,
    helperRole: `${member.name}, the ${member.role} specialist`,
    ...(options.persona ? { persona: options.persona } : {}),
    ...(options.character ? { character: options.character } : {}),
    ...(options.memory ? { memory: options.memory } : {}),
    ...(options.environment ? { environment: options.environment } : {}),
    ...(options.onToolActivity ? { onToolActivity: activity => options.onToolActivity?.({ ...activity, label: `${member.name}: ${activity.label}` }) } : {}),
  });
  return stripAppFooters(report).slice(0, 8_000);
}
