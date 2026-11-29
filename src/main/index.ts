import { existsSync } from 'node:fs';
import { ChromeBrowser } from '../connectors/chrome.ts';
import { MacSystemControl } from '../connectors/mac/system-control.ts';
import { canShowDiff, VSCodeDiffPreview } from '../connectors/vscode/diff.ts';
import { ChangeJournal } from '../desktop/change-journal.ts';
import { personaFor } from '../core/persona.ts';
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Notification, session, shell, systemPreferences } from 'electron';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  readModelSettings,
  withSavedModelSettings,
  primeModel,
  createTalkerProvider,
  runRequest,
} from '../app/application.ts';
import type { RequestOptions, SavedModelSettings } from '../app/application.ts';
import type { DesktopFileOperationProposal } from '../desktop/contracts.ts';
import { loadConfig, validateOllamaModel } from '../config/config.ts';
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
import { isSpeechModelId, LocalSpeechError, LocalWhisperRunner, resolveWhisperBinary, SPEECH_MODEL_IDS, SPEECH_MODELS } from '../engines/stt/local-whisper.ts';
import { FullControlApproval } from '../desktop/full-control.ts';
import { teamMemberName } from '../agent/team.ts';
import { registerTaskIpc } from './ipc/tasks.ts';
import { registerSessionIpc } from './ipc/sessions.ts';
import { registerMemoryIpc } from './ipc/memory.ts';
import { registerAssistantIpc } from './ipc/assistant.ts';
import { registerPermissionIpc } from './ipc/permissions.ts';
import { cancelModelPull, registerModelIpc } from './ipc/models.ts';
import { registerPipIpc } from './ipc/pip.ts';
import { registerSpeakingIpc } from './ipc/speaking.ts';
import { Speaking } from './services/speaking.ts';
import { registerApprovalIpc } from './ipc/approvals.ts';
import { PipWindow } from './windows/pip-window.ts';
import { createMainWindow } from './windows/main-window.ts';
import { ollamaProvider } from './services/models.ts';
import { PermissionsService } from './services/permissions.ts';
import { AssistantState } from './services/assistant-state.ts';
import type { MainContext } from './context.ts';
import { publicErrorMessage } from './errors.ts';
import { acknowledgementFor, progressLineFor } from '../voice/shared/acknowledgement.ts';

/** At most one spoken progress update this often during a long job. */
const PROGRESS_SPACING_MS = 9_000;
import type { SpeechModelId } from '../engines/stt/local-whisper.ts';
import { LocalWhisperServer, resolveWhisperServer } from '../engines/stt/whisper-server.ts';
import type { LocalWhisperEvent } from '../engines/stt/local-whisper.ts';

let mainWindow: BrowserWindow | undefined;
/** The mini controller window shown over other apps while the main window is away. */
let quitting = false;
let activeRequest: AbortController | undefined;
let activeFileOperationApproval: FileOperationApprovalManager | undefined;
let activeActionApproval: ActionApprovalManager | undefined;
const shellCommandRunner = new ShellCommandRunner();
/** The user's MCP servers (mcp.json in the data folder), started at launch. */
const mcpManager = new McpManager();
const mcpAllowed = new Set<string>();
const permissions = new PermissionsService(join(app.getPath('userData'), 'permissions.json'));
const speaking = new Speaking({
  dataFolder: app.getPath('userData'),
  mainWindow: () => mainWindow,
  gender: () => personaFor(assistant.persona).gender,
});
/** Approved file changes per request, so "undo karo" can put them back. */
/** Drives the user's Chrome for the browser tool, when Chrome is installed. */
const chromeBrowser = existsSync('/Applications/Google Chrome.app') ? new ChromeBrowser() : undefined;
const macSystemControl = process.platform === 'darwin' ? new MacSystemControl() : undefined;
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
/** Keeps the speech model loaded while listening is on. */
const whisperServer = new LocalWhisperServer();
const macApplicationLauncher = process.platform === 'darwin'
  ? new MacApplicationLauncher()
  : undefined;
let localWhisperRunner: LocalWhisperRunner | undefined;
let voiceListeningEnabled = false;
/** Tap-to-dictate recording into a message box is in progress. */
let dictationActive = false;
/** Speech-recognition model in use; "best" handles Hindi, English, and mixed speech. */
let speechModel: SpeechModelId = 'fast';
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

function speechModelDirectory(): string {
  return join(app.getPath('userData'), 'speech-models');
}

function getLocalWhisperRunner(): LocalWhisperRunner {
  const binaryPath = resolveWhisperBinary();
  if (localWhisperRunner && localWhisperRunner.model.id !== speechModel && !localWhisperRunner.isListening) {
    localWhisperRunner = undefined;
  }
  localWhisperRunner ??= new LocalWhisperRunner({
    modelDirectory: speechModelDirectory(),
    model: speechModel,
    ...(binaryPath === undefined ? {} : { binaryPath }),
  });
  return localWhisperRunner;
}

