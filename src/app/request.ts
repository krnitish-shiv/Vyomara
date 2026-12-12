/** One request end to end: talker or worker, tools, ledger, saved history; and priming. */
import { homedir } from 'node:os';
import { activeProjectFromSession, discoverProjectFolders, primeAgent, runAgent, runExplorer, runVerifier, type ToolActivity } from '../agent/index.ts';
import type { AppConfig } from '../config/config.ts';
import type { PersonaId } from '../core/persona.ts';
import type { FileOperationApprovalPort } from '../desktop/contracts.ts';
import { withPersistentAudit } from '../diagnostics/persistent-logger.ts';
import { deskRoster, runCloudDesk, runDesk, runDeskWork, runWithHelp } from '../empire/desks/index.ts';
import { forbiddenForBoth, ownerNamesFrom } from '../empire/governance/privacy.ts';
import { escalationFor, escalationLine } from '../empire/governance/escalation.ts';
import { fallbackOutcome } from '../empire/governance/fallback.ts';
import { ResourceGovernor } from '../empire/governance/resources.ts';
import { interactiveBudget, type LedgerOutcome } from '../empire/ledger/index.ts';
import { withMode } from '../engines/modes.ts';
import { Session } from '../session/session.ts';
import { checkReply, findLeaks, leakDeflection, leakingItems } from '../empire/memory/leak-check.ts';
import { openTwinMemory } from '../empire/memory/twin-memory.ts';
import { queryVector, semanticLeaks } from './knowledge.ts';
import { CRISIS_REPLY, isCrisis } from '../empire/governance/crisis.ts';
import { chooseDesk } from '../empire/desks/router.ts';
import { twinTurnOptions } from '../empire/twins/runtime.ts';
import { wellbeingFor } from './wellbeing.ts';
import { identityReminderFor, loadIdentity, renderIdentity } from '../empire/twins/index.ts';
import { ActiveTwins, decideTwin } from '../empire/door/index.ts';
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
import { cancelMemoryWrites, scheduleMemoryWrite } from './memory-autowrite.ts';
import { createCloudEngines, createProvider, createWorkerProvider } from './providers.ts';
import { talkerEligible, tryTalker } from './talker.ts';
import { addMoodEvent, requestMoodEvents, turnTwinState } from './twin-state.ts';
import { startTrace } from './tracing.ts';
import { traceMemory, traceProvider } from '../empire/tracing/index.ts';
import { readTaughtSkills, twinSkillsContext } from '../empire/desks/taught-skills.ts';

export interface RequestResult {
  readonly response: string;
  readonly sessionId: string;
  /** The twin who answered: the one called by name in the prompt (spec §8 door), else `persona`. */
  readonly answeredBy: PersonaId;
}

/** Callers that pass no persona get the conversation's last answering twin. */
const activeTwins = new ActiveTwins();


export interface RequestOptions {
  readonly sessionId?: string;
  readonly onText?: (text: string) => void;
  /**
   * The reply is not what streamed (spec §4.2): a draft was refused before it
   * was spoken and the answer was regenerated or deflected, or the backstop
   * check blocked a finished reply. `onText` stopped at the refusal and only
   * ever carried vetted clauses; the caller must stop speaking what is queued
   * and show/say `text`. The returned `response` is `text` too.
   */
  readonly onReplyReplaced?: (text: string) => void;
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
  /** Every twin's character, so the right one is used when the prompt calls the other twin by name. */
  readonly characters?: Readonly<Partial<Record<PersonaId, string>>>;
  /** Spoken replies go to the natural voice, which reads Devanagari. */
  readonly devanagariVoice?: boolean;
  readonly includeFilesystemTools?: boolean;
  readonly fileOperationApproval?: FileOperationApprovalPort;
  readonly actions?: ActionToolPorts;
  /** The ledger task of a farmaan that waited in line (ADR-0040): its `submitted` row starts `working`. */
  readonly taskId?: string;
}


/**
 * Let the model read a new chat's system prompt and tools in the background
 * (see primeAgent). Pass the same options as the requests that follow.
 */
