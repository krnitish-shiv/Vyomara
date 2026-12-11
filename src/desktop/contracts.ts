import type { PersonaId } from '../core/persona.ts';
import type { DiagnosticEvent } from '../diagnostics/logger.ts';
import type { ActionProposal } from '../tools/actions/index.ts';

export interface DesktopChatRequest {
  readonly prompt: string;
  readonly requestId: string;
  readonly sessionId?: string;
  /** Spoken request: the reply will be read aloud, so keep it short. */
  readonly voice?: boolean;
  /** Plan mode: investigate with read-only tools and reply with a plan; change nothing. */
  readonly planOnly?: boolean;
  /** Attached pictures (screenshots, photos) as base64 PNG/JPEG/WebP, for vision models. */
  readonly images?: readonly string[];
  /** Incognito: this conversation writes no memory (reading memories still works). */
  readonly incognito?: boolean;
  /**
   * Run the farmaan at the head of the line (ADR-0040): its ledger task id.
   * Main runs the words stored when it joined the line, not `prompt`.
   */
  readonly queuedTaskId?: string;
}

/** A farmaan sent while another runs, joining the line (ADR-0040). */
export interface DesktopQueueRequest {
  readonly prompt: string;
  readonly voice?: boolean;
  readonly planOnly?: boolean;
  readonly incognito?: boolean;
}

/** One farmaan waiting in line ("line mein"), first = next to run. */
export interface DesktopQueuedFarmaan {
  /** Its ledger task id (state `submitted` until it runs). */
  readonly id: string;
  readonly prompt: string;
  /** 1 = runs next. */
  readonly position: number;
  readonly submittedAt: string;
  readonly voice?: boolean;
  readonly planOnly?: boolean;
  readonly incognito?: boolean;
}

/** A skill the owner taught (ADR-0040), as Yaad-khana lists it. */
export interface DesktopTaughtSkill {
  /** Desk id or twin id. */
  readonly owner: string;
  readonly ownerLabel: string;
  readonly name: string;
  readonly when: string;
  readonly steps: readonly string[];
}

export interface DesktopChatTextChunk {
  readonly requestId: string;
  readonly text: string;
}

export interface DesktopChatResponse {
  readonly response: string;
  readonly sessionId: string;
  /** The twin who answered (called by name in the prompt, else the chosen twin); now the active twin. */
  readonly answeredBy?: PersonaId;
  /** The reply was read aloud while it was written (voice requests); do not speak it again. */
  readonly spokenLive?: true;
}

/** Synthesized speech for the window to play (WAV bytes). */
export interface DesktopAudioPlayEvent {
  readonly id: number;
  readonly bytes: Uint8Array;
}

export interface DesktopLiveSpeechEvent {
  readonly requestId: string;
  readonly speaking: boolean;
}

export type FileOperationKind = 'create-file' | 'create-directory' | 'edit-file' | 'delete';

export interface FileOperationRequest {
  readonly operation: FileOperationKind;
  readonly path: string;
  readonly content?: string;
  readonly replacement?: TextReplacement;
  /** Several replacements applied in order to one file, reviewed as one diff (multi_edit). */
  readonly replacements?: readonly TextReplacement[];
}

export interface TextReplacement {
  readonly find: string;
  readonly replace: string;
  /** Replace every occurrence instead of requiring exactly one. */
  readonly all?: true;
}

export interface DesktopFileOperationProposal {
  readonly id: string;
  readonly operation: FileOperationKind;
  readonly path: string;
  readonly targetType: 'file' | 'directory';
  readonly currentContent?: string;
  readonly proposedContent?: string;
}

/** A command, application launch, or web page awaiting the user's approval. */
export type DesktopActionProposal = ActionProposal & { readonly id: string };

/** A short, human-readable description of what the agent is doing right now. */
export interface DesktopToolActivity {
  readonly requestId: string;
  readonly id: string;
  readonly toolId: string;
  readonly label: string;
  readonly status: 'running' | 'done' | 'failed' | 'rejected';
  readonly detail?: string;
}

/** The agent's live checklist for the current request. */
export interface DesktopPlan {
  readonly requestId: string;
  readonly steps: readonly { readonly text: string; readonly status: 'pending' | 'in_progress' | 'done' }[];
}

