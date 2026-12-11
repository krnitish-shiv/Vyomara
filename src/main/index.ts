import { VSCodeDiffPreview } from '../connectors/vscode/diff.ts';
import { ChangeJournal } from '../empire/governance/safety/change-journal.ts';
import { personaFor } from '../core/persona.ts';
import { app, BrowserWindow, dialog, globalShortcut, Notification, session, shell } from 'electron';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  readModelSettings,
  withSavedModelSettings,
  primeModel,
  createTalkerProvider,
  withMode,
  FarmaanLine,
  submitTask,
  cancelSubmittedTask,
} from '../app/application.ts';
import type { SavedModelSettings } from '../app/application.ts';
import { coarenaHelper, loadConfig, validateOllamaModel, withCloudHelper } from '../config/config.ts';
import type { CloudHelperConfig } from '../config/config.ts';
import { OllamaProvider } from '../engines/llm/index.ts';
import { SqliteStore } from '../storage/sqlite-store.ts';
import { UsageSampler } from '../connectors/mac/usage-sampler.ts';
import type { Logger } from '../types.ts';
import type { AppConfig } from '../config/config.ts';
import type { DiagnosticEvent } from '../diagnostics/logger.ts';
import { isTrustedPageRequest } from '../desktop/validation.ts';
import {
  FileOperationApprovalManager,
} from '../empire/governance/safety/file-operation-approval.ts';
import { ActionApprovalManager } from '../empire/governance/safety/action-approval.ts';
import { readMcpConfig } from '../connectors/mcp/client.ts';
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
import { REQUEST_ACKNOWLEDGEMENT } from '../voice/shared/acknowledgement.ts';
import { ChatRequests, registerChatIpc } from './ipc/chat.ts';
import { DesktopTools } from './services/desktop-tools.ts';

let mainWindow: BrowserWindow | undefined;
/** The mini controller window shown over other apps while the main window is away. */
let quitting = false;
/** The running chat request and its approvals. */
const chat = new ChatRequests();
/**
 * Farmaans sent while one runs wait here (ADR-0040): at most five, first in first out,
 * each a `submitted` ledger row. The running request is never in the line.
 */
const farmaanLine: DesktopFarmaanLine = new FarmaanLine({
  submit: prompt => (config ? submitTask(config, { twin: assistant.persona, text: prompt }) : undefined),
  cancel: id => { if (config) cancelSubmittedTask(config, id); },
});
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
let usageSampler: UsageSampler | undefined;
/** The connectors behind the tools (shell, MCP, Chrome, Mac, Calendar, Mail, images, screen time). */
const tools = new DesktopTools(permissions);
/** Approved file changes per request, so "undo karo" can put them back. */
const changeJournal = new ChangeJournal({ moveToTrash: path => shell.trashItem(path) });
/** Told to the model on the next request in a session after an undo. */
const undoNotes = new Map<string, string>();
/** Shows proposed file changes as diffs in VS Code (created once the app is ready). */
let diffPreview: VSCodeDiffPreview | undefined;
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
          chat.activeRequest?.abort();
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
      ...tools.options(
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

const mainContext: MainContext = {
  config: () => config,
  setConfig: next => {
    config = next;
  },
  busy: () => chat.activeRequest !== undefined,
  mainWindow: () => mainWindow,
};
registerChatIpc(mainContext, chat, {
  interruptBackground: () => backgroundScheduler.interrupt(),
  desktopConfigFor,
  toolOptions: (desktopConfig, approvals, actionApprovals) => tools.options(desktopConfig, approvals, actionApprovals),
  logger: createDesktopLogger,
  diffPreview: () => diffPreview,
  changeJournal,
  undoNotes,
  deepWork: () => workMode.mode === 'deep',
  speaking,
  assistant,
  pip,
  twinDataFolder: app.getPath('userData'),
  farmaanLine,
});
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
  fileApproval: () => chat.activeFileOperationApproval,
  actionApproval: () => chat.activeActionApproval,
  proposals: chat.activeProposals,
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
  isBusy: () => chat.activeRequest !== undefined || hearing.listening || hearing.dictating || speaking.live !== undefined,
});

// Spec §11: the only way a twin speaks first (capped, quiet hours, off switch, no pressure).
const proactive = new ProactiveService({
  path: join(app.getPath('userData'), 'proactive.json'),
  isBusy: () => chat.activeRequest !== undefined || hearing.dictating || speaking.live !== undefined,
  twinName: () => personaFor(assistant.persona).name,
  ...(tools.macPlanner ? { planner: tools.macPlanner } : {}),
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
      tools.usageStore = store;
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
          chat.activeRequest?.abort();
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
      await tools.mcpManager.start(servers);
      console.error(JSON.stringify({ event: 'mcp.started', servers: tools.mcpManager.status().map(server => ({ name: server.name, state: server.state, tools: server.tools })) }));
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
  chat.activeRequest?.abort();
  farmaanLine.clear();
  cancelModelPull();
  activePrime?.abort();
  tools.shellCommandRunner.stopAll();
  tools.mcpManager.stopAll();
  speaking.runner.stop();
  hearing.stop();
  usageSampler?.stop();
  backgroundScheduler.stop();
  proactive.stop();
  speaking.voice.stop();
  try { tools.usageStore?.close(); } catch { /* already closed */ }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
