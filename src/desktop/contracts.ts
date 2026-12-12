/**
 * The typed IPC contract between main, preload and the renderer. The shapes
 * live in `contracts/` by feature; this file re-exports them and defines the
 * `window.vyomara` API, so callers keep importing `desktop/contracts.ts`.
 */
import type { PersonaId } from '../core/persona.ts';
import type { DiagnosticEvent } from '../core/contracts/diagnostics.ts';
import type { DesktopAudioPlayEvent, DesktopChatRequest, DesktopChatResponse, DesktopChatTextChunk, DesktopLiveSpeechEvent, DesktopPlan, DesktopQueuedFarmaan, DesktopQueueRequest, DesktopToolActivity } from './contracts/chat.ts';
import type { DesktopActionProposal, DesktopFileOperationProposal, DesktopPermissions, DesktopUndoResult, DesktopUndoStatus } from './contracts/approvals.ts';
import type { DesktopCloudHelper, DesktopEngineStatus, DesktopModelList, DesktopModelPullProgress, DesktopModelSettings, DesktopProviderStatus, DesktopWorkMode } from './contracts/models.ts';
import type { DesktopSessionExportResult, DesktopSessionHistory, DesktopSessionSummary, DesktopTrace, DesktopTraceSummary, DesktopUnfinishedTask } from './contracts/sessions.ts';
import type { DesktopPipCommand, DesktopPipState, DesktopSpeechRecognitionEvent, DesktopSpeechResult, DesktopSpeechSetupStatus } from './contracts/voice.ts';
import type { DesktopFeedback, DesktopIdentityCard, DesktopIdentityPreview, DesktopIdentityView, DesktopMemory, DesktopMoodView, DesktopProactive, DesktopProactiveMessage, DesktopSelfView, DesktopTaughtSkill } from './contracts/twins.ts';

export type * from './contracts/chat.ts';
export type * from './contracts/approvals.ts';
export type * from './contracts/models.ts';
export type * from './contracts/sessions.ts';
export type * from './contracts/voice.ts';
export type * from './contracts/twins.ts';