/** A permission granted once that skips future approvals for that kind of action. */
export interface DesktopPermission {
  readonly id: string;
  readonly kind: string;
  readonly label: string;
}

export interface DesktopPermissions {
  readonly grants: readonly DesktopPermission[];
  /** The twins act without asking; only deletions and dangerous commands still ask. */
  readonly fullControl: boolean;
}

/** The opt-in cloud helper switch (ADR-0035). The key itself never reaches the renderer. */
export interface DesktopCloudHelper {
  readonly enabled: boolean;
  readonly keyPresent: boolean;
  /** Today's free allowance left in US dollars, when on and known. */
  readonly leftUsdToday?: number;
}

/**
 * The work mode (spec §9.2): `normal` (Voice + work) or `deep` (Deep work:
 * the bigger model, pinned 16k context, no talker). Switched only by the owner.
 */
export interface DesktopWorkMode {
  readonly mode: 'normal' | 'deep';
  readonly label: string;
  /** The worker model and its context in the current mode. */
  readonly model: string;
  readonly contextTokens: number;
  /** The Deep-work model tag (VYOM_DEEP_MODEL). */
  readonly deepModel: string;
  /** Estimated memory the mode keeps loaded on a 24 GB Mac, in GB. */
  readonly memoryGb: number;
}

export interface DesktopModelInfo {
  readonly name: string;
  readonly sizeBytes?: number;
  readonly parameterSize?: string;
  readonly family?: string;
  /** e.g. "completion", "tools", "thinking", "vision". */
  readonly capabilities: readonly string[];
  /** The model's maximum context window in tokens, when Ollama reports it. */
  readonly contextLength?: number;
}

export interface DesktopModelSettings {
  readonly numCtx: number;
  readonly think: boolean;
}

export interface DesktopModelList {
  /** False when the local Ollama service is not running. */
  readonly available: boolean;
  readonly current: string;
  readonly models: readonly DesktopModelInfo[];
  readonly settings: DesktopModelSettings;
}

export interface DesktopModelPullProgress {
  readonly model: string;
  readonly status: string;
  readonly completed?: number;
  readonly total?: number;
}

export type FileOperationResult =
  | { readonly status: 'applied' }
  | { readonly status: 'rejected' };

export interface FileOperationApprovalPort {
  request(request: FileOperationRequest, signal: AbortSignal): Promise<FileOperationResult>;
}

export interface DesktopProviderStatus {
  readonly provider: 'ollama' | 'placeholder';
  readonly model: string;
  readonly contextTokens: number;
  /** A task's budget (spec §7.3): tool calls and wall-clock seconds. */
  readonly budget?: { readonly toolCalls: number; readonly wallSeconds: number };
}

/** A task from an earlier run that never finished (crash, quit, model gone): offered for "continue". */
export interface DesktopUnfinishedTask {
  readonly id: string;
  readonly request: string;
  readonly twin: string;
  readonly createdAt: string;
  readonly sessionId?: string;
  /** The continue request built in main (spec §7.4): the task and the steps that already ran, not to redo. */
  readonly continueText?: string;
}

/** One request's trace in the list (spec §13): ids, timings and a safe preview, never the prompt. */
export interface DesktopTraceSummary {
  readonly id: string;
  readonly taskId?: string;
  readonly twin: string;
  readonly startedAt: string;
  readonly durationMs: number;
  /** completed | failed:<code> | canceled */
  readonly outcome: string;
  /** talker | worker */
  readonly route: string;
  readonly preview: string;
  readonly spanCount: number;
}

/** One span of a trace: door, route, model, tool, desk, privacy, memory… */
export interface DesktopTraceSpan {
  readonly id: string;
  readonly parentId?: string;
  readonly kind: string;
  readonly name: string;
  /** Milliseconds after the request started. */
  readonly startMs: number;
  readonly durationMs: number;
  readonly status: 'ok' | 'error' | 'canceled';
  readonly attrs: Readonly<Record<string, string | number | boolean>>;
}

export interface DesktopTrace {
  readonly summary: DesktopTraceSummary;
  readonly spans: readonly DesktopTraceSpan[];
  /** Spans not kept because of the per-trace cap. */
  readonly dropped: number;
}

