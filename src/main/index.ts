import { existsSync } from 'node:fs';
import { ChromeBrowser } from '../connectors/chrome.ts';
import { MacSystemControl } from '../connectors/mac/system-control.ts';
import { MacMail } from '../connectors/mac/mail.ts';
import { MacPlanner } from '../connectors/mac/planner.ts';
import { ExclusiveImageJobs, MfluxImageEngine } from '../engines/image.ts';
import { canShowDiff, VSCodeDiffPreview } from '../connectors/vscode/diff.ts';
import { ChangeJournal } from '../desktop/change-journal.ts';
import { personaFor } from '../core/persona.ts';
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Notification, session, shell } from 'electron';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  readModelSettings,
  withSavedModelSettings,
  primeModel,
  createTalkerProvider,
  runRequest,
  withMode,
  FarmaanLine,
  submitTask,
  cancelSubmittedTask,
} from '../app/application.ts';
import type { RequestOptions, SavedModelSettings } from '../app/application.ts';
import type { DesktopChatRequest, DesktopFileOperationProposal } from '../desktop/contracts.ts';
import { coarenaHelper, loadConfig, validateOllamaModel, withCloudHelper } from '../config/config.ts';
import type { CloudHelperConfig } from '../config/config.ts';
import { OllamaProvider } from '../engines/llm/index.ts';
import { SqliteStore } from '../storage/sqlite-store.ts';
import { UsageSampler } from '../connectors/mac/usage-sampler.ts';
import type { Logger } from '../types.ts';
import type { AppConfig } from '../config/config.ts';
import type { DiagnosticEvent } from '../diagnostics/logger.ts';
import {
  isTrustedPageRequest,
  parseDesktopChatRequest,
} from '../desktop/validation.ts';
import {
  FileOperationApprovalManager,
} from '../desktop/file-operation-approval.ts';
import { ActionApprovalError, ActionApprovalManager } from '../desktop/action-approval.ts';
import { MacApplicationLauncher } from '../connectors/mac/launcher.ts';
import { McpManager, readMcpConfig } from '../connectors/mcp/client.ts';
import { ShellCommandRunner } from '../connectors/shell/runner.ts';
import { HttpWebClient } from '../connectors/web/client.ts';
import { FullControlApproval } from '../desktop/full-control.ts';
import { isSmallTalk } from '../agent/index.ts';
import { deskHelper } from '../empire/desks/index.ts';
import { registerTaskIpc } from './ipc/tasks.ts';
import { registerFarmaanLineIpc, type DesktopFarmaanLine } from './ipc/farmaan-line.ts';
import { registerSkillIpc } from './ipc/skills.ts';
import { registerTraceIpc } from './ipc/traces.ts';
import { registerSessionIpc } from './ipc/sessions.ts';
import { registerMemoryIpc } from './ipc/memory.ts';
import { registerAssistantIpc } from './ipc/assistant.ts';
import { registerIdentityIpc } from './ipc/identity.ts';
import { registerTwinStateIpc } from './ipc/twin-state.ts';
import { registerPermissionIpc } from './ipc/permissions.ts';
import { registerCloudHelperIpc } from './ipc/cloud-helper.ts';
import { registerOnboardingIpc } from './ipc/onboarding.ts';
import { registerFeedbackIpc } from './ipc/feedback.ts';
import { registerEnginesIpc } from './ipc/engines.ts';
import { registerProactiveIpc } from './ipc/proactive.ts';
import { ProactiveService } from './services/proactive.ts';
import { breakCandidate } from '../empire/governance/proactive.ts';
import { OnboardingStore } from './services/onboarding.ts';
import { registerWorkModeIpc } from './ipc/work-mode.ts';
import { WorkModeService } from './services/work-mode.ts';
import { cancelModelPull, registerModelIpc } from './ipc/models.ts';
import { registerPipIpc } from './ipc/pip.ts';
import { registerSpeakingIpc } from './ipc/speaking.ts';
import { Speaking } from './services/speaking.ts';
import { registerHearingIpc } from './ipc/hearing.ts';
import { Hearing } from './services/hearing.ts';
import { registerApprovalIpc } from './ipc/approvals.ts';
import { PipWindow } from './windows/pip-window.ts';
import { createMainWindow } from './windows/main-window.ts';
import { ollamaProvider } from './services/models.ts';
import { PermissionsService } from './services/permissions.ts';
import { CloudHelperService } from './services/cloud-helper.ts';
import { AssistantState } from './services/assistant-state.ts';
import { IdentityStore } from './services/identity-store.ts';
import { BackgroundScheduler } from './services/scheduler.ts';
import type { MainContext } from './context.ts';
import { publicErrorMessage } from './errors.ts';
import { acknowledgementFor, progressLineFor, REQUEST_ACKNOWLEDGEMENT, requestAcknowledgement } from '../voice/shared/acknowledgement.ts';

