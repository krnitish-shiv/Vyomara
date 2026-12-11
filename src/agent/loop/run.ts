/** The agent loop: runAgent and runAgentTask. */
import { randomUUID } from 'node:crypto';
import { CHARS_PER_TOKEN, fitMessagesToBudget } from '../context.ts';
import { expandSlashCommand } from '../project-extras.ts';
import { detectEnvironment, spokenRequestNote } from '../prompt/system-prompt.ts';
import { OperationStoppedError, runBounded } from '../../core/text/bounded.ts';
import { LinkAliases } from '../../core/text/link-alias.ts';
import { VettedStream } from '../../core/text/vetted-stream.ts';
import { urlsIn, verifyLinks } from '../../core/text/link-check.ts';
import { ProviderError, type ProviderResponse } from '../../engines/llm/index.ts';
import { TaskRun } from '../../tasks/task-run.ts';
import type { PlanStep } from '../../tools/agent/plan.ts';
import { ToolExecutionError } from '../../tools/executor.ts';
import { clip, describeToolCall, isRecord } from '../describe-tool-call.ts';
import { EDIT_TOOLS, runAfterEditHook } from './hooks.ts';
import { parseProviderResponse, safeErrorCode } from './provider-io.ts';
import { summarizeEarlierTurns } from './summary.ts';
import { prepareTurn } from './turn.ts';
import { AgentError, type AgentOptions } from './types.ts';
import { actionsFooter, stripAppFooters, type VerifiedAction, verifiedAction } from './verified-actions.ts';
import { APPLY_CHANGE_NUDGE, CONTINUE_NUDGE, FILE_CHANGE_TOOLS, forbidsChanges, INVALID_CALL_CODES, MUTATING_TOOLS } from '../nudges/changes.ts';
import { asksForCodeChange, CLAIMED_ACTION_NUDGE, claimsActionDone } from '../nudges/claims.ts';
import { isMostlyDevanagari, isRomanHinglish, ROMAN_HINGLISH_NUDGE } from '../nudges/language.ts';
import { asksForBrowser, asksForCurrentInfo, BROWSER_TOOLS, claimsNoWebAccess, DO_NOT_ASK_NUDGE, LOOK_IT_UP_NUDGE, offersToLookItUp, USE_THE_WEB_NUDGE } from '../nudges/lookup.ts';
import { announcesNextStep, isUnfinishedPlan, PLAN_MODE_BLOCKED, PLAN_MODE_NOTE, UNFINISHED_PLAN_NUDGE, WEB_TOOLS } from '../nudges/plan.ts';
import { isSmallTalk, missingLookup, SMALL_TALK_REFUSAL } from '../nudges/small-talk.ts';
import { asksToRemember, REMEMBER_NUDGE } from '../nudges/memory.ts';
import { DEFAULT_VET_FALLBACK, LEAK_REGENERATE_NUDGE } from '../nudges/privacy.ts';
import { EMPTY_REPLY_NUDGE } from '../nudges/empty-reply.ts';

export async function runAgent(
  prompt: string,
  signal: AbortSignal,
  options: AgentOptions,
): Promise<string> {
  const task = new TaskRun(options.logger);
  try {
    const response = await runAgentTask(prompt, signal, options, task);
    if (task.state !== 'needs_attention') task.transition('completed');
    return response;
  } catch (error) {
    task.fail(safeErrorCode(error));
    throw error;
  }
}


