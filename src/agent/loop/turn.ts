/** Preparing a turn (history, project instructions) and priming the model. */
import { buildSystemPrompt, buildTurnContext, carriesProjectInstructions, detectEnvironment } from '../prompt/system-prompt.ts';
import type { ModelToolDefinition } from '../../tools/contracts.ts';
import { checkToolSupport } from './provider-io.ts';
import type { AgentOptions } from './types.ts';
import { forbidsChanges } from '../nudges/changes.ts';

/** How many recent turns the project's instructions stay in view before they are sent again. */
const INSTRUCTIONS_RECENT_TURNS = 8;

/**
 * The system prompt and tools a request gets, plus this turn's context. The
 * system prompt and tool list depend only on the model, the persona, and the
 * registered tools, never on the request: primeAgent builds exactly the same
 * for a new chat, and Ollama's cached copy stays valid for the whole
 * conversation. Everything that changes per turn goes into `context`.
 */
export async function prepareTurn(
  prompt: string,
  signal: AbortSignal,
  options: Pick<AgentOptions, 'provider' | 'tools' | 'config' | 'session' | 'persona' | 'character' | 'identity' | 'identityReminder' | 'twinSelf' | 'mood' | 'plan' | 'wellbeing' | 'skills' | 'memory' | 'environment' | 'team' | 'incognito'>,
): Promise<{
  readonly toolCapable: boolean;
  readonly modelTools: readonly ModelToolDefinition[];
  readonly system: string;
  readonly context: string;
}> {
  // Models without tool support still chat; they are told what they cannot do.
  const toolCapable = await checkToolSupport(options.provider, options.config, signal);
  // Every request sends the same tools; the loop refuses the ones this request may not use.
  const modelTools = toolCapable ? options.tools.modelTools() : [];
  const history = options.session.messages();
  const detected = options.environment ??
    detectEnvironment(prompt === '' ? history : [...history, { role: 'user', content: prompt }]);
  // Memories that match this request are kept first when they do not all fit.
  const memories = options.memory?.relevant(detected.activeProject, undefined, prompt) ?? [];
  const environment = memories.length > 0
    ? { ...detected, memories: memories.map(entry => ({ text: entry.text, ...(entry.project ? { project: entry.project } : {}) })) }
    : detected;
  const system = buildSystemPrompt(environment, modelTools, {
    chatOnly: !toolCapable,
    ...(options.persona ? { persona: options.persona } : {}),
    ...(options.character ? { character: options.character } : {}),
    ...(options.team ? { team: options.team } : {}),
  });
  // Project instructions are long: send them once per project, and again once they left the recent turns.
  const project = detected.activeProject;
  const includeInstructions = project !== undefined && !history
    .filter(message => message.role === 'user')
    .slice(-INSTRUCTIONS_RECENT_TURNS)
    .some(message => message.role === 'user' && carriesProjectInstructions(message.context, project));
  const context = buildTurnContext(environment, {
    includeInstructions,
    readOnly: forbidsChanges(prompt),
    ...(options.incognito ? { incognito: true } : {}),
    ...(options.persona ? { persona: options.persona } : {}),
    ...(options.character ? { character: options.character } : {}),
    ...(options.identity ? { identity: options.identity } : {}),
    ...(options.identityReminder ? { identityReminder: options.identityReminder } : {}),
    ...(options.twinSelf ? { twinSelf: options.twinSelf } : {}),
    ...(options.mood ? { mood: options.mood } : {}),
    ...(options.plan ? { plan: options.plan } : {}),
    ...(options.wellbeing ? { wellbeing: options.wellbeing } : {}),
    ...(options.skills ? { skills: options.skills } : {}),
  });
  return { toolCapable, modelTools, system, context };
}

/**
 * Have the model read the system prompt and tool list of a new chat ahead of
 * time. That part is ~8,000 tokens and takes ~45 s on a 14B model; Ollama
 * keeps what it read, so the user's first message then starts at once, and
 * every later turn too, because that part never changes (see prepareTurn).
 */
export async function primeAgent(
  signal: AbortSignal,
  options: Pick<AgentOptions, 'provider' | 'tools' | 'config' | 'session' | 'persona' | 'character' | 'identity' | 'memory' | 'environment' | 'team'>,
): Promise<void> {
  if (!options.provider.prime) return;
  const { modelTools, system } = await prepareTurn('', signal, options);
  await options.provider.prime(system, modelTools, signal);
}