/** At most one spoken progress update this often during a long job. */
const PROGRESS_SPACING_MS = 9_000;

let mainWindow: BrowserWindow | undefined;
/** The mini controller window shown over other apps while the main window is away. */
let quitting = false;
let activeRequest: AbortController | undefined;
/**
 * Farmaans sent while one runs wait here (ADR-0040): at most five, first in first out,
 * each a `submitted` ledger row. The running request is never in the line.
 */
const farmaanLine: DesktopFarmaanLine = new FarmaanLine({
  submit: prompt => (config ? submitTask(config, { twin: assistant.persona, text: prompt }) : undefined),
  cancel: id => { if (config) cancelSubmittedTask(config, id); },
});
let activeFileOperationApproval: FileOperationApprovalManager | undefined;
let activeActionApproval: ActionApprovalManager | undefined;
const shellCommandRunner = new ShellCommandRunner();
/** The user's MCP servers (mcp.json in the data folder), started at launch. */
const mcpManager = new McpManager();
const mcpAllowed = new Set<string>();
const permissions = new PermissionsService(join(app.getPath('userData'), 'permissions.json'));
/** The owner's cloud helper switch (ADR-0035), off by default; it decides for desktop requests. */
const cloudHelper = new CloudHelperService(join(app.getPath('userData'), 'cloud.json'));
/** The owner's work mode (spec §9.2): Voice + work or Deep work, saved in mode.json. */
const workMode = new WorkModeService(join(app.getPath('userData'), 'mode.json'));
const hearing = new Hearing({ dataFolder: app.getPath('userData'), mainWindow: () => mainWindow });
const speaking = new Speaking({
  dataFolder: app.getPath('userData'),
  mainWindow: () => mainWindow,
  gender: () => personaFor(assistant.persona).gender,
});
/** Approved file changes per request, so "undo karo" can put them back. */
/** Drives the user's Chrome for the browser tool, when Chrome is installed. */
const chromeBrowser = existsSync('/Applications/Google Chrome.app') ? new ChromeBrowser() : undefined;
const macSystemControl = process.platform === 'darwin' ? new MacSystemControl() : undefined;
const macPlanner = process.platform === 'darwin' ? new MacPlanner() : undefined;
const macMail = process.platform === 'darwin' ? new MacMail() : undefined;

