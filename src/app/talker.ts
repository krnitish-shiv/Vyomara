/** ADR-0034: send confident small talk to the talker first. */
import { isSmallTalk } from '../agent/index.ts';
import type { AppConfig } from '../config/config.ts';
import { breakerFor, withBreaker } from '../engines/breaker.ts';
import { routesToTalker, runTalker } from '../engines/talker.ts';
import { VettedStream, type TextVetter } from '../core/text/vetted-stream.ts';
import { Session } from '../session/session.ts';
import { createTalkerProvider } from './providers.ts';
import type { RequestOptions } from './request.ts';

/**
 * ADR-0034: confident chit-chat goes to the small talker first. Undefined
 * means "let the worker answer" (not chit-chat, no talker, or the talker had
 * nothing usable or failed); only a cancel is thrown. With `vetText` (spec
 * §4.2) the talker's clauses stream only once vetted, and a refused draft is
 * dropped (not stored) so the worker answers instead.
 */
export async function tryTalker(
  prompt: string,
  signal: AbortSignal,
  config: AppConfig,
  session: Session,
  options: RequestOptions,
  vetText?: TextVetter,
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
  const callerOnText = options.onText;
  const vetted = vetText && callerOnText ? new VettedStream(callerOnText, vetText) : undefined;
  let text: string | undefined;
  try {
    text = await runTalker(talker, options.persona, session.messages(), prompt, signal, vetted ? chunk => vetted.push(chunk) : callerOnText);
  } catch (error) {
    if (signal.aborted) throw error;
    return undefined;
  }
  if (vetted && !(await vetted.flush())) return undefined;
  if (text === undefined) return undefined;
  if (vetText && !(await vetsClean(vetText, text))) return undefined;
  session.add({ role: 'user', content: prompt });
  session.add({ role: 'assistant', content: text });
  return text;
}

/** A vetter that throws refuses (fail closed). */
async function vetsClean(vet: TextVetter, text: string): Promise<boolean> {
  try {
    return await vet(text);
  } catch {
    return false;
  }
}
