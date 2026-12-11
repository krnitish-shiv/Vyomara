/** Summarising early turns when the history no longer fits. */
import { summaryCut, transcriptForSummary } from '../context.ts';
import type { AppConfig } from '../../config/config.ts';
import { OperationStoppedError, runBounded } from '../../core/text/bounded.ts';
import type { ModelProvider } from '../../engines/llm/index.ts';
import { Session, type SessionMessage } from '../../session/session.ts';
import type { ModelToolDefinition } from '../../tools/contracts.ts';
import { parseProviderResponse } from './provider-io.ts';
import { AgentError } from './types.ts';

/** Summaries of early turns, per session and cut point, so later requests in the app reuse them. */
const summaryCache = new Map<string, string>();

const SUMMARY_REQUEST = 'Before continuing, summarise the conversation below for yourself, because its full text will no longer fit. Write at most 15 short bullet points in English: what the user asked for, decisions and preferences, the projects, files, and commands involved, what was changed or found, and anything still open. Do not call tools. Reply with the bullet points only.';

export async function summarizeEarlierTurns(
  session: Session,
  budgetChars: number,
  system: string,
  tools: readonly ModelToolDefinition[],
  provider: ModelProvider,
  config: AppConfig,
  signal: AbortSignal,
): Promise<{ readonly cut: number; readonly message: SessionMessage } | undefined> {
  const messages = session.messages();
  const cut = summaryCut(messages, budgetChars);
  if (cut === 0) return undefined;
  const key = `${session.id}:${cut}`;
  let text = summaryCache.get(key);
  if (text === undefined) {
    try {
      // Same system prompt and tools as the real request, so Ollama's cached prefix stays valid.
      const raw = await runBounded(
        providerSignal => provider.complete(
          [{ role: 'user', content: `${SUMMARY_REQUEST}\n\n${transcriptForSummary(messages.slice(0, cut))}` }],
          providerSignal,
          tools,
          undefined,
          system,
        ),
        Math.min(config.requestTimeoutMs, 120_000),
        signal,
      );
      const response = parseProviderResponse(raw, config.maxResponseChars);
      text = response.kind === 'final' ? response.text.trim().slice(0, 4_000) : '';
    } catch (error) {
      if (error instanceof OperationStoppedError && error.reason === 'cancelled') throw new AgentError('Operation cancelled.', 'cancelled');
      text = '';
    }
    if (text) {
      summaryCache.set(key, text);
      if (summaryCache.size > 50) summaryCache.delete(summaryCache.keys().next().value as string);
    }
  }
  if (!text) return undefined;
  return {
    cut,
    message: { role: 'user', content: `[Summary of the earlier part of this conversation, written by you because the full text no longer fits]\n${text}` },
  };
}