/** Spec §9.2 "Image job": one picture at a time; the talker leaves memory first and is warmed again after. */
let imageQueue: ExclusiveImageJobs | undefined;
function imageJobs(current: AppConfig): ExclusiveImageJobs {
  imageQueue ??= new ExclusiveImageJobs(new MfluxImageEngine({ model: current.imageEngine?.model ?? 'schnell' }), {
    before: async () => {
      if (current.talkerModel !== undefined) await createTalkerProvider(current, current.talkerModel).unload(AbortSignal.timeout(5_000));
    },
    after: async () => {
      if (current.talkerModel !== undefined) await createTalkerProvider(current, current.talkerModel).warmUp(AbortSignal.timeout(60_000));
    },
  });
  return imageQueue;
}
/** Records per-app screen time locally while the app runs (screen_time tool, break nudges). */
let usageStore: SqliteStore | undefined;
let usageSampler: UsageSampler | undefined;
const changeJournal = new ChangeJournal({ moveToTrash: path => shell.trashItem(path) });
/** Told to the model on the next request in a session after an undo. */
const undoNotes = new Map<string, string>();
/** Shows proposed file changes as diffs in VS Code (created once the app is ready). */
let diffPreview: VSCodeDiffPreview | undefined;
/** File changes waiting for review in the current request, by id. */
const activeProposals = new Map<string, DesktopFileOperationProposal>();
const macApplicationLauncher = process.platform === 'darwin'
  ? new MacApplicationLauncher()
  : undefined;
/** Which assistant answers and speaks: a lead (Vyom, Vyomara) or a specialist. */
const assistant = new AssistantState(join(app.getPath('userData'), 'assistant.json'));
const pip = new PipWindow({
  dataFolder: app.getPath('userData'),
  mainWindow: () => mainWindow,
  quitting: () => quitting,
  title: () => personaFor(assistant.persona).name,
});
let config: AppConfig | undefined;
const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (hasSingleInstanceLock) {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
} else {
  app.quit();
}

function createDesktopLogger(): Logger {
  const emit = (event: DiagnosticEvent): void => {
    console.error(JSON.stringify({ timestamp: new Date().toISOString(), ...event }));
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('vyomara:activity', event);
    }
  };
  return {
    emit,
    failure() {
      emit({ event: 'request.failed', code: 'request.failed' });
    },
  };
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow({
      quitting: () => quitting,
      pip,
      onClosed: window => {
        if (mainWindow === window) {
          mainWindow = undefined;
          activeRequest?.abort();
          // Nobody is left to see the line: the waiting farmaans are canceled, not run unseen.
          farmaanLine.clear();
        }
      },
    });
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  app.focus({ steal: true });
}

function registerVoiceShortcut(): void {
  // Option+Space toggles listening from any app; fall back if another app owns it.
  for (const accelerator of ['Alt+Space', 'Alt+Shift+Space']) {
    const registered = globalShortcut.register(accelerator, () => {
      mainWindow?.webContents.send('vyomara:pip-command', { type: 'toggle-listening' });
      pip.show();
    });
    if (registered) {
      console.error(JSON.stringify({ event: 'shortcut.registered', accelerator }));
      return;
    }
  }
}

/** Chat requests get the whole Mac, not only the configured roots. */
function desktopConfigFor(current: AppConfig): AppConfig {
  // The cloud helper follows the owner's switch, not the environment: off means no cloud call.
  // Priming and requests both come through here, so the roster stays the same until the switch flips.
  // The work mode too (spec §9.2): requests, priming and warm-up apply it with withMode.
  return withCloudHelper({ ...current, filesystemAllowedRoots: ['/'], mode: workMode.mode }, cloudHelper.enabled, cloudHelper.activeHelper());
}