async function speechStatus() {
  const runner = getLocalWhisperRunner();
  const models = await Promise.all(SPEECH_MODEL_IDS.map(id => SPEECH_MODELS[id]).map(async model => ({
    id: model.id,
    label: model.label,
    approxMegabytes: model.approxMegabytes,
    ready: await new LocalWhisperRunner({ modelDirectory: speechModelDirectory(), model: model.id }).modelAvailable(),
  })));
  return {
    modelReady: await runner.modelAvailable(),
    runtimeAvailable: resolveWhisperServer() !== undefined,
    listeningEnabled: voiceListeningEnabled,
    model: speechModel,
    models,
  };
}

function emitSpeechEvent(event: LocalWhisperEvent): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('vyomara:speech-recognition-event', event);
  }
}

function voicePreferencePath(): string {
  return join(app.getPath('userData'), 'voice-preferences.json');
}

async function saveVoiceListeningPreference(enabled: boolean): Promise<void> {
  const path = voicePreferencePath();
  await mkdir(join(app.getPath('userData')), { recursive: true, mode: 0o700 });
  const temporaryPath = `${path}.tmp`;
  // Remember whether this choice was made with the Hinglish model available, so it is not switched back automatically.
  const chosenWithHinglish = await new LocalWhisperRunner({ modelDirectory: speechModelDirectory(), model: 'hinglish' }).modelAvailable().catch(() => false);
  await writeFile(temporaryPath, JSON.stringify({ enabled, model: speechModel, chosenWithHinglish }), { encoding: 'utf8', mode: 0o600 });
  await rename(temporaryPath, path);
}

async function readVoiceListeningPreference(): Promise<boolean> {
  let saved: { enabled?: unknown; model?: unknown; chosenWithHinglish?: unknown } = {};
  try {
    const value: unknown = JSON.parse(await readFile(voicePreferencePath(), 'utf8'));
    if (typeof value !== 'object' || value === null || !('enabled' in value) || typeof value.enabled !== 'boolean') {
      throw new Error('Saved voice-listening preference is invalid.');
    }
    saved = value as { enabled?: unknown; model?: unknown; chosenWithHinglish?: unknown };
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  if (isSpeechModelId(saved.model)) speechModel = saved.model;
  // The Hinglish model hears Hindi and mixed speech far better (and ~5x faster)
  // than the others: use it whenever it is installed, unless the user picked
  // it away after it was installed.
  const hinglish = new LocalWhisperRunner({ modelDirectory: speechModelDirectory(), model: 'hinglish' });
  if (saved.model !== 'hinglish' && saved.chosenWithHinglish !== true && await hinglish.modelAvailable().catch(() => false)) speechModel = 'hinglish';
  else if (!isSpeechModelId(saved.model)) {
    // No choice saved yet: prefer the multilingual model when it is installed.
    const best = new LocalWhisperRunner({ modelDirectory: speechModelDirectory(), model: 'best' });
    if (await best.modelAvailable().catch(() => false)) speechModel = 'best';
  }
  return saved.enabled === true;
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
  return { ...current, filesystemAllowedRoots: ['/'] };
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
  void new OllamaProvider({
    baseUrl: current.ollamaBaseUrl,
    model: current.ollamaModel,
    numCtx: current.ollamaNumCtx,
  }).warmUp(AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]))
    .then(() => controller.signal.aborted ? undefined : primeModel(desktopConfig, createDesktopLogger(), AbortSignal.any([controller.signal, AbortSignal.timeout(180_000)]), {
      persona: assistant.persona,
      ...(assistant.character === undefined ? {} : { character: assistant.character }),
      ...desktopToolOptions(
        desktopConfig,
        new FileOperationApprovalManager({ config: desktopConfig, onProposal: refuse, moveToTrash: refuse }),
        new ActionApprovalManager({ onProposal: refuse }),
      ),
    }))
    // The talker answers small talk (ADR-0034); load it too, so the first "hi" is not a cold start.
    .then(() => controller.signal.aborted || current.talkerModel === undefined
      ? undefined
      : createTalkerProvider(current, current.talkerModel).warmUp(AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)])))
    .catch(() => undefined)
    .finally(() => { if (activePrime === controller) activePrime = undefined; });
}

