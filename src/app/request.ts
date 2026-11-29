/** One request end to end: talker or worker, tools, ledger, saved history; and priming. */
import { primeAgent, runAgent, runExplorer, type ToolActivity } from '../agent/index.ts';
import type { AppConfig } from '../config/config.ts';
import type { PersonaId } from '../core/persona.ts';
import type { FileOperationApprovalPort } from '../desktop/contracts.ts';
import { withPersistentAudit } from '../diagnostics/persistent-logger.ts';
import { DESK_ROSTER, runDesk, runWithHelp } from '../empire/desks/index.ts';
import { outcomeFor } from '../empire/ledger/index.ts';
import { Session } from '../session/session.ts';
import { openTwinMemory } from '../empire/memory/twin-memory.ts';
import { loadIdentity, renderIdentity } from '../empire/twins/index.ts';
import type { TwinAskPort } from '../tools/agent/twin-ask.ts';
import { askTwin } from './twin-ask.ts';
import { DEFAULT_PERSONA } from '../core/persona.ts';
import { SqliteStore } from '../storage/sqlite-store.ts';
import type { ActionToolPorts } from '../tools/actions/index.ts';
import type { DelegatePort } from '../tools/agent/delegate.ts';
import type { ExplorePort } from '../tools/agent/explore.ts';
import type { PlanStep } from '../tools/agent/plan.ts';
import type { Logger } from '../types.ts';
import { createTools } from './create-tools.ts';
import { openLedger } from './ledger.ts';
import { createProvider } from './providers.ts';
import { tryTalker } from './talker.ts';

export interface RequestResult {
  readonly response: string;
  readonly sessionId: string;
}


export interface RequestOptions {
  readonly sessionId?: string;
  readonly onText?: (text: string) => void;
  readonly onToolActivity?: (activity: ToolActivity) => void;
  readonly onPlan?: (steps: readonly PlanStep[]) => void;
  /** The request was spoken; replies should be short enough to read aloud. */
  readonly voice?: boolean;
  readonly planOnly?: boolean;
  /** Incognito: this request reads memories but writes none (no remember, no episodes, no access counts). */
  readonly incognito?: boolean;
  readonly images?: readonly string[];
  readonly persona?: PersonaId;
  /** Where the owner's edited identity cards live (twins/<id>.json); defaults when absent. */
  readonly twinDataFolder?: string;
  /** User-written character for the persona, from the Character panel. */
  readonly character?: string;
  /** Spoken replies go to the natural voice, which reads Devanagari. */
  readonly devanagariVoice?: boolean;
  readonly includeFilesystemTools?: boolean;
  readonly fileOperationApproval?: FileOperationApprovalPort;
  readonly actions?: ActionToolPorts;
}


/**
 * Let the model read a new chat's system prompt and tools in the background
 * (see primeAgent). Pass the same options as the requests that follow.
 */
export async function primeModel(config: AppConfig, logger: Logger, signal: AbortSignal, options: RequestOptions = {}): Promise<void> {
  if (config.provider !== 'ollama') return;
  const { memory, close } = openTwinMemory(config.dataDirectory, options.persona ?? DEFAULT_PERSONA);
  try {
  await primeAgent(signal, {
    provider: createProvider(config),
    tools: createTools(config, logger, memory, options, {}, {}, {}),
    config,
    session: new Session(),
    ...(options.persona ? { persona: options.persona } : {}),
    ...(options.character ? { character: options.character } : {}),
    identity: renderIdentity(loadIdentity(options.persona ?? DEFAULT_PERSONA, options.twinDataFolder)),
    team: DESK_ROSTER,
    memory,
  });
  } finally {
    close();
  }
}