/** Tools of a desktop chat request; priming must use the same ones, or the cached prompt does not match. */
function desktopToolOptions(
  desktopConfig: AppConfig,
  approvals: FileOperationApprovalManager,
  actionApprovals: ActionApprovalManager,
): Pick<RequestOptions, 'includeFilesystemTools' | 'fileOperationApproval' | 'actions'> {
  // Full control: edits apply at once, and everyday actions run without a card.
  if (permissions.fullControl) approvals.approveEditsAutomatically();
  return {
    includeFilesystemTools: true,
    fileOperationApproval: approvals,
    actions: {
      approval: new FullControlApproval(actionApprovals, () => permissions.fullControl),
      approvalMemory: permissions.memory,
      commandRunner: shellCommandRunner,
      ...(macApplicationLauncher ? { launcher: macApplicationLauncher } : {}),
      web: new HttpWebClient(desktopConfig.searxngUrl === undefined ? {} : { searxngUrl: desktopConfig.searxngUrl }),
      ...(chromeBrowser ? { browser: chromeBrowser } : {}),
      ...(macSystemControl ? { system: macSystemControl } : {}),
      ...(macPlanner ? { planner: macPlanner } : {}),
      ...(macMail ? { mail: macMail } : {}),
      ...(desktopConfig.imageEngine ? { image: imageJobs(desktopConfig) } : {}),
      ...(usageStore ? { usage: { usageSince: (day: string) => usageStore!.appUsageSince(day) } } : {}),
      mcp: mcpManager,
      mcpAllowed,
    },
  };
}

let activePrime: AbortController | undefined;

/**
 * Load the chosen model in the background, then let it read a new chat's
 * system prompt and tools (~8,000 tokens, ~45 s on a 14B model), so the
 * first message does not wait for either. Runs again when the model,
 * context size, or assistant changes, since those change the prompt.
 */
function warmUpModel(current: AppConfig | undefined): void {
  if (!current || current.provider !== 'ollama') return;
  activePrime?.abort();
  const controller = new AbortController();
  activePrime = controller;
  const desktopConfig = desktopConfigFor(current);
  const refuse = (): never => { throw new Error('Priming never runs tools.'); };
  // The mode's worker and talker (Deep work: the deep model, no talker).
  const worker = withMode(desktopConfig);
  void new OllamaProvider({
    baseUrl: worker.ollamaBaseUrl,
    model: worker.ollamaModel,
    numCtx: worker.ollamaNumCtx,
  }).warmUp(AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]))
    .then(() => controller.signal.aborted ? undefined : primeModel(desktopConfig, createDesktopLogger(), AbortSignal.any([controller.signal, AbortSignal.timeout(180_000)]), {
      persona: assistant.persona,
      ...(assistant.character === undefined ? {} : { character: assistant.character }),
      twinDataFolder: app.getPath('userData'),
      ...desktopToolOptions(
        desktopConfig,
        new FileOperationApprovalManager({ config: desktopConfig, onProposal: refuse, moveToTrash: refuse }),
        new ActionApprovalManager({ onProposal: refuse }),
      ),
    }))
    // The talker answers small talk (ADR-0034); load it too, so the first "hi" is not a cold start.
    .then(() => controller.signal.aborted || worker.talkerModel === undefined
      ? undefined
      : createTalkerProvider(worker, worker.talkerModel).warmUp(AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)])))
    .catch(() => undefined)
    .finally(() => { if (activePrime === controller) activePrime = undefined; });
}