export async function primeModel(config: AppConfig, logger: Logger, signal: AbortSignal, options: RequestOptions = {}): Promise<void> {
  if (config.provider !== 'ollama') return;
  config = withMode(config);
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
    team: deskRoster(config.cloudHelper !== undefined),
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
  // A memory write from the previous turn must not hold this answer up in the model queue.
  cancelMemoryWrites();
  // Spec §9.2: the mode (normal or Deep work) decides the worker, its context and the talker.
  const configBeforeMode = config;
  config = withMode(config);
  const store = new SqliteStore(config.dataDirectory);
  let closeMemory = (): void => undefined;
  try {
    const session = options.sessionId === undefined
      ? store.createSession()
      : store.getSession(options.sessionId);
    const taskLogger = withPersistentAudit(logger, store);
    // Spec §8 door: a twin called by name ("Vyomara, …") answers this request
    // with their own memory view, identity and ledger row; a mention does not switch.
    const door = decideTwin(prompt, options.persona ?? activeTwins.get(session.id, DEFAULT_PERSONA));
    activeTwins.set(session.id, door.twin);
    if (door.twin !== options.persona) {
      const { character: _previous, ...rest } = options;
      const character = door.switched ? options.characters?.[door.twin] : options.character;
      options = { ...rest, persona: door.twin, ...(character === undefined ? {} : { character }) };
    }
    const twin = door.twin;
    // Spec §13: one trace per request (ids, counts, timings; never prompt, reply or memory text).
    const trace = startTrace(config, { twin, prompt, sessionId: session.id, ...(options.incognito ? { incognito: true } : {}) });
    trace.event('door', 'door', { twin, addressed: door.addressed, switched: door.switched });
    // Spec §11 safety: talk of self-harm leaves the persona. A fixed, caring reply with helplines; no model,
    // no memory write, no mood. The ledger records that it happened, never the words.
    if (isCrisis(prompt)) {
      session.add({ role: 'user', content: prompt });
      session.add({ role: 'assistant', content: CRISIS_REPLY });
      try { store.saveSession(session); } catch { /* the reply matters more than its history */ }
      const crisisLedger = openLedger(config, { twin, text: '(safety)', sessionId: session.id, ...(options.taskId ? { taskId: options.taskId } : {}) });
      crisisLedger?.note('safety.crisis', { twin });
      crisisLedger?.finish({ kind: 'completed' });
      trace.event('safety', 'crisis reply', { twin });
      trace.finish({ kind: 'completed' });
      options.onText?.(CRISIS_REPLY);
      return { response: CRISIS_REPLY, sessionId: session.id, answeredBy: twin };
    }
    // Spec §3.3: every 20th user turn gets the two-line identity reminder near the end of its context.
    const card = loadIdentity(twin, options.twinDataFolder);
    const turn = session.messages().filter(message => message.role === 'user').length + 1;
    const identityReminder = identityReminderFor(card, turn);
    // Spec §3.2/§5: the evolving self and the mood line, per-turn context only (the system prompt never changes).
    const twinState = turnTwinState(config.dataDirectory, twin, { incognito: options.incognito === true });
    // Knowledge index (spec §4.3): the request's embedding, when the embedder answers in time; else FTS only.
    const embedded = await queryVector(config, prompt, signal);
    // This twin's view of memory; what the owner says now decides secrecy and dates of anything remembered.
    const twinMemory = openTwinMemory(
      config.dataDirectory,
      twin,
      prompt,
      { readOnly: options.incognito === true, ...(embedded ? { queryVector: embedded } : {}) },
    );
    closeMemory = twinMemory.close;
    // Spec §11 wellbeing: long screen time or late night gives at most one gentle hint a day.
    const wellbeing = wellbeingFor(twinMemory.store, options.actions?.usage, { incognito: options.incognito === true });
    // ADR-0040: the owner-taught skills (names and when-to-use) ride in the per-turn context, never the system prompt.
    const skills = twinSkillsContext(readTaughtSkills(config.dataDirectory), twin);
    const memory = traceMemory(twinMemory.memory, trace);
    const twinAsk: TwinAskPort = {};
    const explore: ExplorePort = {};
    const delegate: DelegatePort = {};
    const ledger = openLedger(config, {
      twin,
      text: prompt,
      sessionId: session.id,
      ...(options.taskId ? { taskId: options.taskId } : {}),
    });
    if (ledger) {
      trace.setTask(ledger.taskId);
      ledger.observe((kind, payload) => trace.note(kind, payload));
    }
    // Capture the caller's listener first: `options` is replaced below, and calling
    // `options.onToolActivity` from inside the wrapper would call the wrapper itself.
    const callerListener = options.onToolActivity;
    let toolsSucceeded = 0;
    const onToolActivity = (activity: ToolActivity): void => {
      if (activity.status === 'done') toolsSucceeded += 1;
      ledger?.tool(activity);
      trace.tool(activity);
      callerListener?.(activity);
    };
    options = { ...options, onToolActivity };
    const tools = createTools(config, taskLogger, memory, options, explore, delegate, twinAsk);
    if (config.mode === 'deep') ledger?.note('mode', { mode: 'deep', model: config.ollamaModel });
    // Spec §10.4 tiers 1–2: retry once; Deep work falls back to the normal worker.
    const workerEngine = createWorkerProvider(configBeforeMode, event => ledger?.note('fallback.engine', { ...event }));
    const provider = traceProvider(workerEngine, trace, { role: 'worker', model: config.ollamaModel });
    // Spec §7.3: budgets and loop prevention for this request (Resources governor).
    const governor = new ResourceGovernor({
      budget: interactiveBudget(config.maxToolCalls, config.taskWallSeconds),
      ...(ledger ? { note: (kind: string, payload: Readonly<Record<string, unknown>>) => ledger.note(kind, payload) } : {}),
    });
    // Spec §9.4: verifier failures are counted for rule-based escalation.
    let verifierFailures = 0;
    const deskNote = (kind: string, payload: Readonly<Record<string, unknown>>): void => {
      if (kind === 'verify.done' && payload.verdict === 'fail') verifierFailures += 1;
      ledger?.note(kind, payload);
    };
    const helperOptions = {
      provider,
      tools,
      config,
      logger: taskLogger,
      ...(options.persona ? { persona: options.persona } : {}),
      ...(options.character ? { character: options.character } : {}),
      team: deskRoster(config.cloudHelper !== undefined),
      ...(options.onToolActivity ? { onToolActivity: options.onToolActivity } : {}),
    };
    explore.run = (task, signal) => runExplorer(task, signal, helperOptions);
    twinAsk.ask = (question, askSignal) => askTwin({
      provider,
      store: twinMemory.store,
      asker: twin,
      question,
      signal: askSignal,
      ...(options.twinDataFolder ? { twinDataFolder: options.twinDataFolder } : {}),
      ...(options.incognito ? { incognito: true } : {}),
    });
    // A desk may ask one other desk for help (spec §6.5); helpers get no memory view.
    // Vishwa's code changes get the clean-context verifier (spec §10.3): no memory, read-only tools.
    const cloudEngines = createCloudEngines(config);
    delegate.run = async (deskId, task, delegateSignal) => {
      // Spec §6: the model chose the desk; a choice that names no desk goes back to the twin as doubt.
      const choice = chooseDesk(deskId);
      if (choice.kind === 'doubt') return choice.report;
      const desk = choice.desk;
      // Badal (ADR-0035): only the twin's task text, behind the privacy wall; the local worker is the fallback.
      if (desk?.engine === 'cloud') {
        const store = twinMemory.store;
        return runCloudDesk(desk, task, delegateSignal, {
          engines: cloudEngines,
          forbidden: () => forbiddenForBoth([store.forbiddenFor('vyom'), store.forbiddenFor('vyomara')]),
          ownerNames: () => ownerNamesFrom(store.all()),
          local: (localDesk, localTask, localSignal) => runDesk(localDesk, localTask, localSignal, helperOptions, 'final'),
          ...(ledger ? { note: (kind: string, payload: Readonly<Record<string, unknown>>) => ledger.note(kind, payload) } : {}),
          ...(options.onToolActivity ? { onActivity: options.onToolActivity } : {}),
        });
      }
      const { report } = await runWithHelp(deskId, task, delegateSignal, {
        run: (desk, deskTask, runSignal, kind, helper) =>
          runDeskWork(desk, deskTask, runSignal, { ...(helper ? helperOptions : { ...helperOptions, memory }), budgetNote: deskNote }, kind),
        verify: (input, verifySignal) => runVerifier(input, verifySignal, helperOptions),
        note: deskNote,
        ...(options.onToolActivity ? { onActivity: options.onToolActivity } : {}),
      });
      return report;
    };
    // Spec §13: desks, explorer runs and quiet twin asks are spans; their model calls and tools nest inside.
    const runDelegate = delegate.run;
    delegate.run = (deskId, task, runSignal) => trace.within('desk', `desk ${deskId}`, { desk: deskId }, () => runDelegate(deskId, task, runSignal));
    const runExplore = explore.run;
    explore.run = (task, runSignal) => trace.within('subagent', 'explore', {}, () => runExplore(task, runSignal));
    const runAsk = twinAsk.ask;
    twinAsk.ask = (question, askSignal) => trace.within('twin', 'twin.ask', {}, () => runAsk(question, askSignal));

    // Spec §4.2 check before speak, for the twin who answers (`twin`, after the door). Loaded once; nothing forbidden (the common case) means no vetting, no buffering.
    const forbidden = twinMemory.store.forbiddenFor(twin);
    trace.event('privacy', 'leak.vet', { forbidden: forbidden.length, vetting: forbidden.length > 0 });
    const refusedItems = new Set<string>();
    let refusals = 0;
    const vetText = forbidden.length === 0 ? undefined : (draft: string): boolean => {
      const hits = leakingItems(draft, forbidden);
      if (hits.length === 0) return true;
      refusals += 1;
      for (const item of hits) refusedItems.add(item.id);
      return false;
    };
    // After a refusal nothing more streams in this request: the final answer comes through onReplyReplaced.
    const callerOnText = options.onText;
    const onText = callerOnText && vetText
      ? (text: string): void => { if (refusals === 0) callerOnText(text); }
      : callerOnText;
    let talkerRefusals = 0;

    const historyStart = session.messages().length;
    let response: string | undefined;
    let requestError: unknown;
    const talkerTried = talkerEligible(prompt, config, options);
    try {
      response = await tryTalker(prompt, signal, config, session, { ...options, ...(onText ? { onText } : {}) }, vetText,
        talker => traceProvider(talker, trace, { role: 'talker', model: config.talkerModel ?? 'talker' }),
        // Small talk carries the twin's mood and self too (per-turn context; the talker's system prompt never changes).
        twinState ? [twinState.self, twinState.mood].filter(Boolean).join('\n') || undefined : undefined);
      talkerRefusals = refusals;
      if (response !== undefined) ledger?.note('route.talker', { model: config.talkerModel });
    } catch (error) {
      requestError = error;
    }
    trace.setRoute(response === undefined ? 'worker' : 'talker');
    trace.event('route', 'route', { path: response === undefined ? 'worker' : 'talker', talkerTried });
    if (response === undefined && requestError === undefined) try {
      response = await runAgent(prompt, signal, {
        provider,
        tools,
        config,
        session,
        logger: taskLogger,
        ...(onText ? { onText } : {}),
        ...(vetText ? { vetText, vetFallback: leakDeflection(twin) } : {}),
        ...(options.onToolActivity ? { onToolActivity: options.onToolActivity } : {}),
        ...(options.onPlan ? { onPlan: options.onPlan } : {}),
        ...(options.voice ? { voice: true } : {}),
        ...(options.planOnly ? { planOnly: true } : {}),
        ...(options.images && options.images.length > 0 ? { images: options.images } : {}),
        ...(options.persona ? { persona: options.persona } : {}),
        ...(options.character ? { character: options.character } : {}),
        // Spec §3.3: the twin's per-turn parts, assembled in one place.
        ...twinTurnOptions({
          identity: renderIdentity(card),
          ...(identityReminder ? { identityReminder } : {}),
          ...(twinState ? { self: twinState.self, mood: twinState.mood, plan: twinState.plan } : {}),
          ...(wellbeing ? { wellbeing } : {}),
          ...(skills ? { skills } : {}),
        }),
        team: deskRoster(config.cloudHelper !== undefined),
        ...(options.devanagariVoice ? { devanagariVoice: true } : {}),
        ...(options.incognito ? { incognito: true } : {}),
        memory,
        governor,
      });
    } catch (error) {
      requestError = error;
    }
    // Spec §9.4: a code-observed trigger suggests Deep work (never a switch by itself).
    const escalation = escalationFor({ verifierFailures, stalledAfterReplan: governor.stalledAfterReplan }, config.mode ?? 'normal');
    const escalationText = escalationLine(escalation);
    if (escalationText !== undefined && escalation.action !== 'none' && response !== undefined && requestError === undefined) {
      ledger?.note('escalation.suggested', { trigger: escalation.trigger, action: escalation.action });
      response = `${response}\n\n${escalationText}`;
      const last = session.messages().length - 1;
      if (last >= historyStart && session.messages()[last]?.role === 'assistant') session.replaceAssistantContent(last, response);
    }
    // Spec §4.2 backstop, on the finished reply: a leak only the whole reply shows, or a secret added mid-request.
    if (response !== undefined && requestError === undefined) try {
      const stringCheck = await checkReply(twinMemory.store, twin, response);
      // Spec §4.2: embedding similarity as well, when the knowledge index is on (paraphrased secrets).
      const semantic = stringCheck.leaked ? [] : await semanticLeaks(config, twinMemory.store, twin, response, signal);
      const check = semantic.length > 0 ? { leaked: true, itemIds: semantic } : stringCheck;
      trace.event('privacy', 'leak.check', { leaked: check.leaked, refusals }, check.leaked ? 'error' : 'ok');
      // The worker's draft and its one regeneration were both refused: the agent ended with the deflection.
      const deflected = refusals - talkerRefusals >= 2;
      if (check.leaked) {
        response = leakDeflection(twin);
        // The history keeps the deflection, never the leak: every assistant text of this turn that leaks is replaced.
        const messages = session.messages();
        const current = twinMemory.store.forbiddenFor(twin);
        for (let index = historyStart; index < messages.length; index += 1) {
          const message = messages[index]!;
          if (message.role !== 'assistant') continue;
          const last = index === messages.length - 1;
          if (last || (await findLeaks(message.content, current)).length > 0) {
            session.replaceAssistantContent(index, message.kind === 'tool-call' ? '' : response);
          }
        }
        ledger?.note('privacy.leak_blocked', { twin, items: new Set([...refusedItems, ...check.itemIds]).size });
        options.onReplyReplaced?.(response);
      } else if (refusals > 0) {
        ledger?.note(deflected ? 'privacy.leak_blocked' : 'privacy.leak_regenerated', { twin, items: refusedItems.size });
        options.onReplyReplaced?.(response);
      }
    } catch (error) {
      requestError = error;
    }
    // A governor stop or a dead worker leaves the task resumable (input_required), never "completed".
    const outcome: LedgerOutcome = requestError !== undefined
      ? fallbackOutcome(requestError)
      : governor.stopped ? { kind: 'paused', reason: governor.stopped } : { kind: 'completed' };
    const spent = governor.spent();
    ledger?.finish(outcome, {
      budget: { toolCalls: governor.budget.toolCalls, wallSeconds: governor.budget.wallSeconds, replans: governor.budget.replans },
      replans: spent.replans,
      stallCount: spent.stallCount,
    });
    // Spec §5: what the app saw this turn moves the twin's mood (incognito writes nothing).
    if (!options.incognito) {
      addMoodEvent(config.dataDirectory, twin, requestMoodEvents({ failed: outcome.kind === 'failed', canceled: outcome.kind === 'canceled', toolsSucceeded, utterance: prompt }));
    }
    trace.finish(outcome);

    let historyError: unknown;
    try {
      store.saveSession(session);
    } catch (error) {
      historyError = error;
    }
    // The sidebar groups conversations by the project they work in.
    if (historyError === undefined) {
      try {
        store.setSessionProject(session.id, activeProjectFromSession(session.messages(), homedir(), discoverProjectFolders()));
      } catch { /* grouping is a convenience; the conversation is saved */ }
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
    // Spec §4.4, off the reply path: runs after this returns; off unless VYOM_MEMORY_AUTOWRITE is on.
    scheduleMemoryWrite(config, {
      twin,
      utterance: prompt,
      reply: response,
      ...(ledger ? { taskId: ledger.taskId } : {}),
      traceId: trace.id,
      ...(options.incognito ? { incognito: true } : {}),
    }, workerEngine);
    return {
      response,
      sessionId: session.id,
      answeredBy: twin,
    };
  } finally {
    closeMemory();
    store.close();
  }
}
