/** The Mac system-control port (volume, dark mode, clipboard, keystrokes, screen text, ...). */

/** Something the Mac itself does; the desktop implements it (see MacSystemControl). */
export type SystemAction =
  | { readonly kind: 'volume'; readonly level: number }
  | { readonly kind: 'mute' }
  | { readonly kind: 'unmute' }
  | { readonly kind: 'dark_mode'; readonly state: 'on' | 'off' | 'toggle' }
  | { readonly kind: 'lock_screen' }
  | { readonly kind: 'sleep' }
  | { readonly kind: 'screenshot' }
  /** Screen understanding: the text on screen via on-device OCR (the image never leaves the Mac). */
  | { readonly kind: 'read_screen' }
  | { readonly kind: 'clipboard_get' }
  | { readonly kind: 'clipboard_set'; readonly text: string }
  | { readonly kind: 'notify'; readonly title: string; readonly text: string }
  | { readonly kind: 'type_text'; readonly text: string }
  | { readonly kind: 'press_key'; readonly key: string }
  | { readonly kind: 'open_settings'; readonly pane: string }
  | { readonly kind: 'wifi'; readonly state: 'on' | 'off' }
  | { readonly kind: 'running_apps' };

export interface SystemResult {
  /** What happened, for the model ("Volume set to 40%"). */
  readonly detail: string;
  /** Clipboard text, when read. */
  readonly text?: string;
  /** The screenshot file. */
  readonly path?: string;
  readonly apps?: readonly string[];
}

export interface SystemControlPort {
  perform(action: SystemAction, signal: AbortSignal): Promise<SystemResult>;
}