ipcMain.handle('vyomara:chat-send', async (_event, input: unknown) => {
  if (!config) throw new Error('Application configuration is unavailable.');
  const parsed = parseDesktopChatRequest(input, config.maxInputChars);
  // One request at a time (one GPU). The renderer puts a farmaan sent meanwhile in the line instead.
  if (activeRequest) throw new Error('A request is already in progress.');
  // ADR-0040: the line runs first in, first out; a queued farmaan runs the words it was queued with.
  if (parsed.queuedTaskId === undefined && farmaanLine.size > 0) throw new Error('Farmaans are waiting in line; this one joins the line too.');
  const queued = parsed.queuedTaskId === undefined ? undefined : farmaanLine.takeHead(parsed.queuedTaskId);
  if (parsed.queuedTaskId !== undefined && !queued) throw new Error('That farmaan is no longer next in line.');
  // Only the conversation and request id come from the renderer; words and switches are the ones queued.
  const request: DesktopChatRequest = queued
    ? { requestId: parsed.requestId, ...(parsed.sessionId ? { sessionId: parsed.sessionId } : {}), prompt: queued.prompt, ...queued.options }
    : parsed;

  const controller = new AbortController();
  activeRequest = controller;
  // The owner comes first: a background job (diary, drift probes) stops and runs again later.
  backgroundScheduler.interrupt();
  const desktopConfig = desktopConfigFor(config);
  const approvals = new FileOperationApprovalManager({
    config: desktopConfig,
    onProposal(proposal) {
      if (!mainWindow || mainWindow.isDestroyed()) {
        throw new Error('The review window is unavailable; no file operation was performed.');
      }
      mainWindow.webContents.send('vyomara:file-operation-proposed', proposal);
      activeProposals.set(proposal.id, proposal);
      // The owner reads code in VS Code: when it is open, show the change there too.
      const preview = diffPreview;
      if (preview && canShowDiff(proposal)) {
        void preview.isVSCodeRunning()
          .then(running => (running ? preview.open(proposal) : undefined))
          .catch(() => console.error(JSON.stringify({ event: 'diff-preview.failed' })));
      }
    },
    moveToTrash: path => shell.trashItem(path),
    onApplied: entry => changeJournal.record(request.requestId, entry),
  });
  activeFileOperationApproval = approvals;
  changeJournal.begin(request.requestId, request.sessionId);
  // After an undo, the model must know its earlier changes are gone.
  const undoNote = request.sessionId === undefined ? undefined : undoNotes.get(request.sessionId);
  if (request.sessionId !== undefined) undoNotes.delete(request.sessionId);
  const actionApprovals = new ActionApprovalManager({
    onProposal(proposal) {
      if (!mainWindow || mainWindow.isDestroyed()) {
        throw new ActionApprovalError('The approval window is unavailable; nothing was run or opened.');
      }
      mainWindow.webContents.send('vyomara:action-proposed', proposal);
    },
  });
  activeActionApproval = actionApprovals;
  const send = (channel: string, payload: unknown): void => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
  };
  // Voice requests are read aloud clause by clause while the reply is written.
  // Deep work speaks nothing (spec §9.2): the reply comes as text only.
  const live = request.voice && workMode.mode !== 'deep' ? speaking.startLive(request.requestId) : undefined;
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
      createDesktopLogger(),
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
        twinDataFolder: app.getPath('userData'),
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
        ...desktopToolOptions(desktopConfig, approvals, actionApprovals),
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
    activeRequest = undefined;
    activeFileOperationApproval = undefined;
    activeActionApproval = undefined;
    activeProposals.clear();
  }
});

ipcMain.handle('vyomara:chat-cancel', () => {
  if (!activeRequest) return false;
  activeRequest.abort();
  return true;
});

const mainContext: MainContext = {
  config: () => config,
  setConfig: next => {
    config = next;
  },
  busy: () => activeRequest !== undefined,
  mainWindow: () => mainWindow,
};
registerTaskIpc(mainContext);
registerFarmaanLineIpc(mainContext, farmaanLine);
registerSkillIpc(mainContext);
registerTraceIpc(mainContext);
registerSessionIpc(mainContext);
registerMemoryIpc(mainContext);
registerPermissionIpc(mainContext, permissions);
registerCloudHelperIpc(mainContext, cloudHelper, () => warmUpModel(config));
registerWorkModeIpc(mainContext, workMode, () => assistant.persona, () => warmUpModel(config));
registerModelIpc(mainContext, warmUpModel);
registerPipIpc(mainContext, pip, showMainWindow);
registerSpeakingIpc(mainContext, speaking, () => workMode.mode === 'deep');
registerFeedbackIpc(mainContext);
registerEnginesIpc(mainContext);
registerOnboardingIpc(mainContext, new OnboardingStore(join(app.getPath('userData'), 'onboarding.json')));
registerHearingIpc(mainContext, hearing, speaking);
registerApprovalIpc(mainContext, {
  fileApproval: () => activeFileOperationApproval,
  actionApproval: () => activeActionApproval,
  proposals: activeProposals,
  diffPreview: () => diffPreview,
  changeJournal,
  undoNotes,
});
registerAssistantIpc(mainContext, assistant, persona => {
  pip.setTitle(personaFor(persona).name);
});
registerIdentityIpc(mainContext, new IdentityStore(app.getPath('userData')));
registerTwinStateIpc(mainContext);
const backgroundScheduler = new BackgroundScheduler({
  config: () => config,
  twinDataFolder: app.getPath('userData'),
  isBusy: () => activeRequest !== undefined || hearing.listening || hearing.dictating || speaking.live !== undefined,
});

