import type { PersonaId } from '../core/persona.ts';
import { contextBridge, ipcRenderer } from 'electron';
import type {
  DesktopActionProposal,
  DesktopChatRequest,
  DesktopFeedback,
  DesktopProactive,
  DesktopProactiveMessage,
  DesktopFileOperationProposal,
  DesktopIdentityCard,
  DesktopModelPullProgress,
  DesktopPipCommand,
  DesktopPipState,
  DesktopPlan,
  DesktopQueuedFarmaan,
  DesktopQueueRequest,
  DesktopSpeechRecognitionEvent,
  DesktopLiveSpeechEvent,
  DesktopAudioPlayEvent,
  DesktopToolActivity,
  VyomaraDesktopApi,
} from '../desktop/contracts.ts';

function subscribe<T>(channel: string, listener: (value: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, value: T): void => listener(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}
import type { DiagnosticEvent } from '../diagnostics/logger.ts';

const api: VyomaraDesktopApi = {
  publishPipState(state: DesktopPipState) {
    ipcRenderer.send('vyomara:pip-state', state);
  },
  onPipState(listener: (state: DesktopPipState) => void) {
    return subscribe('vyomara:pip-state', listener);
  },
  sendPipCommand(command: DesktopPipCommand) {
    ipcRenderer.send('vyomara:pip-command', command);
  },
  onPipCommand(listener: (command: DesktopPipCommand) => void) {
    return subscribe('vyomara:pip-command', listener);
  },
  getProviderStatus() {
    return ipcRenderer.invoke('vyomara:provider-status');
  },
  sendMessage(request: DesktopChatRequest) {
    return ipcRenderer.invoke('vyomara:chat-send', request);
  },
  onChatText(listener) {
    const handler = (_event: Electron.IpcRendererEvent, chunk: { requestId: string; text: string }): void => {
      listener(chunk);
    };
    ipcRenderer.on('vyomara:chat-text', handler);
    return () => ipcRenderer.removeListener('vyomara:chat-text', handler);
  },
  onFileOperationProposal(listener) {
    const handler = (_event: Electron.IpcRendererEvent, proposal: DesktopFileOperationProposal): void => {
      listener(proposal);
    };
    ipcRenderer.on('vyomara:file-operation-proposed', handler);
    return () => ipcRenderer.removeListener('vyomara:file-operation-proposed', handler);
  },
  approveFileOperation(id: string, confirmation?: string) {
    return ipcRenderer.invoke('vyomara:file-operation-approve', {
      id,
      ...(confirmation === undefined ? {} : { confirmation }),
    });
  },
  rejectFileOperation(id: string) {
    return ipcRenderer.invoke('vyomara:file-operation-reject', id);
  },
  onActionProposal(listener: (proposal: DesktopActionProposal) => void) {
    return subscribe('vyomara:action-proposed', listener);
  },
  approveAction(id: string, always = false) {
    return ipcRenderer.invoke('vyomara:action-approve', { id, always });
  },
  rejectAction(id: string) {
    return ipcRenderer.invoke('vyomara:action-reject', id);
  },
  onToolActivity(listener: (activity: DesktopToolActivity) => void) {
    return subscribe('vyomara:tool-activity', listener);
  },
  listPermissions() {
    return ipcRenderer.invoke('vyomara:permissions-list');
  },
  setFullControl(enabled: boolean) {
    return ipcRenderer.invoke('vyomara:full-control-set', enabled);
  },
  getCloudHelper() {
    return ipcRenderer.invoke('vyomara:cloud-helper-get');
  },
  setCloudHelper(enabled: boolean) {
    return ipcRenderer.invoke('vyomara:cloud-helper-set', enabled);
  },
  getWorkMode() {
    return ipcRenderer.invoke('vyomara:mode-get');
  },
  setWorkMode(mode: 'normal' | 'deep') {
    return ipcRenderer.invoke('vyomara:mode-set', mode);
  },
  grantPermission(id: string) {
    return ipcRenderer.invoke('vyomara:permission-grant', id);
  },
  revokePermission(id: string) {
    return ipcRenderer.invoke('vyomara:permission-revoke', id);
  },
  onPlan(listener: (plan: DesktopPlan) => void) {
    return subscribe('vyomara:plan', listener);
  },
  listModels() {
    return ipcRenderer.invoke('vyomara:models-list');
  },
  selectModel(model: string) {
    return ipcRenderer.invoke('vyomara:model-select', model);
  },
  pullModel(model: string) {
    return ipcRenderer.invoke('vyomara:model-pull', model);
  },
  setModelSettings(settings) {
    return ipcRenderer.invoke('vyomara:model-settings-set', settings);
  },
  deleteModel(model: string, confirmation: string) {
    return ipcRenderer.invoke('vyomara:model-delete', { name: model, confirmation });
  },
  startOllama() {
    return ipcRenderer.invoke('vyomara:ollama-start');
  },
  onModelPullProgress(listener: (progress: DesktopModelPullProgress) => void) {
    return subscribe('vyomara:model-pull-progress', listener);
  },
  cancelRequest() {
    return ipcRenderer.invoke('vyomara:chat-cancel');
  },
  listSessions() {
    return ipcRenderer.invoke('vyomara:sessions-list');
  },
  listUnfinishedTasks() {
    return ipcRenderer.invoke('vyomara:tasks-unfinished');
  },
  dismissTask(taskId: string) {
    return ipcRenderer.invoke('vyomara:task-dismiss', taskId);
  },
  listTraces() {
    return ipcRenderer.invoke('vyomara:traces-list');
  },
  getTrace(id: string) {
    return ipcRenderer.invoke('vyomara:trace-get', id);
  },
  pinSession(sessionId: string, pinned: boolean) {
    return ipcRenderer.invoke('vyomara:session-pin', { id: sessionId, pinned });
  },
  renameSession(sessionId: string, title: string) {
    return ipcRenderer.invoke('vyomara:session-rename', { id: sessionId, title });
  },
  loadSession(sessionId: string) {
    return ipcRenderer.invoke('vyomara:session-load', sessionId);
  },
  exportSession(sessionId: string) {
    return ipcRenderer.invoke('vyomara:session-export', sessionId);
  },
  deleteSession(sessionId: string, confirmation: string) {
    return ipcRenderer.invoke('vyomara:session-delete', { id: sessionId, confirmation });
  },
  getSpeechSetupStatus() {
    return ipcRenderer.invoke('vyomara:speech-setup-status');
  },
  selectSpeechModel(model: 'fast' | 'best' | 'hinglish') {
    return ipcRenderer.invoke('vyomara:speech-model-select', model);
  },
  downloadSpeechModel() {
    return ipcRenderer.invoke('vyomara:speech-model-download');
  },
  setDictation(active: boolean) {
    return ipcRenderer.invoke('vyomara:speech-dictation', active);
  },
  transcribeSpeech(wav: Uint8Array) {
    return ipcRenderer.invoke('vyomara:speech-transcribe', wav);
  },
  setSpeechListening(enabled: boolean) {
    return ipcRenderer.invoke('vyomara:speech-listening-set', enabled);
  },
  onSpeechRecognition(listener: (event: DesktopSpeechRecognitionEvent) => void) {
    const handler = (_event: Electron.IpcRendererEvent, recognitionEvent: DesktopSpeechRecognitionEvent): void => {
      listener(recognitionEvent);
    };
    ipcRenderer.on('vyomara:speech-recognition-event', handler);
    return () => ipcRenderer.removeListener('vyomara:speech-recognition-event', handler);
  },
  getProactive() {
    return ipcRenderer.invoke('vyomara:proactive-get');
  },
  setProactive(change: Partial<Pick<DesktopProactive, 'enabled' | 'cap' | 'calendar'>>) {
    return ipcRenderer.invoke('vyomara:proactive-set', change);
  },
  onProactive(listener: (message: DesktopProactiveMessage) => void) {
    const handler = (_event: Electron.IpcRendererEvent, message: DesktopProactiveMessage): void => {
      listener(message);
    };
    ipcRenderer.on('vyomara:proactive', handler);
    return () => {
      ipcRenderer.removeListener('vyomara:proactive', handler);
    };
  },
  getEngineStatus() {
    return ipcRenderer.invoke('vyomara:engines-status');
  },
  sendFeedback(feedback: DesktopFeedback) {
    return ipcRenderer.invoke('vyomara:feedback', feedback);
  },
  getOnboardingDone() {
    return ipcRenderer.invoke('vyomara:onboarding-get');
  },
  finishOnboarding() {
    return ipcRenderer.invoke('vyomara:onboarding-finish');
  },
  speakText(text: string, twin?: PersonaId) {
    return ipcRenderer.invoke('vyomara:speech-speak', text, twin);
  },
  stopSpeaking() {
    return ipcRenderer.invoke('vyomara:speech-stop');
  },
  onLiveSpeech(listener: (event: DesktopLiveSpeechEvent) => void) {
    const handler = (_event: Electron.IpcRendererEvent, liveEvent: DesktopLiveSpeechEvent): void => {
      listener(liveEvent);
    };
    ipcRenderer.on('vyomara:live-speech', handler);
    return () => ipcRenderer.removeListener('vyomara:live-speech', handler);
  },
  liveSpeechDone(requestId: string) {
    return ipcRenderer.invoke('vyomara:live-speech-done', requestId);
  },
  onAudioPlay(listener: (event: DesktopAudioPlayEvent) => void) {
    const handler = (_event: Electron.IpcRendererEvent, playEvent: DesktopAudioPlayEvent): void => {
      listener(playEvent);
    };
    ipcRenderer.on('vyomara:audio-play', handler);
    return () => ipcRenderer.removeListener('vyomara:audio-play', handler);
  },
  onAudioStop(listener: (event: { readonly id: number }) => void) {
    const handler = (_event: Electron.IpcRendererEvent, stopEvent: { readonly id: number }): void => {
      listener(stopEvent);
    };
    ipcRenderer.on('vyomara:audio-stop', handler);
    return () => ipcRenderer.removeListener('vyomara:audio-stop', handler);
  },
  audioDone(id: number, status: 'completed' | 'cancelled' | 'failed') {
    ipcRenderer.send('vyomara:audio-done', { id, status });
  },
  approveAllFileOperations(id: string) {
    return ipcRenderer.invoke('vyomara:file-operation-approve-all', id);
  },
  getPipEnabled() {
    return ipcRenderer.invoke('vyomara:pip-enabled-get');
  },
  setPipEnabled(enabled: boolean) {
    return ipcRenderer.invoke('vyomara:pip-enabled-set', enabled);
  },
  openLink(url: string) {
    return ipcRenderer.invoke('vyomara:open-link', url);
  },
  listFarmaanLine() {
    return ipcRenderer.invoke('vyomara:farmaan-line');
  },
  queueFarmaan(request: DesktopQueueRequest) {
    return ipcRenderer.invoke('vyomara:farmaan-queue', request);
  },
  cancelQueuedFarmaan(id: string) {
    return ipcRenderer.invoke('vyomara:farmaan-cancel', id);
  },
  onFarmaanLine(listener: (line: readonly DesktopQueuedFarmaan[]) => void) {
    return subscribe('vyomara:farmaan-line-changed', listener);
  },
  listTaughtSkills() {
    return ipcRenderer.invoke('vyomara:skills-list');
  },
  deleteTaughtSkill(owner: string, name: string) {
    return ipcRenderer.invoke('vyomara:skill-delete', { owner, name });
  },
  listMemories() {
    return ipcRenderer.invoke('vyomara:memories-list');
  },
  forgetMemory(id: string) {
    return ipcRenderer.invoke('vyomara:memory-forget', id);
  },
  editMemory(id: string, text: string) {
    return ipcRenderer.invoke('vyomara:memory-edit', { id, text });
  },
  pinMemory(id: string, pinned: boolean) {
    return ipcRenderer.invoke('vyomara:memory-pin', { id, pinned });
  },
  hideMemory(id: string, hidden: boolean) {
    return ipcRenderer.invoke('vyomara:memory-hide', { id, hidden });
  },
  forgetMemoriesToday() {
    return ipcRenderer.invoke('vyomara:memories-forget-today');
  },
  exportMemories() {
    return ipcRenderer.invoke('vyomara:memories-export');
  },
  openFileDiff(id: string) {
    return ipcRenderer.invoke('vyomara:file-diff-open', id);
  },
  getUndoStatus() {
    return ipcRenderer.invoke('vyomara:undo-status');
  },
  undoLastChange() {
    return ipcRenderer.invoke('vyomara:undo-last');
  },
  getPersona() {
    return ipcRenderer.invoke('vyomara:persona-get');
  },
  setPersona(id: PersonaId) {
    return ipcRenderer.invoke('vyomara:persona-set', id);
  },
  getCharacters() {
    return ipcRenderer.invoke('vyomara:characters-get');
  },
  setCharacter(id: PersonaId, character: string) {
    return ipcRenderer.invoke('vyomara:character-set', { persona: id, character });
  },
  getIdentity(id: PersonaId) {
    return ipcRenderer.invoke('vyomara:identity-get', id);
  },
  previewIdentity(id: PersonaId, card: DesktopIdentityCard) {
    return ipcRenderer.invoke('vyomara:identity-preview', { id, card });
  },
  saveIdentity(id: PersonaId, card: DesktopIdentityCard) {
    return ipcRenderer.invoke('vyomara:identity-save', { id, card });
  },
  resetIdentity(id: PersonaId) {
    return ipcRenderer.invoke('vyomara:identity-reset', id);
  },
  getMood(id: PersonaId) {
    return ipcRenderer.invoke('vyomara:mood-get', id);
  },
  getSelf(id: PersonaId) {
    return ipcRenderer.invoke('vyomara:self-get', id);
  },
  saveSelf(id: PersonaId, text: string) {
    return ipcRenderer.invoke('vyomara:self-save', { id, text });
  },
  revertSelf(id: PersonaId, changeId: string) {
    return ipcRenderer.invoke('vyomara:self-revert', { id, changeId });
  },
  onActivity(listener: (event: DiagnosticEvent) => void) {
    const handler = (_event: Electron.IpcRendererEvent, activity: DiagnosticEvent): void => {
      listener(activity);
    };
    ipcRenderer.on('vyomara:activity', handler);
    return () => ipcRenderer.removeListener('vyomara:activity', handler);
  },
};

contextBridge.exposeInMainWorld('vyomara', api);