export interface DesktopSessionSummary {
  readonly id: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly messageCount: number;
  /** The first thing the user asked, shortened. */
  readonly title?: string;
  /** The last final reply, shortened. */
  readonly preview?: string;
}

export interface DesktopConversationMessage {
  readonly role: 'user' | 'assistant';
  readonly content: string;
}

export interface DesktopSessionHistory {
  readonly sessionId: string;
  readonly messages: readonly DesktopConversationMessage[];
}

export type DesktopSessionExportResult =
  | { readonly status: 'cancelled' }
  | { readonly status: 'exported' };

export type DesktopSpeechResult =
  | { readonly status: 'completed' }
  | { readonly status: 'cancelled' };

export type DesktopSpeechRecognitionEvent =
  | { readonly type: 'listening' }
  | { readonly type: 'partial' | 'command'; readonly transcript: string }
  | { readonly type: 'stopped' }
  | { readonly type: 'model-progress'; readonly received: number; readonly total: number }
  | { readonly type: 'model-ready' }
  | { readonly type: 'error'; readonly message: string };

export interface DesktopSpeechModel {
  readonly id: 'fast' | 'best' | 'hinglish';
  readonly label: string;
  readonly approxMegabytes: number;
  readonly ready: boolean;
}

export interface DesktopSpeechSetupStatus {
  readonly modelReady: boolean;
  readonly runtimeAvailable: boolean;
  readonly listeningEnabled: boolean;
  /** The speech model in use. */
  readonly model: 'fast' | 'best' | 'hinglish';
  readonly models: readonly DesktopSpeechModel[];
}

/** What the mini window (PiP) shows; published by the main window, which owns the conversation. */
export interface DesktopPipState {
  readonly listening: boolean;
  readonly voiceReady: boolean;
  readonly busy: boolean;
  /** The assistant's name (Vyom or Vyomara). */
  readonly assistantName: string;
  /** Vyom is speaking a reply; pressing the orb interrupts it. */
  readonly speaking: boolean;
  /** One line: what Vyom is doing or waiting for. */
  readonly status: string;
  /** The last phrase heard by the microphone. */
  readonly heard?: string;
  /** A short version of the last reply. */
  readonly reply?: string;
  readonly plan?: { readonly done: number; readonly total: number };
  /** The approval waiting for the user, if any. */
  readonly approval?: {
    readonly id: string;
    readonly question: string;
    /** Deletions must be confirmed in the main window (typed DELETE). */
    readonly needsMainWindow: boolean;
  };
  /** Tap-to-dictate into the mini window's box: the text so far, and a counter that changes with it. */
  readonly dictation: { readonly recording: boolean; readonly text: string; readonly seq: number };
}

export type DesktopPipCommand =
  | { readonly type: 'toggle-listening' }
  | { readonly type: 'approve'; readonly id: string }
  | { readonly type: 'reject'; readonly id: string }
  | { readonly type: 'stop' }
  | { readonly type: 'open-main' }
  | { readonly type: 'hide-pip' }
  | { readonly type: 'dictation'; readonly recording: boolean }
  /** A typed (or dictated and edited) message from the mini window; answered on screen only. */
  | { readonly type: 'submit'; readonly text: string };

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

export interface DesktopUndoStatus {
  readonly available: boolean;
  /** The request whose changes would be undone. */
  readonly requestId?: string;
  readonly paths: readonly string[];
}

export interface DesktopUndoResult {
  readonly restored: readonly string[];
  /** Files the assistant had created; undoing moved them to the Trash. */
  readonly movedToTrash: readonly string[];
  readonly skipped: readonly { readonly path: string; readonly reason: string }[];
}

/** A twin's identity card (spec §3.1); mirrors `IdentityCard` in empire/twins. */
export interface DesktopIdentityCard {
  readonly id: PersonaId;
  readonly name: string;
  readonly gender: 'male' | 'female';
  readonly ageFeel: string;
  readonly voice: { readonly engine: string; readonly speaker: string };
  readonly backstoryAnchors: readonly string[];
  readonly coreValues: readonly string[];
  readonly tastes: Readonly<Record<string, readonly string[]>>;
  readonly strengths: readonly string[];
  readonly speechStyle: {
    readonly markers: readonly string[];
    readonly sentenceLength: string;
    readonly never: readonly string[];
  };
  readonly fewShot: readonly { readonly user: string; readonly twin: string }[];
}