// Spec §11: the only way a twin speaks first (capped, quiet hours, off switch, no pressure).
const proactive = new ProactiveService({
  path: join(app.getPath('userData'), 'proactive.json'),
  isBusy: () => activeRequest !== undefined || hearing.dictating || speaking.live !== undefined,
  twinName: () => personaFor(assistant.persona).name,
  ...(macPlanner ? { planner: macPlanner } : {}),
  deliver: candidate => {
    new Notification({ title: candidate.title, body: candidate.text }).show();
    const window = mainWindow;
    if (window && !window.isDestroyed()) window.webContents.send('vyomara:proactive', { title: candidate.title, text: candidate.text, twin: assistant.persona });
  },
});
registerProactiveIpc(mainContext, proactive);

app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return;
  diffPreview = new VSCodeDiffPreview({ previewRoot: join(app.getPath('userData'), 'diff-previews') });
  void diffPreview.clear().catch(() => undefined);
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const audioOnlyRequest = 'mediaTypes' in details &&
      details.mediaTypes?.includes('audio') === true &&
      details.mediaTypes.every(mediaType => mediaType === 'audio');
    // Only Vyomara's own page may use the microphone. Chromium reports file
    // pages with the origin "file:///", so also check the exact page URL.
    const requestingUrl = 'requestingUrl' in details && typeof details.requestingUrl === 'string' ? details.requestingUrl : '';
    const trustedOrigin = isTrustedPageRequest(
      requestingUrl,
      pathToFileURL(fileURLToPath(new URL('../renderer/index.html', import.meta.url))).href,
      process.env.ELECTRON_RENDERER_URL,
    );
    const allowed = webContents === mainWindow?.webContents &&
      permission === 'media' &&
      audioOnlyRequest &&
      trustedOrigin;
    if (!allowed) {
      console.error(JSON.stringify({ event: 'permission.denied', permission, requestingUrl: requestingUrl.split('#')[0] }));
    }
    callback(allowed);
  });
  try {
    const loaded = loadConfig(process.env);
    let saved: SavedModelSettings = {};
    try {
      saved = readModelSettings(loaded);
      if (saved.model) validateOllamaModel(saved.model);
    } catch {
      saved = {};
    }
    // Choices made in the app's Models panel take precedence over the environment.
    config = { ...withSavedModelSettings(loaded, saved), filesystemAllowedRoots: ['/'] };
    // Restores the chosen speech model. Listening itself never resumes on launch:
    // an open conversation hears everything, so it starts only when the user presses the orb.
    await hearing.loadPreference();
    await assistant.load();
    // Screen time stays on this Mac: sampled only while the app runs, written to the local database.
    try {
      const store = new SqliteStore(config.dataDirectory);
      usageStore = store;
      usageSampler = new UsageSampler({
        record: sample => store.addAppUsage(sample.day, sample.app, sample.seconds),
        // A long sitting goes through the proactive gate (cap, quiet hours, off switch).
        nudge: seconds => void proactive.offer(breakCandidate(personaFor(assistant.persona).name, seconds, new Date())),
      });
      usageSampler.start();
    } catch {
      console.error(JSON.stringify({ event: 'usage.sampler-start-failed' }));
    }
    await permissions.load();
    // A malformed key counts as no key here: the switch then says the key is missing.
    let helper: CloudHelperConfig | undefined;
    try {
      helper = coarenaHelper(process.env);
    } catch {
      helper = undefined;
    }
    await cloudHelper.load(helper);
    await workMode.load(loaded.mode ?? 'normal');
    backgroundScheduler.start(config.dataDirectory);
    await proactive.load();
    proactive.start();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Configuration is invalid.';
    dialog.showErrorBox('Vyomara configuration error', message);
    app.quit();
    return;
  }

  mainWindow = createMainWindow({
      quitting: () => quitting,
      pip,
      onClosed: window => {
        if (mainWindow === window) {
          mainWindow = undefined;
          activeRequest?.abort();
          // Nobody is left to see the line: the waiting farmaans are canceled, not run unseen.
          farmaanLine.clear();
        }
      },
    });
  warmUpModel(config);
  // Maya loads a 3.3 GB model (~25 s): load it now, not on the first reply.
  // Then the fixed acknowledgement is synthesized once per voice, so it plays at once.
  if (speaking.voice.engine === 'maya' && speaking.voice.ready) {
    void speaking.voice.synthesize('हाँ।', 'female', AbortSignal.timeout(180_000))
      .then(file => rm(file, { force: true }))
      .catch(() => undefined)
      .then(() => speaking.warmLines([REQUEST_ACKNOWLEDGEMENT]))
      .catch(() => undefined);
  } else {
    void speaking.warmLines([REQUEST_ACKNOWLEDGEMENT]).catch(() => undefined);
  }
  // MCP servers start in the background; their tools change the prompt, so prime again once they are ready.
  const startupConfig = config;
  void readMcpConfig(startupConfig.dataDirectory)
    .then(async servers => {
      if (Object.keys(servers).length === 0) return;
      await mcpManager.start(servers);
      console.error(JSON.stringify({ event: 'mcp.started', servers: mcpManager.status().map(server => ({ name: server.name, state: server.state, tools: server.tools })) }));
      warmUpModel(config);
    })
    .catch(error => console.error(JSON.stringify({ event: 'mcp.config-invalid', message: error instanceof Error ? error.message : 'unknown' })));
  app.on('activate', () => showMainWindow());
  registerVoiceShortcut();
  await pip.loadEnabled();
  try {
    await pip.create();
  } catch {
    console.error(JSON.stringify({ event: 'pip.create-failed' }));
  }
});

