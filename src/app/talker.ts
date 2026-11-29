/** ADR-0034: send confident small talk to the talker first. */
import { isSmallTalk } from '../agent/index.ts';
import type { AppConfig } from '../config/config.ts';
import { breakerFor, withBreaker } from '../engines/breaker.ts';
import { routesToTalker, runTalker } from '../engines/talker.ts';
import { Session } from '../session/session.ts';
import { createTalkerProvider } from './providers.ts';
import type { RequestOptions } from './request.ts';

/**
 * ADR-0034: confident chit-chat goes to the small talker first. Undefined
 * means "let the worker answer" (not chit-chat, no talker, or the talker had
 * nothing usable or failed); only a cancel is thrown.
 */
export async function tryTalker(
  prompt: string,
  signal: AbortSignal,
  config: AppConfig,
  session: Session,
  options: RequestOptions,
): Promise<string | undefined> {
  if (config.provider !== 'ollama' || config.talkerModel === undefined) return undefined;
  const route = {
    prompt,
    smallTalk: isSmallTalk(prompt),
    hasImages: (options.images?.length ?? 0) > 0,
    planOnly: options.planOnly === true,
  };
  if (!routesToTalker(route)) return undefined;
  const talker = withBreaker(createTalkerProvider(config, config.talkerModel), breakerFor(`ollama-talker:${config.ollamaBaseUrl}`));
  let text: string | undefined;
  try {
    text = await runTalker(talker, options.persona, session.messages(), prompt, signal, options.onText);
  } catch (error) {
    if (signal.aborted) throw error;
    return undefined;
  }
  if (text === undefined) return undefined;
  session.add({ role: 'user', content: prompt });
  session.add({ role: 'assistant', content: text });
  return text;
}
