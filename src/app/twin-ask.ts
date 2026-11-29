/**
 * The quiet ask (spec §3.4): the other twin answers one short question in a
 * line, from what both twins may know (never a private vault, never a
 * secret kept from the asker), with no tools and without speaking aloud.
 * Both twins remember the exchange as an episode.
 */
import type { ModelProvider } from '../engines/llm/index.ts';
import { stripThinking } from '../engines/llm/index.ts';
import { otherTwin, type MemoryItemStore, type TwinId } from '../storage/memory-items.ts';
import { loadIdentity, renderIdentity } from '../empire/twins/index.ts';

const MAX_FACTS = 30;
const MAX_ANSWER_CHARS = 400;

const NAME: Readonly<Record<TwinId, string>> = { vyom: 'Vyom', vyomara: 'Vyomara' };

/** Items both twins may see: the answerer can share them and the asker may hear them. */
export function shareableBetween(store: MemoryItemStore, asker: TwinId, question: string): string[] {
  const answerer = otherTwin(asker);
  const askerMay = new Set(store.visibleTo(asker).map(item => item.id));
  const relevant = [...store.search(answerer, question, 15), ...store.visibleTo(answerer, 60)];
  const seen = new Set<string>();
  return relevant
    .filter(item => askerMay.has(item.id) && !seen.has(item.id) && seen.add(item.id))
    .slice(0, MAX_FACTS)
    .map(item => item.text);
}

export async function askTwin(options: {
  readonly provider: ModelProvider;
  readonly store: MemoryItemStore;
  readonly asker: TwinId;
  readonly question: string;
  readonly signal: AbortSignal;
  readonly twinDataFolder?: string;
  /** Incognito: the exchange is not remembered by either twin. */
  readonly incognito?: boolean;
}): Promise<string> {
  const { provider, store, asker, question, signal } = options;
  const answerer = otherTwin(asker);
  const facts = shareableBetween(store, asker, question);
  const system = [
    renderIdentity(loadIdentity(answerer, options.twinDataFolder)),
    `Your twin ${NAME[asker]} is asking you something quietly; the owner does not hear this.`,
    'Answer in one or two short sentences, in your own style, using only what you know below and your own opinions.',
    'If you do not know, say so plainly. Never invent facts about the owner. Never mention anything not listed.',
    'Reply in Roman letters (English or Hinglish), no Devanagari, no emojis.',
  ].join('\n');
  const known = facts.length > 0 ? facts.map(fact => `- ${fact}`).join('\n') : '- (nothing yet)';
  const response = await provider.complete(
    [{ role: 'user', content: `What you know that you may share with ${NAME[asker]}:\n${known}\n\n${NAME[asker]} asks: ${question}` }],
    signal,
    [],
    undefined,
    system,
  ) as { kind?: unknown; text?: unknown };
  const answer = response.kind === 'final' ? stripThinking(String(response.text ?? '')).trim().slice(0, MAX_ANSWER_CHARS) : '';
  const reply = answer === '' ? `${NAME[answerer]} did not answer.` : answer;
  if (options.incognito) return reply;
  // Both remember the exchange (twin_shared: the twins may talk about it, the owner can see it).
  const base = { kind: 'episode' as const, subject: answerer, visibility: 'twin_shared' as const, heardBy: [asker, answerer], importance: 3 };
  store.add({ ...base, owner: asker, source: 'twin_said', text: `I asked ${NAME[answerer]} "${question}" and ${NAME[answerer]} said: ${reply}`.slice(0, 600) });
  store.add({ ...base, owner: answerer, subject: asker, source: 'twin_said', text: `${NAME[asker]} asked me "${question}" and I said: ${reply}`.slice(0, 600) });
  return reply;
}