/** Set once the model has been asked to leave memory on quit. */
let modelReleased = false;

app.on('will-quit', event => {
  // With Vyomara closed, the model should not keep its memory (it is kept
  // loaded for 30 minutes while the app runs). Wait up to 2 s for Ollama.
  if (!modelReleased && config?.provider === 'ollama') {
    modelReleased = true;
    event.preventDefault();
    // The mode's models: in Deep work that is the deep model (and no talker).
    const loaded = withMode(desktopConfigFor(config));
    // The talker too: otherwise it would stay loaded for hours after Vyomara quits.
    const talker = loaded.talkerModel === undefined ? Promise.resolve() : createTalkerProvider(loaded, loaded.talkerModel).unload(AbortSignal.timeout(2_000));
    void Promise.allSettled([ollamaProvider(loaded).unload(AbortSignal.timeout(2_000)), talker]).finally(() => app.quit());
    return;
  }
  globalShortcut.unregisterAll();
  void diffPreview?.clear().catch(() => undefined);
});

app.on('before-quit', () => {
  quitting = true;
  pip.destroy();
  activeRequest?.abort();
  farmaanLine.clear();
  cancelModelPull();
  activePrime?.abort();
  shellCommandRunner.stopAll();
  mcpManager.stopAll();
  speaking.runner.stop();
  hearing.stop();
  usageSampler?.stop();
  backgroundScheduler.stop();
  proactive.stop();
  speaking.voice.stop();
  try { usageStore?.close(); } catch { /* already closed */ }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
