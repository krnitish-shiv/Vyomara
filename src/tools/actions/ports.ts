/** Ports the action tools use to reach the outside world (shell, launcher, usage, browser). */
import type { McpPort } from '../../connectors/mcp/client.ts';
import type { SystemControlPort } from '../system/index.ts';
import type { MacAppsPort } from '../../core/mac-apps.ts';
import type { MailPort } from '../../core/mail.ts';
import type { MessageDraftPort } from '../../core/messages.ts';
import type { MapsPort } from '../../core/maps.ts';
import type { ShortcutsPort } from '../../core/shortcuts.ts';
import type { PlannerPort } from '../../core/planner.ts';
import type { ImageEnginePort } from '../../core/image.ts';
import { type ActionApprovalPort, ApprovalMemory } from './approvals-memory.ts';
import type { WebClientPort } from '../web/index.ts';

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

export function isBackgroundPort(runner: unknown): runner is BackgroundCommandPort {
  return typeof runner === 'object' && runner !== null && typeof (runner as BackgroundCommandPort).start === 'function'
    && typeof (runner as BackgroundCommandPort).read === 'function';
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

export interface UsagePort {
  /** Per-app active seconds per day from `fromDay` (YYYY-MM-DD) on. */
  usageSince(fromDay: string): readonly { day: string; app: string; seconds: number }[];
}

export interface ActionToolPorts {
  readonly approval: ActionApprovalPort;
  /** Remembers commands approved with "always allow"; without it every run asks. */
  readonly approvalMemory?: ApprovalMemory;
  readonly commandRunner?: CommandRunnerPort;
  readonly launcher?: LauncherPort;
  /** Enables fetch_url (and web_search when a search backend is configured). */
  readonly web?: WebClientPort;
  /** Enables browser: driving the user's own Chrome (search, open, read, click, type, tabs). */
  readonly browser?: BrowserPort;
  /** Enables mac_control: volume, dark mode, lock, clipboard, keystrokes, settings panes, Wi-Fi. */
  readonly system?: SystemControlPort;
  /** Enables planner: the owner's Calendar and Reminders (reads free, additions approved). */
  readonly planner?: PlannerPort;
  /** Enables mail: the owner's Mac Mail (inbox and reading free, drafts approved and opened for the owner; never sends). */
  readonly mail?: MailPort;
  /** Enables mac_apps: Notes, Contacts, Music and Photos (reads free; a new note and playback changes approved). */
  readonly macApps?: MacAppsPort;
  /** Enables draft_message: WhatsApp and Slack drafts opened for the owner to send (approved; never sends). */
  readonly messages?: MessageDraftPort;
  /** Enables open_maps: Apple Maps directions or a search (approved like opening an app). */
  readonly maps?: MapsPort;
  /** Enables shortcuts: list the owner's Shortcuts freely; each run approved, every time. */
  readonly shortcuts?: ShortcutsPort;
  /** Enables make_image: the local image engine as an exclusive job (each picture approved). */
  readonly image?: ImageEnginePort;
  /** Enables screen_time: per-app active time the desktop app records locally. */
  readonly usage?: UsagePort;
  /** Tools from the user's MCP servers (mcp.json); each call is approved. */
  readonly mcp?: McpPort;
  /** MCP tools the user chose "Always allow" for, until the app quits. */
  readonly mcpAllowed?: Set<string>;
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