ipcMain.handle('vyomara:chat-send', async (_event, input: unknown) => {
  if (!config) throw new Error('Application configuration is unavailable.');
  const request = parseDesktopChatRequest(input, config.maxInputChars);
  if (activeRequest) throw new Error('A request is already in progress.');

  const controller = new AbortController();
  activeRequest = controller;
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
  const live = request.voice ? speaking.startLive(request.requestId) : undefined;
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
        ...(request.images ? { images: request.images } : {}),
        persona: assistant.persona,
        ...(assistant.character === undefined ? {} : { character: assistant.character }),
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
        onToolActivity: activity => {
          send('vyomara:tool-activity', { requestId: request.requestId, ...activity });
          // Speak first, then work: a short line when the first tool starts and nothing was said yet.
          if (live && !live.spoke && activity.status === 'running') {
            live.spoke = true;
            live.lastSpokenAt = Date.now();
            const line = acknowledgementFor(activity.toolId, activity.label, personaFor(assistant.persona).gender, teamMemberName);
            speaking.echo.noteSpoken(line);
            live.queue.enqueue(line);
          } else if (live && activity.status === 'running' && !live.queue.busy && Date.now() - live.lastSpokenAt > PROGRESS_SPACING_MS) {
            // A long job: a short spoken update instead of silence.
            live.lastSpokenAt = Date.now();
            const line = progressLineFor(activity.toolId, activity.label, personaFor(assistant.persona).gender, teamMemberName);
            speaking.echo.noteSpoken(line);
            live.queue.enqueue(line);
          }
        },
        onPlan: steps => send('vyomara:plan', { requestId: request.requestId, steps }),
        ...desktopToolOptions(desktopConfig, approvals, actionApprovals),
      },
    );
    changeJournal.setSession(request.requestId, result.sessionId);
    if (live) speaking.finishLive(live);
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
registerSessionIpc(mainContext);
registerMemoryIpc(mainContext);
registerPermissionIpc(mainContext, permissions);
registerModelIpc(mainContext, warmUpModel);
registerPipIpc(mainContext, pip, showMainWindow);
registerSpeakingIpc(mainContext, speaking);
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

ipcMain.handle('vyomara:speech-setup-status', () => speechStatus());

ipcMain.handle('vyomara:speech-model-select', async (_event, input: unknown) => {
  if (!isSpeechModelId(input)) throw new Error('Choose a known speech model.');
  if (input === speechModel) return speechStatus();
  speechModel = input;
  localWhisperRunner = undefined;
  const runner = getLocalWhisperRunner();
  if (voiceListeningEnabled) {
    if (await runner.modelAvailable()) {
      await whisperServer.start(runner.modelPath, runner.model.language, undefined, await runner.ensureVadModel());
    } else {
      voiceListeningEnabled = false;
      whisperServer.stop();
      emitSpeechEvent({ type: 'stopped' });
    }
  }
  await saveVoiceListeningPreference(voiceListeningEnabled);
  return speechStatus();
});

ipcMain.handle('vyomara:speech-model-download', async () => {
  if (voiceListeningEnabled) throw new Error('Turn voice listening off before downloading the speech model.');
  try {
    await getLocalWhisperRunner().downloadModel(emitSpeechEvent);
  } catch (error) {
    console.error(JSON.stringify({
      event: 'speech.model-download-failed',
      message: error instanceof Error ? error.message : 'Unknown native speech startup error.',
    }));
    throw new Error(publicErrorMessage(error));
  }
});

/** Check the model, runtime, and microphone, then make sure the speech server is running. */
async function ensureSpeechServer(): Promise<void> {
  const runner = getLocalWhisperRunner();
  if (!await runner.modelAvailable()) throw new LocalSpeechError('Download the selected speech model (Models panel → Voice) first.');
  if (!resolveWhisperServer()) throw new LocalSpeechError('Install the local whisper.cpp runtime with `brew install whisper.cpp`, then restart Vyomara.');
  const microphoneStatus = systemPreferences.getMediaAccessStatus('microphone');
  const microphoneGranted = microphoneStatus === 'granted' ||
    (microphoneStatus === 'not-determined' && await systemPreferences.askForMediaAccess('microphone'));
  if (!microphoneGranted) {
    throw new LocalSpeechError(
      microphoneStatus === 'denied' || microphoneStatus === 'restricted'
        ? 'Microphone access is blocked. Enable it for Vyomara in System Settings > Privacy & Security > Microphone, then restart Vyomara.'
        : 'Microphone access was not granted. Allow it in the macOS prompt to use voice.',
    );
  }
  // VAD removes hallucinated words from noise; without it (download failed), voice still works.
  await whisperServer.start(runner.modelPath, runner.model.language, undefined, await runner.ensureVadModel());
}

/** Stop the speech server when neither hands-free listening nor dictation needs it. */
function releaseSpeechServer(): void {
  if (!voiceListeningEnabled && !dictationActive) whisperServer.stop();
}