export async function runRequest(
  prompt: string,
  signal: AbortSignal,
  config: AppConfig,
  logger: Logger,
  options: RequestOptions = {},
): Promise<RequestResult> {
  const store = new SqliteStore(config.dataDirectory);
  let closeMemory = (): void => undefined;
  try {
    const session = options.sessionId === undefined
      ? store.createSession()
      : store.getSession(options.sessionId);
    const taskLogger = withPersistentAudit(logger, store);
    // This twin's view of memory; what the owner says now decides secrecy and dates of anything remembered.
    const twinMemory = openTwinMemory(
      config.dataDirectory,
      options.persona ?? DEFAULT_PERSONA,
      prompt,
      { readOnly: options.incognito === true },
    );
    closeMemory = twinMemory.close;
    const memory = twinMemory.memory;
    const twinAsk: TwinAskPort = {};
    const explore: ExplorePort = {};
    const delegate: DelegatePort = {};
    const ledger = openLedger(config, {
      twin: options.persona ?? 'vyom',
      text: prompt,
      sessionId: session.id,
    });
    // Capture the caller's listener first: `options` is replaced below, and calling
    // `options.onToolActivity` from inside the wrapper would call the wrapper itself.
    const callerListener = options.onToolActivity;
    const onToolActivity = callerListener || ledger
      ? (activity: ToolActivity) => {
        ledger?.tool(activity);
        callerListener?.(activity);
      }
      : undefined;
    options = { ...options, ...(onToolActivity ? { onToolActivity } : {}) };
    const tools = createTools(config, taskLogger, memory, options, explore, delegate, twinAsk);
    const provider = createProvider(config);
    const helperOptions = {
      provider,
      tools,
      config,
      logger: taskLogger,
      ...(options.persona ? { persona: options.persona } : {}),
      ...(options.character ? { character: options.character } : {}),
      team: DESK_ROSTER,
      ...(options.onToolActivity ? { onToolActivity: options.onToolActivity } : {}),
    };
    explore.run = (task, signal) => runExplorer(task, signal, helperOptions);
    twinAsk.ask = (question, askSignal) => askTwin({
      provider,
      store: twinMemory.store,
      asker: options.persona ?? DEFAULT_PERSONA,
      question,
      signal: askSignal,
      ...(options.twinDataFolder ? { twinDataFolder: options.twinDataFolder } : {}),
      ...(options.incognito ? { incognito: true } : {}),
    });
    // A desk may ask one other desk for help (spec §6.5); helpers get no memory view.
    delegate.run = async (deskId, task, delegateSignal) => {
      const { report } = await runWithHelp(deskId, task, delegateSignal, {
        run: (desk, deskTask, runSignal, kind, helper) =>
          runDesk(desk, deskTask, runSignal, helper ? helperOptions : { ...helperOptions, memory }, kind),
        ...(ledger ? { note: (kind: string, payload: Readonly<Record<string, unknown>>) => ledger.note(kind, payload) } : {}),
        ...(options.onToolActivity ? { onActivity: options.onToolActivity } : {}),
      });
      return report;
    };

    let response: string | undefined;
    let requestError: unknown;
    try {
      response = await tryTalker(prompt, signal, config, session, options);
      if (response !== undefined) ledger?.note('route.talker', { model: config.talkerModel });
    } catch (error) {
      requestError = error;
    }
    if (response === undefined && requestError === undefined) try {
      response = await runAgent(prompt, signal, {
        provider,
        tools,
        config,
        session,
        logger: taskLogger,
        ...(options.onText ? { onText: options.onText } : {}),
        ...(options.onToolActivity ? { onToolActivity: options.onToolActivity } : {}),
        ...(options.onPlan ? { onPlan: options.onPlan } : {}),
        ...(options.voice ? { voice: true } : {}),
        ...(options.planOnly ? { planOnly: true } : {}),
        ...(options.images && options.images.length > 0 ? { images: options.images } : {}),
        ...(options.persona ? { persona: options.persona } : {}),
        ...(options.character ? { character: options.character } : {}),
        identity: renderIdentity(loadIdentity(options.persona ?? DEFAULT_PERSONA, options.twinDataFolder)),
        team: DESK_ROSTER,
        ...(options.devanagariVoice ? { devanagariVoice: true } : {}),
        ...(options.incognito ? { incognito: true } : {}),
        memory,
      });
    } catch (error) {
      requestError = error;
    }
    ledger?.finish(requestError === undefined ? { kind: 'completed' } : outcomeFor(requestError));

    let historyError: unknown;
    try {
      store.saveSession(session);
    } catch (error) {
      historyError = error;
    }
    if (requestError !== undefined && historyError !== undefined) {
      throw new AggregateError(
        [requestError, historyError],
        'The request failed and its local history could not be saved.',
      );
    }
    if (requestError !== undefined) throw requestError;
    if (historyError !== undefined) throw historyError;
    if (response === undefined) {
      throw new Error('The request ended without a response.');
    }
    return {
      response,
      sessionId: session.id,
    };
  } finally {
    closeMemory();
    store.close();
  }
}
