/** Ports the action connectors implement: shell commands, app launcher, the user's browser. */

export interface CommandResult {
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly timedOut: boolean;
  readonly output: string;
  readonly truncated: boolean;
  readonly durationMs: number;
}

export interface CommandRunnerPort {
  run(command: string, cwd: string, timeoutMs: number, signal: AbortSignal): Promise<CommandResult>;
}

/** A command left running in the background (dev server, watcher). */
export interface BackgroundCommand {
  readonly id: string;
  readonly command: string;
  readonly cwd: string;
  readonly status: 'running' | 'exited' | 'stopped';
  readonly exitCode?: number | null;
  readonly runningForSeconds: number;
  /** New output since the last read. */
  readonly output?: string;
}

export interface BackgroundCommandPort {
  start(command: string, cwd: string): BackgroundCommand;
  read(id: string, all?: boolean): BackgroundCommand;
  stop(id: string): BackgroundCommand;
  list(): BackgroundCommand[];
}

/** Window-level control of a running app. */
export type AppControlAction = 'focus' | 'hide' | 'minimize' | 'restore' | 'maximize' | 'fullscreen' | 'quit' | 'scroll-down' | 'scroll-up' | 'read-page';
/** Actions control_application accepts ("read-page" is only asked for by the browser tool). */
export const APP_CONTROL_ACTIONS: readonly AppControlAction[] = ['focus', 'hide', 'minimize', 'restore', 'maximize', 'fullscreen', 'quit', 'scroll-down', 'scroll-up'];

export interface LauncherPort {
  /** Bring forward, hide, minimize all windows of, or quit a running app. */
  controlApplication?(application: string, action: AppControlAction, signal: AbortSignal): Promise<void>;
  /** `line` jumps to that line when the editor supports it (VS Code). */
  openApplication(application: string, target: string | undefined, signal: AbortSignal, line?: number): Promise<void>;
  openUrl(url: string, application: string | undefined, signal: AbortSignal): Promise<void>;
}

export type BrowserAction =
  | { readonly kind: 'search'; readonly query: string }
  | { readonly kind: 'open'; readonly url: string }
  | { readonly kind: 'read' }
  | { readonly kind: 'click'; readonly link: number }
  | { readonly kind: 'scroll'; readonly direction: 'down' | 'up' }
  | { readonly kind: 'back' }
  /** Type into the numbered input from the last read (search boxes, forms); submit presses Enter / submits the form. */
  | { readonly kind: 'type'; readonly field: number; readonly text: string; readonly submit: boolean }
  /** Find text on the page: scrolls to it and returns the surrounding snippets. */
  | { readonly kind: 'find'; readonly text: string }
  | { readonly kind: 'tabs' }
  | { readonly kind: 'switch'; readonly tab: number }
  | { readonly kind: 'close' };

/** What the live tab shows after an action. */
export interface BrowserPage {
  readonly url: string;
  readonly title: string;
  readonly text: string;
  readonly links: readonly { readonly n: number; readonly text: string; readonly url: string }[];
  /** Visible inputs, numbered for `type`. */
  readonly inputs?: readonly { readonly n: number; readonly type: string; readonly label: string }[];
  /** The front window's tabs, after `tabs`, `switch`, or `close`. */
  readonly tabs?: readonly { readonly n: number; readonly title: string; readonly url: string; readonly active: boolean }[];
  /** After `find`. */
  readonly found?: { readonly matched: boolean; readonly snippets: readonly string[] };
  /** Google result list, when the page is a Google search. */
  readonly results?: readonly { readonly title: string; readonly url: string; readonly snippet: string }[];
  readonly captcha?: boolean;
  readonly scroll?: number;
  readonly height?: number;
  readonly viewport?: number;
}

export interface BrowserPort {
  perform(action: BrowserAction, signal: AbortSignal): Promise<BrowserPage>;
}
