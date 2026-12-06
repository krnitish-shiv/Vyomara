/**
 * The fast talker (ADR-0034): a small model that answers greetings and small
 * talk in under a second, with no tools. The router is deliberately narrow:
 * only confident chit-chat goes here, and any doubt or failure goes to the
 * worker. The system prompt is static per twin so Ollama's prefix cache hits.
 */
import { personaFor, type PersonaId } from '../core/persona.ts';
import type { SessionMessage } from '../session/session.ts';
import type { ModelProvider } from './llm/index.ts';
import { stripThinking } from './llm/index.ts';

/** The talker's context window: pinned, so warm-up and requests load it the same way (no reload). */
export const TALKER_NUM_CTX = 4_096;

/** How many earlier messages the talker sees (enough to keep the thread, small enough to stay fast). */
const TALKER_HISTORY = 6;
const MAX_TALKER_REPLY_CHARS = 600;

export interface TalkerRoute {
  /** The request text. */
  readonly prompt: string;
  /** isSmallTalk(prompt), from the agent's nudges. */
  readonly smallTalk: boolean;
  readonly hasImages: boolean;
  readonly planOnly: boolean;
}

/** True only for confident chit-chat; everything else is the worker's (ADR-0034 §1–2). */
export function routesToTalker(route: TalkerRoute): boolean {
  return route.smallTalk && !route.hasImages && !route.planOnly && route.prompt.trim().length <= 80;
}

export function talkerSystemPrompt(persona: PersonaId | undefined): string {
  const self = personaFor(persona);
  const twin = self.name === 'Vyom' ? 'Vyomara' : 'Vyom';
  const verb = self.gender === 'female' ? 'rahi' : 'raha';
  return [
    `You are ${self.name}, one of the twins ${self.name} and ${twin}: the owner's personal companions who live on their Mac and run their work.`,
    `Reply to greetings and small talk in one or two short, warm sentences, like a close friend. Hindi grammar for you is ${self.gender} ("main theek ${verb} hoon").`,
    'Match the user\'s language. When they write Hinglish, reply in Roman-letter Hinglish only, never Devanagari.',
    'You have no tools here: never claim you did, opened, checked or found anything. If the message asks for real work, say one short line that you are on it.',
    'Talk to the owner with "aap" or "tum", never "tu".',
    'Do not use emojis or markdown. If sincerely asked, say you are an AI.',
  ].join('\n');
}

/** Recent user/assistant turns only (tool traffic means nothing to the talker). */
export function talkerHistory(messages: readonly SessionMessage[]): SessionMessage[] {
  return messages
    .filter((m) => m.role === 'user' || (m.role === 'assistant' && typeof m.content === 'string' && m.content.trim() !== ''))
    .slice(-TALKER_HISTORY)
    .map((m) => (m.role === 'user' ? { role: 'user', content: m.content } : m));
}

const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{FE0F}\u{200D}]/gu;

/** Emojis read badly aloud and the small model adds them despite the prompt; code removes them. */
export function withoutEmoji(text: string): string {
  return text.replace(EMOJI, '').replace(/[ \t]{2,}/gu, ' ').replace(/\s+([.!?,])/gu, '$1').trim();
}

/**
 * Asks the talker for a reply. Returns undefined when it has nothing usable,
 * so the caller hands the request to the worker; throws only on cancel.
 */
export async function runTalker(
  provider: ModelProvider,
  persona: PersonaId | undefined,
  history: readonly SessionMessage[],
  prompt: string,
  signal: AbortSignal,
  onText?: (text: string) => void,
  /** Per-turn facts (the twin's mood and evolving self, spec §3.2/§5) sent with this message only; the system prompt never changes. */
  context?: string,
): Promise<string | undefined> {
  const messages: SessionMessage[] = [...talkerHistory(history), { role: 'user', content: prompt, ...(context ? { context } : {}) }];
  const stream = onText ? (chunk: string) => {
    const clean = chunk.replace(EMOJI, '');
    if (clean !== '') onText(clean);
  } : undefined;
  const response = await provider.complete(messages, signal, [], stream, talkerSystemPrompt(persona));
  if (typeof response !== 'object' || response === null || (response as { kind?: unknown }).kind !== 'final') return undefined;
  const text = withoutEmoji(stripThinking(String((response as { text?: unknown }).text ?? ''))).trim();
  return text === '' || text.length > MAX_TALKER_REPLY_CHARS ? undefined : text;
}