async function runAgentTask(
  prompt: string,
  signal: AbortSignal,
  options: AgentOptions,
  task: TaskRun,
): Promise<string> {
  const { config, session, logger, tools } = options;
  if (!prompt.trim() || prompt.length > config.maxInputChars) {
    throw new AgentError('Request is empty or exceeds the configured input limit.', 'invalid-request');
  }
  if (signal.aborted) throw new AgentError('Operation cancelled.', 'cancelled');
  // "/review", "/fix", "/test", "/commit", "/explain", or the project's own commands.
  const typed = prompt;
  // Small talk never runs tools (see isSmallTalk).
  const smallTalk = isSmallTalk(prompt);
  // Requests that should start with a tool (see holdThisStep in the loop).
  const expectsToolFirst = !smallTalk && (asksForCurrentInfo(prompt) || asksForBrowser(prompt));
  let heldText = '';
  const project = (options.environment ?? detectEnvironment([...session.messages(), { role: 'user', content: typed }])).activeProject;
  prompt = (await expandSlashCommand(typed, project)).prompt;
  const start = Date.now();
  task.transition('planning');

  const { toolCapable, modelTools, system, context } = await prepareTurn(prompt, signal, options);
  session.add({ role: 'user', content: prompt, context });
  const readOnlyRequest = forbidsChanges(prompt);
  const browserAllowed = asksForBrowser(prompt);
  const fixedChars = system.length + JSON.stringify(modelTools).length;
  const budgetChars = Math.max(
    8_000,
    (config.ollamaNumCtx - 4_096) * CHARS_PER_TOKEN - fixedChars,
  );

  const actions: VerifiedAction[] = [];
  const callCounts = new Map<string, number>();
  /** Signature → error message of calls that failed, so an identical retry is refused with advice. */
  const failedCalls = new Map<string, string>();
  let toolCalls = 0;
  let malformedRetries = 0;
  let continuationNudges = 0;
  let pendingNudge: string | undefined;
  let attemptedEdit = false;
  let usedWebTool = false;
  /** Every tool called in this request (for missingLookup). */
  const toolsUsedThisRequest = new Set<string>();
  const links = new LinkAliases();
  const images = options.images ?? [];
  // A long conversation keeps its early turns as a summary instead of losing them.
  const summary = await summarizeEarlierTurns(session, budgetChars, system, modelTools, options.provider, config, signal);
  const canEdit = modelTools.some(tool => tool.id === 'edit_file' || tool.id === 'write_file');
  let streamedSomething = false;
  const onText = options.onText;
  // Check before speak: a refused draft is asked again once; after any refusal nothing more streams.
  const vetText = options.vetText;
  let vetRetried = false;
  let streamingStopped = false;

  const finish = (text: string, iterations: number, needsAttention = false): string => {
    // Small models often ignore the system prompt and pretend to have read files;
    // the app states the limitation itself instead of trusting the model.
    const chatOnlyNote = toolCapable
      ? ''
      : '\n\n---\n⚠️ **Chat-only model:** it cannot read your files, run commands, open apps, or read web pages in Vyomara. Anything it says about your files or projects is not based on them. Choose a model marked “Tools” in the Models panel for that.';
    // Links must come from a tool result or the user; invented or garbled ones are removed.
    const sources = urlsIn(session.messages().filter(message => message.role === 'tool' || message.role === 'user').map(message => message.content));
    const checked = verifyLinks(links.expand(stripAppFooters(text)).trim(), sources).text;
    const response = `${checked || 'Done.'}${actionsFooter(actions)}${chatOnlyNote}`;
    session.add({ role: 'assistant', content: response });
    if (needsAttention) task.needsAttention();
    logger.emit({
      event: 'request.completed',
      taskId: task.taskId,
      runId: task.runId,
      durationMs: Date.now() - start,
      iterations,
    });
    return response;
  };

  if (images.length > 0 && options.provider.supportsVision && !await options.provider.supportsVision().catch(() => true)) {
    return finish('The selected model cannot see pictures. Choose a model marked **Vision** in the Models panel (for example `qwen2.5vl:7b` or `gemma3:12b`), then send the picture again.', 0, true);
  }

  for (let iteration = 1; iteration <= config.maxAgentIterations; iteration += 1) {
    if (signal.aborted) throw new AgentError('Operation cancelled.', 'cancelled');
    // Spec §7.3: the wall-clock budget is checked before every model call.
    const beforeCall = options.governor?.beforeModelCall();
    if (beforeCall?.kind === 'stop') return finish(beforeCall.message, iteration, true);
    const visible = summary ? [summary.message, ...session.messages().slice(summary.cut)] : session.messages();
    const fitted = fitMessagesToBudget(visible, budgetChars).map(message =>
      message.role === 'assistant' && message.kind !== 'tool-call'
        ? { ...message, content: links.shorten(stripAppFooters(message.content)) }
        // The model sees long URLs as short aliases it can copy without mistakes.
        : message.role === 'tool' ? { ...message, content: links.shorten(message.content) } : message);
    // A spoken request carries its note in the message, keeping the system prompt cacheable.
    // Notes and pictures travel with this request's message, keeping the system prompt cacheable.
    const notes = [
      ...(options.voice ? [spokenRequestNote(options.persona, options.devanagariVoice ? { devanagariVoice: true } : {})] : []),
      ...(options.planOnly ? [PLAN_MODE_NOTE] : []),
    ];
    let promptIndex = -1;
    if (notes.length > 0 || images.length > 0) {
      for (let index = fitted.length - 1; index >= 0; index -= 1) {
        const message = fitted[index];
        if (message?.role === 'user' && message.content === prompt) { promptIndex = index; break; }
      }
    }
    const withNote = promptIndex < 0
      ? fitted
      : fitted.map((message, index) => index === promptIndex && message.role === 'user'
        ? { ...message, content: [message.content, ...notes].join('\n\n'), ...(images.length > 0 ? { images } : {}) }
        : message);
    const messages = pendingNudge
      ? [...withNote, { role: 'user' as const, content: pendingNudge }]
      : withNote;
    pendingNudge = undefined;
    const toolsForTurn = toolCalls < config.maxToolCalls ? modelTools : [];
    let firstChunk = true;
    // A request that needs a tool first (current facts, opening something):
    // a reply written before any tool ran is usually a guess that gets sent
    // back, so it is held instead of being shown and spoken, and released
    // only if it is kept.
    const holdThisStep = toolCalls === 0 && expectsToolFirst;
    heldText = '';
    const forward = (text: string): void => {
      if (onText === undefined) return;
      if (firstChunk && streamedSomething) onText('\n\n');
      firstChunk = false;
      streamedSomething = true;
      onText(links.expand(text));
    };
    // A refused clause stops this response at once instead of letting the model finish it.
    const vetAbort = new AbortController();
    const vetted = onText && vetText && !holdThisStep && !streamingStopped
      ? new VettedStream(forward, vetText, { onVeto: () => vetAbort.abort() })
      : undefined;
    const iterationText = onText === undefined
      ? undefined
      : (text: string): void => {
        if (streamingStopped) return;
        if (holdThisStep) {
          heldText += text;
          return;
        }
        if (vetted) vetted.push(text);
        else forward(text);
      };

    let raw: unknown;
    let refused = false;
    try {
      raw = await runBounded(
        providerSignal => options.provider.complete(
          messages,
          vetted ? AbortSignal.any([providerSignal, vetAbort.signal]) : providerSignal,
          toolsForTurn,
          iterationText,
          system,
        ),
        config.requestTimeoutMs,
        signal,
      );
    } catch (error) {
      if (vetted?.vetoed && !signal.aborted) {
        refused = true;
      } else if (error instanceof OperationStoppedError) {
        if (error.reason === 'cancelled') throw new AgentError('Operation cancelled.', 'cancelled');
        if (actions.length > 0 || toolCalls > 0) {
          return finish('The model took too long to respond, so I stopped here. The work done so far is listed below.', iteration, true);
        }
        throw new AgentError('The model took too long to respond. Try again, or choose a smaller/faster model.', 'timeout');
      } else if (error instanceof ProviderError && error.code === 'malformed-response' && malformedRetries < 2) {
        malformedRetries += 1;
        // The same request tends to give the same unreadable reply; the retry carries a one-call nudge.
        pendingNudge = EMPTY_REPLY_NUDGE;
        continue;
      } else {
        throw error;
      }
    }
    if (vetted && !(await vetted.flush())) refused = true;

    let response: ProviderResponse | undefined;
    if (!refused) try {
      response = parseProviderResponse(raw, config.maxResponseChars);
    } catch (error) {
      if (malformedRetries < 2) {
        malformedRetries += 1;
        pendingNudge = EMPTY_REPLY_NUDGE;
        continue;
      }
      throw error;
    }
    // The whole final text too: a non-streaming provider, held text, or a leak no clause showed alone.
    if (!refused && vetText && response?.kind === 'final' && !(await vetsClean(vetText, response.text))) refused = true;
    if (refused || response === undefined) {
      // The draft is dropped, never stored; the nudge travels with the next call only.
      streamingStopped = true;
      heldText = '';
      if (vetRetried) return finish(options.vetFallback ?? DEFAULT_VET_FALLBACK, iteration);
      vetRetried = true;
      pendingNudge = LEAK_REGENERATE_NUDGE;
      continue;
    }

    if (response.kind === 'final') {
      // Local models sometimes describe their next step and stop. Nudge them
      // (at most twice) to actually continue instead of ending the task early.
      // A plan is the expected answer in plan mode: no "keep going" nudges.
      const canNudge = !options.planOnly && continuationNudges < 2 &&
        iteration < config.maxAgentIterations &&
        toolCalls < config.maxToolCalls;
      const unappliedChange = canEdit &&
        !attemptedEdit &&
        asksForCodeChange(prompt) &&
        /```[\s\S]*\n[\s\S]*```/u.test(response.text);
      const unfinishedPlan = isUnfinishedPlan(response.text);
      // "I can't access real-time data" while web tools exist and none was tried.
      const hasWebTools = modelTools.some(tool => WEB_TOOLS.has(tool.id));
      const gaveUpOnWeb = !usedWebTool && hasWebTools && claimsNoWebAccess(response.text);
      // "Latest React Native version?" answered without a single tool call: from stale memory.
      const neededTool = hasWebTools ? missingLookup(prompt, toolsUsedThisRequest) : undefined;
      const answeredFromMemory = hasWebTools && ((toolCalls === 0 && asksForCurrentInfo(prompt)) || neededTool !== undefined);
      const askedToLookItUp = hasWebTools && offersToLookItUp(response.text);
      // Roman Hinglish gets Roman letters back, typed or spoken (the voice converts it itself).
      const wrongScript = isRomanHinglish(typed) && isMostlyDevanagari(response.text);
      // "Chrome khol diya" with no tool call: nothing was opened.
      const claimedAction = toolCalls === 0 && modelTools.some(tool => tool.id === 'open_application') && asksForBrowser(prompt) && claimsActionDone(response.text);
      // "Yaad rakh liya" with no remember call: nothing was saved.
      const unsavedMemory = !toolsUsedThisRequest.has('remember') && modelTools.some(tool => tool.id === 'remember') && asksToRemember(prompt);
      if (canNudge && (unsavedMemory || claimedAction || unappliedChange || unfinishedPlan || gaveUpOnWeb || answeredFromMemory || askedToLookItUp || wrongScript || announcesNextStep(response.text))) {
        continuationNudges += 1;
        session.add({ role: 'assistant', content: response.text });
        pendingNudge = unsavedMemory ? REMEMBER_NUDGE
          : claimedAction ? CLAIMED_ACTION_NUDGE
          : unappliedChange ? APPLY_CHANGE_NUDGE
          : unfinishedPlan ? UNFINISHED_PLAN_NUDGE
          : gaveUpOnWeb ? USE_THE_WEB_NUDGE
          : answeredFromMemory ? (neededTool && modelTools.some(tool => tool.id === neededTool)
            ? `The user asked about ${neededTool === 'weather' ? 'the weather' : 'the news'}, and you have not looked it up yet. Call the ${neededTool} tool now${neededTool === 'weather' ? ' with the city the user named, or the one you know they live in from memory or earlier in this conversation; if you do not know any city, ask which city in one short question' : ''}, then answer from what it returns, in the language of the user's message.`
            : LOOK_IT_UP_NUDGE)
          : askedToLookItUp ? DO_NOT_ASK_NUDGE
          : wrongScript ? ROMAN_HINGLISH_NUDGE
          : CONTINUE_NUDGE;
        continue;
      }
      // A held reply was kept after all (and passed vetText above): show and speak it now.
      if (heldText !== '' && onText && !streamingStopped) {
        if (streamedSomething) onText('\n\n');
        streamedSomething = true;
        onText(links.expand(heldText));
      }
      return finish(response.text, iteration);
    }

    if (toolCalls >= config.maxToolCalls) {
      return finish(`${response.content ?? ''}\n\nI reached the limit of ${config.maxToolCalls} tool calls for one request and stopped. Ask me to continue if needed.`, iteration, true);
    }

    // Real URLs back in the arguments, so tools and history never see aliases.
    const calls = response.calls.slice(0, Math.max(1, config.maxToolCalls - toolCalls))
      .map(call => ({ ...call, arguments: links.expandArguments(call.arguments) }));
    session.add({
      role: 'assistant',
      kind: 'tool-call',
      content: response.content ?? '',
      toolCalls: calls.map(call => ({ toolId: call.toolId, arguments: call.arguments })),
    });
    if (task.state === 'planning') task.transition('running');

    /** Set when the governor stops the run (spec §7.3); the remaining calls are answered, not run. */
    let governorStop: string | undefined;
    let governorNudge: string | undefined;
    // Every tool message goes through here, so the governor sees refused calls too (loops of refusals).
    const toolResult = (call: { toolId: string; arguments: Record<string, unknown> }, content: string, ok: boolean): void => {
      session.add({ role: 'tool', toolId: call.toolId, content });
      const verdict = options.governor?.afterTool({ toolId: call.toolId, arguments: call.arguments, ok, result: content });
      if (verdict?.kind === 'stop') governorStop = verdict.message;
      else if (verdict?.kind === 'nudge') governorNudge = verdict.message;
    };
    for (const call of calls) {
      if (signal.aborted) throw new AgentError('Operation cancelled.', 'cancelled');
      if (governorStop !== undefined) {
        session.add({ role: 'tool', toolId: call.toolId, content: JSON.stringify({ ok: false, error: 'Not run: the task was stopped by its budget.' }) });
        continue;
      }
      toolCalls += 1;
      const toolCallId = randomUUID();
      const signature = `${call.toolId}:${JSON.stringify(call.arguments)}`;
      const attempt = (callCounts.get(signature) ?? 0) + 1;
      callCounts.set(signature, attempt);
      const context = task.context(toolCallId, attempt);
      const label = describeToolCall(call.toolId, call.arguments, options.team);
      logger.emit({
        event: 'tool.requested',
        ...context,
        toolId: call.toolId,
        argumentKeys: Object.keys(call.arguments).sort(),
      });

      // Repeating a call that already failed cannot succeed (same old_text, same file);
      // small models loop on it. Point them back to the file instead.
      const earlierFailure = attempt > 1 ? failedCalls.get(signature) : undefined;
      if (earlierFailure !== undefined) {
        toolResult(call, JSON.stringify({
            ok: false,
            error: `You already made this exact call and it failed: ${clip(earlierFailure, 200)} Do not repeat it. Read the file again with read_file, copy old_text exactly from that fresh output (the file may have changed since your last edit), and make a different change — or explain what is blocking you.`,
          }), false);
        continue;
      }

      if (attempt > 2 && !MUTATING_TOOLS.has(call.toolId) && !call.toolId.startsWith('mcp_')) {
        toolResult(call, JSON.stringify({
            ok: false,
            error: 'You already made this exact call. Use the earlier result above, or try a different approach.',
          }), false);
        continue;
      }

      if (smallTalk) {
        toolResult(call, JSON.stringify({ ok: false, error: SMALL_TALK_REFUSAL }), false);
        continue;
      }

      if (options.allowedTools && !options.allowedTools.has(call.toolId)) {
        toolResult(call, JSON.stringify({ ok: false, error: `You are ${options.helperRole ?? 'a read-only helper'}: ${call.toolId} is not available to you. Use only ${[...options.allowedTools].join(', ')}, then report what you found.` }), false);
        continue;
      }

      if (options.planOnly && PLAN_MODE_BLOCKED.has(call.toolId)) {
        toolResult(call, JSON.stringify({ ok: false, error: 'Plan mode: nothing may be changed, run, or opened yet. Finish investigating with read-only tools, then reply with the plan and wait for the user to say go ahead.' }), false);
        continue;
      }

      if (!browserAllowed && BROWSER_TOOLS.has(call.toolId)) {
        toolResult(call, JSON.stringify({ ok: false, error: 'The user did not ask to open or use the browser. Find the answer with web_search, fetch_url, or news_headlines and reply in the chat; if that is not enough, say so and offer to look in Chrome.' }), false);
        continue;
      }

      if (readOnlyRequest && FILE_CHANGE_TOOLS.has(call.toolId)) {
        toolResult(call, JSON.stringify({ ok: false, error: 'The user asked not to change anything in this request. Answer in words; describe the fix instead of making it.' }), false);
        continue;
      }

      if (EDIT_TOOLS.has(call.toolId)) attemptedEdit = true;
      if (WEB_TOOLS.has(call.toolId)) usedWebTool = true;
      toolsUsedThisRequest.add(call.toolId);
      options.onToolActivity?.({ id: toolCallId, toolId: call.toolId, label, status: 'running' });
      logger.emit({ event: 'tool.invoked', ...context, toolId: call.toolId });
      try {
        const result = await tools.execute(call.toolId, call.arguments, signal, context);
        if (call.toolId === 'update_plan' && isRecord(result) && Array.isArray(result.steps)) {
          options.onPlan?.(result.steps as PlanStep[]);
        }
        const action = verifiedAction(call.toolId, call.arguments, result);
        if (action) actions.push(action);
        const rejected = isRecord(result) && result.status === 'rejected';
        // The project's afterEdit hook (e.g. a linter) runs after each applied edit, through the usual approval.
        const hook = isRecord(result) && result.status === 'applied' && EDIT_TOOLS.has(call.toolId) && typeof result.path === 'string'
          ? await runAfterEditHook(result.path, tools, signal, context)
          : undefined;
        const content = JSON.stringify(rejected
          ? { ...result, note: 'The user declined this action. Do not retry it unchanged; adapt or ask the user.' }
          : hook && isRecord(result) ? { ...result, afterEditHook: hook } : result);
        toolResult(call, content, !rejected && !(action && !action.ok));
        options.onToolActivity?.({
          id: toolCallId,
          toolId: call.toolId,
          label,
          status: rejected ? 'rejected' : action && !action.ok ? 'failed' : 'done',
          ...(action ? { detail: action.text } : {}),
        });
      } catch (error) {
        if (signal.aborted || (error instanceof ToolExecutionError && error.code === 'cancelled')) {
          throw new AgentError('Operation cancelled.', 'cancelled');
        }
        const code = safeErrorCode(error, 'tool-failed');
        const message = error instanceof ToolExecutionError
          ? error.message
          : 'The tool failed unexpectedly; nothing is confirmed.';
        logger.emit({ event: 'tool.failed', ...context, toolId: call.toolId, code });
        failedCalls.set(signature, message);
        // Invalid calls never reached the world, so they are not "actions"; the
        // model still sees the error and can correct the call.
        if (MUTATING_TOOLS.has(call.toolId) && !INVALID_CALL_CODES.has(code)) {
          actions.push({ ok: false, text: `${label} failed: ${clip(message, 140)}` });
        }
        toolResult(call, JSON.stringify({ ok: false, error: { code, message } }), false);
        options.onToolActivity?.({ id: toolCallId, toolId: call.toolId, label, status: 'failed', detail: clip(message, 160) });
      }
    }
    if (governorStop !== undefined) return finish(governorStop, iteration, true);
    if (governorNudge !== undefined) pendingNudge = governorNudge;
    if (task.state === 'running') task.transition('planning');
  }

  return finish(
    `I used all ${config.maxAgentIterations} steps allowed for one request before finishing. Ask me to continue and I will pick up from here.`,
    config.maxAgentIterations,
    true,
  );
}

/** A vetter that throws refuses (fail closed). */
async function vetsClean(vet: (text: string) => boolean | Promise<boolean>, text: string): Promise<boolean> {
  try {
    return await vet(text);
  } catch {
    return false;
  }
}
