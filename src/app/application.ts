import type { AppConfig } from '../config/config.ts';
import { MemoryStore } from '../storage/memory-store.ts';
import type { PersonaId } from '../core/persona.ts';
import type { Logger } from '../types.ts';
import { Session } from '../session/session.ts';
import type { SessionMessage } from '../session/session.ts';
import { isSmallTalk, primeAgent, runAgent, runExplorer, runTeamMember } from '../agent/index.ts';
import { routesToTalker, runTalker, TALKER_NUM_CTX } from '../engines/talker.ts';
import type { ExplorePort } from '../tools/agent/explore.ts';
import type { DelegatePort } from '../tools/agent/delegate.ts';
import type { ToolActivity } from '../agent/index.ts';
import { OllamaProvider, PlaceholderProvider } from '../engines/llm/index.ts';
import { breakerFor, withBreaker } from '../engines/breaker.ts';
import type { ModelProvider } from '../engines/llm/index.ts';
import { SqliteStore } from '../storage/sqlite-store.ts';
import type {
  DesktopConversationMessage,
  FileOperationApprovalPort,
  DesktopSessionHistory,
  DesktopSessionSummary,
} from '../desktop/contracts.ts';
import { createDefaultToolRegistry } from '../tools/default-tools.ts';
import type { ActionToolPorts } from '../tools/actions/index.ts';
import type { PlanStep } from '../tools/agent/plan.ts';
import { ToolExecutor } from '../tools/executor.ts';
import { PolicyGateway } from '../tools/policy.ts';
import { withPersistentAudit } from '../diagnostics/persistent-logger.ts';
import { LedgerStore, outcomeFor, TaskLedger } from '../empire/ledger/index.ts';

export interface RequestResult {
  readonly response: string;
  readonly sessionId: string;
}

export function readDesktopSessions(config: AppConfig): readonly DesktopSessionSummary[] {
  const store = new SqliteStore(config.dataDirectory);
  try {
    return store.listSessions();
  } finally {
    store.close();
  }
}

export function deleteDesktopSession(config: AppConfig, sessionId: string): boolean {
  const store = new SqliteStore(config.dataDirectory);
  try {
    return store.deleteSession(sessionId);
  } finally {
    store.close();
  }
}

export function readDesktopSession(config: AppConfig, sessionId: string): DesktopSessionHistory {
  const store = new SqliteStore(config.dataDirectory);
  try {
    const messages: DesktopConversationMessage[] = [];
    for (const message of store.getSession(sessionId).messages()) {
      if (message.role === 'user') {
        messages.push({ role: 'user', content: message.content });
      } else if (message.role === 'assistant' && message.kind !== 'tool-call') {
        messages.push({ role: 'assistant', content: message.content });
      }
    }
    return { sessionId, messages };
  } finally {
    store.close();
  }
}

export function exportDesktopSession(config: AppConfig, sessionId: string): string {
  const store = new SqliteStore(config.dataDirectory);
  try {
    const messages: readonly SessionMessage[] = store.getSession(sessionId).messages();
    return `${JSON.stringify({
      format: 'vyomara-session',
      version: 1,
      sessionId,
      exportedAt: new Date().toISOString(),
      messages,
    }, null, 2)}\n`;
  } finally {
    store.close();
  }
}

export interface RequestOptions {
  readonly sessionId?: string;
  readonly onText?: (text: string) => void;
  readonly onToolActivity?: (activity: ToolActivity) => void;
  readonly onPlan?: (steps: readonly PlanStep[]) => void;
  /** The request was spoken; replies should be short enough to read aloud. */
  readonly voice?: boolean;
  readonly planOnly?: boolean;
  readonly images?: readonly string[];
  readonly persona?: PersonaId;
  /** User-written character for the persona, from the Character panel. */
  readonly character?: string;
  /** Spoken replies go to the natural voice, which reads Devanagari. */
  readonly devanagariVoice?: boolean;
  readonly includeFilesystemTools?: boolean;
  readonly fileOperationApproval?: FileOperationApprovalPort;
  readonly actions?: ActionToolPorts;
}

export function createProvider(config: AppConfig): ModelProvider {
  return config.provider === 'ollama'
    ? withBreaker(new OllamaProvider({
      baseUrl: config.ollamaBaseUrl,
      model: config.ollamaModel,
      numCtx: config.ollamaNumCtx,
      think: config.ollamaThink,
      maxResponseChars: config.maxResponseChars,
      maxToolCallArgumentsChars: config.maxToolInputChars,
    }), breakerFor(`ollama:${config.ollamaBaseUrl}`))
    : new PlaceholderProvider();
}

function createTools(config: AppConfig, logger: Logger, memory: MemoryStore, options: RequestOptions, explore: ExplorePort = {}, delegate: DelegatePort = {}): ToolExecutor {
  return new ToolExecutor({
    registry: createDefaultToolRegistry(config, {
      explore,
      // Always registered (an empty port when priming) so the tool list, and Ollama's cached prefix, never change.
      delegate,
      ...(options.includeFilesystemTools === undefined ? {} : { includeFilesystemTools: options.includeFilesystemTools }),
      ...(options.fileOperationApproval ? { fileOperationApproval: options.fileOperationApproval } : {}),
      ...(options.actions ? { actions: options.actions } : {}),
      memory,
    }),
    policy: new PolicyGateway({
      allowedEffects: options.actions ? ['launch', 'shell', 'network'] : [],
    }),
    config,
    logger,
  });
}

/**
 * Let the model read a new chat's system prompt and tools in the background
 * (see primeAgent). Pass the same options as the requests that follow.
 */