export interface VyomaraDesktopApi {
  /** Main window → mini window. */
  publishPipState(state: DesktopPipState): void;
  onPipState(listener: (state: DesktopPipState) => void): () => void;
  /** Mini window → main window. */
  sendPipCommand(command: DesktopPipCommand): void;
  onPipCommand(listener: (command: DesktopPipCommand) => void): () => void;
  getProviderStatus(): Promise<DesktopProviderStatus>;
  sendMessage(request: DesktopChatRequest): Promise<DesktopChatResponse>;
  onChatText(listener: (chunk: DesktopChatTextChunk) => void): () => void;
  onFileOperationProposal(listener: (proposal: DesktopFileOperationProposal) => void): () => void;
  approveFileOperation(id: string, confirmation?: string): Promise<void>;
  rejectFileOperation(id: string): Promise<void>;
  onActionProposal(listener: (proposal: DesktopActionProposal) => void): () => void;
  /** `always` remembers an approved command for this folder until the app quits. */
  approveAction(id: string, always?: boolean): Promise<void>;
  rejectAction(id: string): Promise<void>;
  onToolActivity(listener: (activity: DesktopToolActivity) => void): () => void;
  listPermissions(): Promise<DesktopPermissions>;
  /** Grant IDs look like "app:Visual Studio Code", "browser:Google Chrome", "host:react.dev". */
  grantPermission(id: string): Promise<DesktopPermissions>;
  revokePermission(id: string): Promise<DesktopPermissions>;
  setFullControl(enabled: boolean): Promise<DesktopPermissions>;
  getCloudHelper(): Promise<DesktopCloudHelper>;
  setCloudHelper(enabled: boolean): Promise<DesktopCloudHelper>;
  getWorkMode(): Promise<DesktopWorkMode>;
  /** Switches the mode: unloads the old models and loads the new worker (one load). */
  setWorkMode(mode: 'normal' | 'deep'): Promise<DesktopWorkMode>;
  onPlan(listener: (plan: DesktopPlan) => void): () => void;
  listModels(): Promise<DesktopModelList>;
  selectModel(model: string): Promise<DesktopProviderStatus>;
  pullModel(model: string): Promise<void>;
  setModelSettings(settings: Partial<DesktopModelSettings>): Promise<DesktopProviderStatus>;
  /** Removes an installed model; requires confirmation "DELETE". */
  deleteModel(model: string, confirmation: string): Promise<void>;
  /** Opens the Ollama app and waits until it responds. */
  startOllama(): Promise<void>;
  onModelPullProgress(listener: (progress: DesktopModelPullProgress) => void): () => void;
  cancelRequest(): Promise<boolean>;
  listSessions(): Promise<readonly DesktopSessionSummary[]>;
  /** Tasks from earlier runs that never finished, newest first. */
  listUnfinishedTasks(): Promise<readonly DesktopUnfinishedTask[]>;
  /** Closes an unfinished task (continued or dismissed) so it is not offered again. */
  dismissTask(taskId: string): Promise<void>;
  /** Recent request traces, newest first (main window only). */
  listTraces(): Promise<readonly DesktopTraceSummary[]>;
  /** One trace with its spans, by trace id or ledger task id; undefined when pruned. */
  getTrace(id: string): Promise<DesktopTrace | undefined>;
  /** Pins or unpins a conversation (pinned come first); returns the updated list. */
  pinSession(sessionId: string, pinned: boolean): Promise<readonly DesktopSessionSummary[]>;
  /** Renames a conversation (an empty name restores its first question); returns the updated list. */
  renameSession(sessionId: string, title: string): Promise<readonly DesktopSessionSummary[]>;
  loadSession(sessionId: string): Promise<DesktopSessionHistory>;
  exportSession(sessionId: string): Promise<DesktopSessionExportResult>;
  deleteSession(sessionId: string, confirmation: string): Promise<boolean>;
  getSpeechSetupStatus(): Promise<DesktopSpeechSetupStatus>;
  /** Downloads the selected speech model. */
  downloadSpeechModel(): Promise<void>;
  selectSpeechModel(model: 'fast' | 'best' | 'hinglish'): Promise<DesktopSpeechSetupStatus>;
  setSpeechListening(enabled: boolean): Promise<DesktopSpeechSetupStatus>;
  /** Start or stop tap-to-dictate (loads the speech model without hands-free listening). */
  setDictation(active: boolean): Promise<void>;
  /** Transcribe one recorded phrase (16 kHz mono WAV) with the local model. */
  transcribeSpeech(wav: Uint8Array): Promise<string>;
  onSpeechRecognition(listener: (event: DesktopSpeechRecognitionEvent) => void): () => void;
  /** Says a line in the active twin's voice, or in `twin`'s voice (onboarding introduces both). */
  speakText(text: string, twin?: PersonaId): Promise<DesktopSpeechResult>;
  /** Proactive messages (spec §11): on/off, the daily cap, calendar heads-up, and how many went today. */
  getProactive(): Promise<DesktopProactive>;
  setProactive(change: Partial<Pick<DesktopProactive, 'enabled' | 'cap' | 'calendar'>>): Promise<DesktopProactive>;
  /** A twin spoke first (after the proactive gate); also shown as a notification. */
  onProactive(listener: (message: DesktopProactiveMessage) => void): () => void;
  /** Engines for the Saltanat page: Ollama up or down, what is loaded against this Mac's memory, breakers. */
  getEngineStatus(): Promise<DesktopEngineStatus>;
  /** 👍/👎 on a reply, with an optional note; every 👎 becomes an eval candidate. */
  sendFeedback(feedback: DesktopFeedback): Promise<void>;
  /** Whether the first-run introduction was finished (or skipped). */
  getOnboardingDone(): Promise<boolean>;
  finishOnboarding(): Promise<void>;
  stopSpeaking(): Promise<boolean>;
  /** The live spoken reply started or finished playing. */
  onLiveSpeech(listener: (event: DesktopLiveSpeechEvent) => void): () => void;
  /** Resolves when the live spoken reply for this request has finished. */
  liveSpeechDone(requestId: string): Promise<void>;
  /** Play synthesized speech in the window (so the echo canceller hears it); report back with audioDone. */
  onAudioPlay(listener: (event: DesktopAudioPlayEvent) => void): () => void;
  onAudioStop(listener: (event: { readonly id: number }) => void): () => void;
  audioDone(id: number, status: 'completed' | 'cancelled' | 'failed'): void;
  /** Approve this change and all later edits in the current task (not deletions). */
  approveAllFileOperations(id: string): Promise<void>;
  /** Whether the mini window may appear over other apps. */
  getPipEnabled(): Promise<boolean>;
  setPipEnabled(enabled: boolean): Promise<boolean>;
  /** Open a link from a reply in the user's default browser. */
  openLink(url: string): Promise<void>;
  /** Farmaans waiting in line behind the running one (ADR-0040), next first. */
  listFarmaanLine(): Promise<readonly DesktopQueuedFarmaan[]>;
  /** Puts a farmaan in line while one runs; fails when the line is full. */
  queueFarmaan(request: DesktopQueueRequest): Promise<readonly DesktopQueuedFarmaan[]>;
  /** Takes a waiting farmaan out of line; the running one is never touched. */
  cancelQueuedFarmaan(id: string): Promise<readonly DesktopQueuedFarmaan[]>;
  onFarmaanLine(listener: (line: readonly DesktopQueuedFarmaan[]) => void): () => void;
  /** Skills the owner taught the twins and desks (ADR-0040). */
  listTaughtSkills(): Promise<readonly DesktopTaughtSkill[]>;
  deleteTaughtSkill(owner: string, name: string): Promise<readonly DesktopTaughtSkill[]>;
  /** What the assistant remembers across conversations. */
  listMemories(): Promise<readonly DesktopMemory[]>;
  forgetMemory(id: string): Promise<readonly DesktopMemory[]>;
  /** The owner rewrites a memory's wording (secrets refused, same size limit as remembering). */
  editMemory(id: string, text: string): Promise<readonly DesktopMemory[]>;
  pinMemory(id: string, pinned: boolean): Promise<readonly DesktopMemory[]>;
  /** Hide or show an item (a diary entry): hidden items are never recalled by either twin. */
  hideMemory(id: string, hidden: boolean): Promise<readonly DesktopMemory[]>;
  /** Forgets everything learned since local midnight (cascades like forget). */
  forgetMemoriesToday(): Promise<readonly DesktopMemory[]>;
  /** Saves every memory item of both twins to a new JSON file the owner chooses; never overwrites. */
  exportMemories(): Promise<DesktopSessionExportResult>;
  /** Show a file change waiting for review as a diff in VS Code. */
  openFileDiff(id: string): Promise<void>;
  /** The newest request's file changes that can still be undone. */
  getUndoStatus(): Promise<DesktopUndoStatus>;
  /** Put back the newest request's file changes. */
  undoLastChange(): Promise<DesktopUndoResult>;
  /** Which assistant answers and speaks: a lead (Vyom, Vyomara) or a specialist. */
  getPersona(): Promise<PersonaId>;
  setPersona(id: PersonaId): Promise<PersonaId>;
  /** User-written character per assistant, shown in the Character panel. */
  getCharacters(): Promise<Partial<Record<PersonaId, string>>>;
  /** Save one assistant's character; an empty string clears it. Returns all characters. */
  setCharacter(id: PersonaId, character: string): Promise<Partial<Record<PersonaId, string>>>;
  /** A twin's identity card (the owner's edited copy, else the default), for the Pehchaan panel. */
  getIdentity(id: PersonaId): Promise<DesktopIdentityView>;
  /** What a draft card would render to, or why it cannot be saved. */
  previewIdentity(id: PersonaId, card: DesktopIdentityCard): Promise<DesktopIdentityPreview>;
  /** Save the owner's card; rejects with a reason when a field is empty or too long. */
  saveIdentity(id: PersonaId, card: DesktopIdentityCard): Promise<DesktopIdentityView>;
  /** Drop the owner's edits; the default card is used again. */
  resetIdentity(id: PersonaId): Promise<DesktopIdentityView>;
  /** A twin's mood in words with its cause (spec §5); never numbers. */
  getMood(id: PersonaId): Promise<DesktopMoodView>;
  /** A twin's evolving self and its changelog (spec §3.2). */
  getSelf(id: PersonaId): Promise<DesktopSelfView>;
  /** The owner rewrites the evolving self; rejects with a reason when the text cannot be used. */
  saveSelf(id: PersonaId, text: string): Promise<DesktopSelfView>;
  /** Puts back the text from before one changelog entry; the revert is logged too. */
  revertSelf(id: PersonaId, changeId: string): Promise<DesktopSelfView>;
  onActivity(listener: (event: DiagnosticEvent) => void): () => void;
}