export interface DesktopIdentityView {
  readonly card: DesktopIdentityCard;
  /** True when the owner's edited copy is in use. */
  readonly edited: boolean;
  /** The card as the twin reads it each turn. */
  readonly preview: string;
}

export interface DesktopIdentityPreview {
  readonly preview?: string;
  readonly problem?: string;
}

export interface DesktopProactive {
  readonly enabled: boolean;
  readonly cap: number;
  readonly calendar: boolean;
  readonly sentToday: number;
}

export interface DesktopProactiveMessage {
  readonly title: string;
  readonly text: string;
  readonly twin: PersonaId;
}

export interface DesktopEngineStatus {
  readonly ollama: 'up' | 'down';
  readonly loaded: readonly { readonly name: string; readonly gb: number; readonly contextTokens?: number }[];
  readonly totalGb: number;
  readonly usedGb: number;
  readonly breakers: readonly { readonly label: string; readonly state: 'closed' | 'open' | 'half-open' }[];
}

export interface DesktopFeedback {
  readonly rating: 'up' | 'down';
  readonly replyId: string;
  readonly sessionId?: string;
  readonly twin?: PersonaId;
  readonly note?: string;
  /** What the owner asked, and the reply rated. */
  readonly prompt?: string;
  readonly reply?: string;
}

/** A twin's mood for the owner (spec §5, §11 "see the mood and its cause"): words only. */
export interface DesktopMoodView {
  readonly twin: PersonaId;
  /** A few Roman-Hinglish words, e.g. "khush, par thoda thaka hua". */
  readonly label: string;
  /** Why, e.g. "abhi ek kaam theek se ho gaya"; absent when nothing recent moved it. */
  readonly cause?: string;
  readonly causeAt?: string;
  /** Recent events, newest first. */
  readonly recent: readonly { readonly label: string; readonly at: string }[];
}

/** One evolving-self changelog entry: who changed it, what, and when. */
export interface DesktopSelfChange {
  readonly id: string;
  readonly at: string;
  readonly by: 'owner' | 'reflection' | 'revert';
  readonly summary: string;
  readonly before: string;
  readonly after: string;
  readonly reverted: boolean;
}

export interface DesktopSelfView {
  readonly twin: PersonaId;
  readonly text: string;
  /** True while the shipped default is in use. */
  readonly isDefault: boolean;
  readonly maxChars: number;
  /** Newest first. */
  readonly changes: readonly DesktopSelfChange[];
}

export interface DesktopMemory {
  readonly id: string;
  readonly text: string;
  /** Project root, when the memory is about one project. */
  readonly project?: string;
  readonly createdAt: string;
  /** Set when the memory is in one twin's private vault (the other twin cannot read it). */
  readonly vault?: 'vyom' | 'vyomara';
  /** Twins this memory is kept from ("Vyom ko mat batana"). */
  readonly keptFrom?: readonly ('vyom' | 'vyomara')[];
  /** Who it is about: the owner, one twin, or the world. */
  readonly subject: 'user' | 'vyom' | 'vyomara' | 'world';
  /** Which twin(s) heard it (provenance). */
  readonly heardBy: readonly ('vyom' | 'vyomara')[];
  /** How it was learned: "user_said", "twin_observed", "inferred", "user_edited", … */
  readonly source: string;
  /** The owner pinned it: always kept, shown first. */
  readonly pinned: boolean;
  /** The twins who can read it (by the SQL access rule). */
  readonly visibleTo: readonly ('vyom' | 'vyomara')[];
  /** What kind of memory it is; absent means a plain fact. Diary entries are shown in the Diary view only. */
  readonly kind?: 'fact' | 'episode' | 'diary' | 'reflection' | 'feeling' | 'promise' | 'plan' | 'fiction';
  /** The owner hid it: no twin recalls it, and the viewer folds it away until shown again. */
  readonly hidden?: true;
}
