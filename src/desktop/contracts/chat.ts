/** IPC contract: Chat requests, streamed text, live speech and the agent's activity and plan. */
import type { PersonaId } from '../../core/persona.ts';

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
