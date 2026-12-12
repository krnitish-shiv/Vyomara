/** The shape every app hook shares: the store's state and setters, the refs, and the actions the hooks define. */
import type { FormEvent } from 'react';
import type { DesktopActionProposal, DesktopFileOperationProposal, DesktopQueuedFarmaan, DesktopQueueRequest, DesktopUnfinishedTask } from '../../../desktop/contracts.ts';
import type { PersonaId } from '../../../core/persona.ts';
import type { Attachment } from '../features/composer/attachments.ts';
import type { AppSetters, AppState } from './store.ts';
import type { AppRefs } from './refs.ts';

/** Functions defined by one hook and called by others (assigned each render, like hoisted function declarations). */
export interface AppActions {
  readonly addAttachments: (files: readonly File[]) => Promise<void>;
  readonly submitPrompt: (value: string, speakResponse?: boolean, options?: { readonly planOnly?: boolean; readonly images?: readonly Attachment[]; readonly sessionId?: string; readonly queued?: DesktopQueuedFarmaan }) => Promise<void>;
  /** Puts a farmaan in line (ADR-0040); resolves to an error the owner can act on, or undefined. */
  readonly queueFarmaan: (request: DesktopQueueRequest) => Promise<string | undefined>;
  readonly submit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  readonly cancel: () => Promise<void>;
  readonly refreshUndoStatus: () => Promise<void>;
  readonly undoLastChange: (speakResponse?: boolean) => Promise<void>;
  readonly startNewChat: () => void;
  readonly routePhrase: (wav: Uint8Array) => void;
  readonly startDictation: (target: 'main' | 'pip') => Promise<void>;
  readonly stopDictation: () => Promise<void>;
  readonly speak: (text: string) => Promise<void>;
  readonly interruptSpeaking: () => void;
  readonly cue: (kind: 'sent') => void;
  readonly answerByVoice: (approve: boolean) => Promise<void>;
  readonly downloadVoiceModel: () => Promise<void>;
  readonly toggleVoiceListening: () => Promise<void>;
  readonly toggleComposerDictation: () => void;
  readonly switchTwinQuietly: (id: PersonaId | undefined) => Promise<void>;
  readonly choosePersona: (id: PersonaId) => Promise<void>;
  readonly speakGreeting: (id: PersonaId) => Promise<void>;
  readonly approveFileOperation: (proposal: DesktopFileOperationProposal) => Promise<void>;
  readonly approveAllFileOperations: (proposal: DesktopFileOperationProposal) => Promise<void>;
  readonly rejectFileOperation: (proposal: DesktopFileOperationProposal) => Promise<void>;
  readonly decideAction: (proposal: DesktopActionProposal, approve: boolean, always?: boolean) => Promise<void>;
  readonly changePipEnabled: (enabled: boolean) => Promise<void>;
  /** Show Activity, the default panel: close every other page. */
  readonly showActivity: () => void;
  readonly closePanel: () => void;
  readonly toggleModels: () => Promise<void>;
  readonly togglePermissions: () => void;
  readonly toggleMemories: () => void;
  readonly toggleIdentity: () => void;
  readonly toggleSaltanat: () => void;
  readonly toggleHistory: () => Promise<void>;
  readonly openSession: (id: string) => Promise<void>;
  readonly continueTask: (task: DesktopUnfinishedTask) => Promise<void>;
  readonly deleteSessions: (ids: readonly string[]) => Promise<void>;
  readonly pinSession: (id: string, pinned: boolean) => Promise<void>;
  readonly renameSession: (id: string, title: string) => Promise<void>;
}

export interface AppCore {
  readonly state: AppState;
  readonly set: AppSetters;
  readonly refs: AppRefs;
  /** Filled by the hooks during this render; read only inside handlers and effects. */
  readonly actions: AppActions;
}