export async function primeModel(config: AppConfig, logger: Logger, signal: AbortSignal, options: RequestOptions = {}): Promise<void> {
  if (config.provider !== 'ollama') return;
  const memory = new MemoryStore(config.dataDirectory);
  await primeAgent(signal, {
    provider: createProvider(config),
    tools: createTools(config, logger, memory, options),
    config,
    session: new Session(),
    ...(options.persona ? { persona: options.persona } : {}),
    ...(options.character ? { character: options.character } : {}),
    memory,
  });
}

export async function runRequest(
  prompt: string,
  signal: AbortSignal,
  config: AppConfig,
  logger: Logger,
  options: RequestOptions = {},
): Promise<RequestResult> {
  const store = new SqliteStore(config.dataDirectory);
  try {
    const session = options.sessionId === undefined
      ? store.createSession()
      : store.getSession(options.sessionId);
    const taskLogger = withPersistentAudit(logger, store);
    const memory = new MemoryStore(config.dataDirectory);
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
    const tools = createTools(config, taskLogger, memory, options, explore, delegate);
    const provider = createProvider(config);
    const helperOptions = {
      provider,
      tools,
      config,
      logger: taskLogger,
      ...(options.persona ? { persona: options.persona } : {}),
      ...(options.character ? { character: options.character } : {}),
      ...(options.onToolActivity ? { onToolActivity: options.onToolActivity } : {}),
    };
    explore.run = (task, signal) => runExplorer(task, signal, helperOptions);
    delegate.run = (member, task, signal) => runTeamMember(member, task, signal, { ...helperOptions, memory });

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
        ...(options.devanagariVoice ? { devanagariVoice: true } : {}),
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
    store.close();
  }
}

/** The talker engine for `model`, with the pinned context the warm-up also uses. */
export function createTalkerProvider(config: AppConfig, model: string): OllamaProvider {
  return new OllamaProvider({
    baseUrl: config.ollamaBaseUrl,
    model,
    numCtx: TALKER_NUM_CTX,
    think: false,
    maxResponseChars: 2_000,
  });
}

/**
 * ADR-0034: confident chit-chat goes to the small talker first. Undefined
 * means "let the worker answer" (not chit-chat, no talker, or the talker had
 * nothing usable or failed); only a cancel is thrown.
 */
async function tryTalker(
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

/** Opens this request's ledger row; a ledger that cannot be written never blocks the request. */
function openLedger(config: AppConfig, request: { twin: string; text: string; sessionId: string }): TaskLedger | undefined {
  let store: LedgerStore;
  try {
    store = new LedgerStore(config.dataDirectory);
  } catch {
    return undefined;
  }
  return TaskLedger.start(store, request);
}

/** Tasks that never finished (crash, quit, model gone), newest first, for "continue". */
export function unfinishedTasks(config: AppConfig): ReturnType<LedgerStore['unfinished']> {
  const store = new LedgerStore(config.dataDirectory);
  try {
    return store.unfinished();
  } finally {
    store.close();
  }
}

/** Marks a task canceled (the owner continued it as a new task, or dismissed it). */
export function closeTask(config: AppConfig, taskId: string): void {
  const store = new LedgerStore(config.dataDirectory);
  try {
    if (store.getTask(taskId)) store.setState(taskId, 'canceled');
  } finally {
    store.close();
  }
}

export function saveSelectedModel(config: AppConfig, model: string): void {
  const store = new SqliteStore(config.dataDirectory);
  try {
    store.setAppSettings({ [SELECTED_MODEL_SETTING]: model });
  } finally {
    store.close();
  }
}

const SELECTED_MODEL_SETTING = 'selected-model';
const NUM_CTX_SETTING = 'ollama-num-ctx';
const THINK_SETTING = 'ollama-think';

/** Model settings chosen in the app; each field is present only if the user changed it. */
export interface SavedModelSettings {
  readonly model?: string;
  readonly numCtx?: number;
  readonly think?: boolean;
}

export function readModelSettings(config: AppConfig): SavedModelSettings {
  const store = new SqliteStore(config.dataDirectory);
  try {
    const model = store.getAppSetting(SELECTED_MODEL_SETTING);
    const numCtx = Number(store.getAppSetting(NUM_CTX_SETTING));
    const think = store.getAppSetting(THINK_SETTING);
    return {
      ...(model ? { model } : {}),
      ...(Number.isSafeInteger(numCtx) && numCtx >= 2_048 && numCtx <= 262_144 ? { numCtx } : {}),
      ...(think === 'true' || think === 'false' ? { think: think === 'true' } : {}),
    };
  } finally {
    store.close();
  }
}

export function saveModelSettings(config: AppConfig, settings: { readonly numCtx?: number; readonly think?: boolean }): void {
  const store = new SqliteStore(config.dataDirectory);
  try {
    store.setAppSettings({
      ...(settings.numCtx === undefined ? {} : { [NUM_CTX_SETTING]: String(settings.numCtx) }),
      ...(settings.think === undefined ? {} : { [THINK_SETTING]: String(settings.think) }),
    });
  } finally {
    store.close();
  }
}

/** Apply saved model settings on top of the environment configuration. */
export function withSavedModelSettings(config: AppConfig, saved: SavedModelSettings): AppConfig {
  return {
    ...config,
    ...(config.provider === 'ollama' && saved.model ? { ollamaModel: saved.model } : {}),
    ...(saved.numCtx === undefined ? {} : { ollamaNumCtx: saved.numCtx }),
    ...(saved.think === undefined ? {} : { ollamaThink: saved.think }),
  };
}