ipcMain.handle('vyomara:speech-listening-set', async (_event, input: unknown) => {
  if (typeof input !== 'boolean') throw new Error('Voice listening must be explicitly enabled or disabled.');
  if (input) {
    try {
      // The renderer records phrases; the server keeps the model loaded to transcribe them.
      await ensureSpeechServer();
      voiceListeningEnabled = true;
      await saveVoiceListeningPreference(true);
      emitSpeechEvent({ type: 'listening' });
    } catch (error) {
      voiceListeningEnabled = false;
      releaseSpeechServer();
      throw new Error(publicErrorMessage(error));
    }
  } else {
    voiceListeningEnabled = false;
    releaseSpeechServer();
    speaking.runner.stop();
    await saveVoiceListeningPreference(false);
    emitSpeechEvent({ type: 'stopped' });
  }
  return speechStatus();
});

/** Tap-to-dictate: record into the message box, independent of hands-free listening. */
ipcMain.handle('vyomara:speech-dictation', async (event, input: unknown) => {
  if (event.sender !== mainWindow?.webContents) throw new Error('Speech request is invalid.');
  if (typeof input !== 'boolean') throw new Error('Dictation must be explicitly started or stopped.');
  if (input) {
    try {
      dictationActive = true;
      await ensureSpeechServer();
    } catch (error) {
      dictationActive = false;
      releaseSpeechServer();
      throw new Error(publicErrorMessage(error));
    }
  } else {
    dictationActive = false;
    releaseSpeechServer();
  }
});

ipcMain.handle('vyomara:speech-transcribe', async (event, input: unknown) => {
  if (event.sender !== mainWindow?.webContents) throw new Error('Speech request is invalid.');
  if (!voiceListeningEnabled && !dictationActive) throw new Error('The microphone is off.');
  if (!(input instanceof Uint8Array)) throw new Error('Recorded audio is invalid.');
  try {
    // "Best" (hi): try auto-detect first so English stays English, falling back to Hindi
    // when auto-detect picks a wrong script. "Fast" (en) keeps its fixed language.
    const languages = getLocalWhisperRunner().model.language === 'hi' ? ['auto', 'hi'] : [];
    const text = await whisperServer.transcribe(input, languages);
    // The twin's own voice coming back through the microphone is never taken as a request.
    if (text && speaking.echo.isEcho(text)) {
      console.error(JSON.stringify({ event: 'speech.self-echo-dropped', chars: text.length }));
      return '';
    }
    return text;
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'The phrase could not be transcribed.');
  }
});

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
    await readVoiceListeningPreference();
    await assistant.load();
    // Screen time stays on this Mac: sampled only while the app runs, written to the local database.
    try {
      const store = new SqliteStore(config.dataDirectory);
      usageStore = store;
      usageSampler = new UsageSampler({
        record: sample => store.addAppUsage(sample.day, sample.app, sample.seconds),
        nudge: seconds => {
          const hours = (seconds / 3600).toFixed(1).replace(/\.0$/, '');
          new Notification({
            title: 'Thoda break ho jaye?',
            body: `Aap ${hours} ghante se lagatar screen par hain. Paanch minute ki break le lijiye.`,
          }).show();
        },
      });
      usageSampler.start();
    } catch {
      console.error(JSON.stringify({ event: 'usage.sampler-start-failed' }));
    }
    await permissions.load();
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
        }
      },
    });
  warmUpModel(config);
  // Maya loads a 3.3 GB model (~25 s): load it now, not on the first reply.
  if (speaking.voice.engine === 'maya' && speaking.voice.ready) {
    void speaking.voice.synthesize('हाँ।', 'female', AbortSignal.timeout(180_000))
      .then(file => rm(file, { force: true }))
      .catch(() => undefined);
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
    // The talker too: otherwise it would stay loaded for hours after Vyomara quits.
    const talker = config.talkerModel === undefined ? Promise.resolve() : createTalkerProvider(config, config.talkerModel).unload(AbortSignal.timeout(2_000));
    void Promise.allSettled([ollamaProvider(config).unload(AbortSignal.timeout(2_000)), talker]).finally(() => app.quit());
    return;
  }
  globalShortcut.unregisterAll();
  void diffPreview?.clear().catch(() => undefined);
});

app.on('before-quit', () => {
  quitting = true;
  pip.destroy();
  activeRequest?.abort();
  cancelModelPull();
  activePrime?.abort();
  shellCommandRunner.stopAll();
  mcpManager.stopAll();
  speaking.runner.stop();
  whisperServer.stop();
  void localWhisperRunner?.stop();
  usageSampler?.stop();
  speaking.voice.stop();
  try { usageStore?.close(); } catch { /* already closed */ }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
