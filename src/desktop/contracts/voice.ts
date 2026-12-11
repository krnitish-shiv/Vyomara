/** IPC contract: Speech results, speech recognition and setup, and the mini window (PiP). */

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
