/**
 * IPC for the chat request (`vyomara:chat-send`, `vyomara:chat-cancel`): one
 * request at a time, its file and action approvals, live speech for voice
 * requests, and the twin who answered becoming the active twin. A farmaan
 * that waited in line (ADR-0040) starts only from the head, with its stored words.
 */
import { ipcMain, shell } from 'electron';
import { runRequest } from '../../app/application.ts';
import type { RequestOptions } from '../../app/application.ts';
import { isSmallTalk } from '../../agent/index.ts';
import type { AppConfig } from '../../config/config.ts';
import { canShowDiff, type VSCodeDiffPreview } from '../../connectors/vscode/diff.ts';
import { personaFor } from '../../core/persona.ts';
import type { DesktopChatRequest, DesktopFileOperationProposal } from '../../desktop/contracts.ts';
import type { DesktopFarmaanLine } from './farmaan-line.ts';
import { parseDesktopChatRequest } from '../../desktop/validation.ts';
import { deskHelper } from '../../empire/desks/index.ts';
import { ActionApprovalError, ActionApprovalManager } from '../../empire/governance/safety/action-approval.ts';
import type { ChangeJournal } from '../../empire/governance/safety/change-journal.ts';
import { FileOperationApprovalManager } from '../../empire/governance/safety/file-operation-approval.ts';
import type { Logger } from '../../types.ts';
import { acknowledgementFor, progressLineFor, requestAcknowledgement } from '../../voice/shared/acknowledgement.ts';
import type { MainContext } from '../context.ts';
import { publicErrorMessage } from '../errors.ts';
import type { AssistantState } from '../services/assistant-state.ts';
import type { Speaking } from '../services/speaking.ts';
import type { PipWindow } from '../windows/pip-window.ts';

/** At most one spoken progress update this often during a long job. */
const PROGRESS_SPACING_MS = 9_000;

export interface ChatDeps {
  /** The owner comes first: a background job (diary, drift probes) stops and runs again later. */
  readonly interruptBackground: () => void;
  /** The configuration a desktop request runs with (whole Mac, cloud switch, work mode). */
  readonly desktopConfigFor: (config: AppConfig) => AppConfig;
  readonly toolOptions: (
    desktopConfig: AppConfig,
    approvals: FileOperationApprovalManager,
    actionApprovals: ActionApprovalManager,
  ) => Pick<RequestOptions, 'includeFilesystemTools' | 'fileOperationApproval' | 'actions'>;
  readonly logger: () => Logger;
  readonly diffPreview: () => VSCodeDiffPreview | undefined;
  readonly changeJournal: ChangeJournal;
  /** Notes for the model's next turn after an undo, by session. */
  readonly undoNotes: Map<string, string>;
  readonly deepWork: () => boolean;
  readonly speaking: Speaking;
  readonly assistant: AssistantState;
  readonly pip: PipWindow;
  readonly twinDataFolder: string;
  /** Farmaans waiting behind the running one (ADR-0040); only the head may start. */
  readonly farmaanLine: DesktopFarmaanLine;
}

/** The running chat request and its approvals, read by the approval IPC and the busy checks. */
export class ChatRequests {
  activeRequest: AbortController | undefined;
  activeFileOperationApproval: FileOperationApprovalManager | undefined;
  activeActionApproval: ActionApprovalManager | undefined;
  /** File changes waiting for review in the current request, by id. */
  readonly activeProposals = new Map<string, DesktopFileOperationProposal>();
}

export function registerChatIpc(context: MainContext, chat: ChatRequests, deps: ChatDeps): void {
  const { speaking, assistant, pip, changeJournal, undoNotes } = deps;

  ipcMain.handle('vyomara:chat-send', async (_event, input: unknown) => {
    const config = context.config();
    if (!config) throw new Error('Application configuration is unavailable.');
    const parsed = parseDesktopChatRequest(input, config.maxInputChars);
    // One request at a time (one GPU). The renderer puts a farmaan sent meanwhile in the line instead.
    if (chat.activeRequest) throw new Error('A request is already in progress.');
    // ADR-0040: the line runs first in, first out; a queued farmaan runs the words it was queued with.
    const line = deps.farmaanLine;
    if (parsed.queuedTaskId === undefined && line.size > 0) throw new Error('Farmaans are waiting in line; this one joins the line too.');
    const queued = parsed.queuedTaskId === undefined ? undefined : line.takeHead(parsed.queuedTaskId);
    if (parsed.queuedTaskId !== undefined && !queued) throw new Error('That farmaan is no longer next in line.');
    // Only the conversation and request id come from the renderer; words and switches are the ones queued.
    const request: DesktopChatRequest = queued
      ? { requestId: parsed.requestId, ...(parsed.sessionId ? { sessionId: parsed.sessionId } : {}), prompt: queued.prompt, ...queued.options }
      : parsed;

    const controller = new AbortController();
    chat.activeRequest = controller;
    // The owner comes first: a background job (diary, drift probes) stops and runs again later.
    deps.interruptBackground();
    const desktopConfig = deps.desktopConfigFor(config);
    const approvals = new FileOperationApprovalManager({
      config: desktopConfig,
      onProposal(proposal) {
        const mainWindow = context.mainWindow();
        if (!mainWindow || mainWindow.isDestroyed()) {
          throw new Error('The review window is unavailable; no file operation was performed.');
        }
        mainWindow.webContents.send('vyomara:file-operation-proposed', proposal);
        chat.activeProposals.set(proposal.id, proposal);
        // The owner reads code in VS Code: when it is open, show the change there too.
        const preview = deps.diffPreview();
        if (preview && canShowDiff(proposal)) {
          void preview.isVSCodeRunning()
            .then(running => (running ? preview.open(proposal) : undefined))
            .catch(() => console.error(JSON.stringify({ event: 'diff-preview.failed' })));
        }
      },
      moveToTrash: path => shell.trashItem(path),
      onApplied: entry => changeJournal.record(request.requestId, entry),
    });
    chat.activeFileOperationApproval = approvals;
    changeJournal.begin(request.requestId, request.sessionId);
    // After an undo, the model must know its earlier changes are gone.
    const undoNote = request.sessionId === undefined ? undefined : undoNotes.get(request.sessionId);
    if (request.sessionId !== undefined) undoNotes.delete(request.sessionId);
    const actionApprovals = new ActionApprovalManager({
      onProposal(proposal) {
        const mainWindow = context.mainWindow();
        if (!mainWindow || mainWindow.isDestroyed()) {
          throw new ActionApprovalError('The approval window is unavailable; nothing was run or opened.');
        }
        mainWindow.webContents.send('vyomara:action-proposed', proposal);
      },
    });
    chat.activeActionApproval = actionApprovals;
    const send = (channel: string, payload: unknown): void => {
      const mainWindow = context.mainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
    };
    // Voice requests are read aloud clause by clause while the reply is written.
    // Deep work speaks nothing (spec §9.2): the reply comes as text only.
    const live = request.voice && !deps.deepWork() ? speaking.startLive(request.requestId) : undefined;
    // Speak first, then work: a task hears "Haan, ek second." at once, not after the model's first step.
    const opening = live ? requestAcknowledgement(isSmallTalk(request.prompt)) : undefined;
    if (live && opening) {
      live.spoke = true;
      live.lastSpokenAt = Date.now();
      speaking.echo.noteSpoken(opening);
      live.queue.enqueue(opening);
    }
    let replaced = false;
    try {
      const result = await runRequest(
        undoNote === undefined ? request.prompt : `${undoNote}\n\n${request.prompt}`,
        controller.signal,
        desktopConfig,
        deps.logger(),
        {
          ...(request.sessionId === undefined ? {} : { sessionId: request.sessionId }),
          ...(request.voice ? { voice: true } : {}),
          ...(request.planOnly ? { planOnly: true } : {}),
          ...(request.incognito ? { incognito: true } : {}),
          ...(request.images ? { images: request.images } : {}),
          ...(queued ? { taskId: queued.id } : {}),
          persona: assistant.persona,
          ...(assistant.character === undefined ? {} : { character: assistant.character }),
          characters: { ...assistant.characters },
          twinDataFolder: deps.twinDataFolder,
          ...(speaking.runner.naturalVoiceReady ? { devanagariVoice: true } : {}),
          onText: text => {
            send('vyomara:chat-text', { requestId: request.requestId, text });
            if (live) for (const clause of live.clauses.push(text)) {
              live.spoke = true;
              live.lastSpokenAt = Date.now();
              speaking.echo.noteSpoken(clause);
              live.queue.enqueue(clause);
            }
          },
          // onText carries only clauses the leak check vetted (spec §4.2). After a
          // refusal the answer was regenerated or deflected, or the backstop
          // blocked the finished reply: drop what is queued and say `text`.
          // The renderer swaps the streamed text for `result.response` at the end.
          onReplyReplaced: text => {
            if (!live) return;
            replaced = true;
            void live.queue.cancel();
            speaking.stop();
            void speaking.say(text);
          },
          onToolActivity: activity => {
            send('vyomara:tool-activity', { requestId: request.requestId, ...activity });
            // Speak first, then work: a short line when the first tool starts and nothing was said yet.
            if (live && !live.spoke && activity.status === 'running') {
              live.spoke = true;
              live.lastSpokenAt = Date.now();
              const line = acknowledgementFor(activity.toolId, activity.label, personaFor(assistant.persona).gender, deskHelper);
              speaking.echo.noteSpoken(line);
              live.queue.enqueue(line);
            } else if (live && activity.status === 'running' && !live.queue.busy && Date.now() - live.lastSpokenAt > PROGRESS_SPACING_MS) {
              // A long job: a short spoken update instead of silence.
              live.lastSpokenAt = Date.now();
              const line = progressLineFor(activity.toolId, activity.label, personaFor(assistant.persona).gender, deskHelper);
              speaking.echo.noteSpoken(line);
              live.queue.enqueue(line);
            }
          },
          onPlan: steps => send('vyomara:plan', { requestId: request.requestId, steps }),
          ...deps.toolOptions(desktopConfig, approvals, actionApprovals),
        },
      );
      changeJournal.setSession(request.requestId, result.sessionId);
      // Spec §8 door: the twin called by name answered and is now the active twin.
      if (result.answeredBy !== assistant.persona) {
        assistant.persona = result.answeredBy;
        pip.setTitle(personaFor(result.answeredBy).name);
        void assistant.save().catch(() => console.error(JSON.stringify({ event: 'persona.save_failed' })));
      }
      if (live && !replaced) speaking.finishLive(live);
      return { ...result, ...(live ? { spokenLive: true } : {}) };
    } catch (error) {
      if (live) void live.queue.cancel();
      throw new Error(publicErrorMessage(error));
    } finally {
      chat.activeRequest = undefined;
      chat.activeFileOperationApproval = undefined;
      chat.activeActionApproval = undefined;
      chat.activeProposals.clear();
    }
  });

  ipcMain.handle('vyomara:chat-cancel', () => {
    if (!chat.activeRequest) return false;
    chat.activeRequest.abort();
    return true;
  });
}
