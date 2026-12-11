/** Ports the action tools use to reach the outside world (shell, launcher, usage, browser). */
import type { McpPort } from '../../connectors/mcp/client.ts';
import type { SystemControlPort } from '../system/index.ts';
import type { MailPort } from '../../core/mail.ts';
import type { PlannerPort } from '../../core/planner.ts';
import type { ImageEnginePort } from '../../core/image.ts';
import { type ActionApprovalPort, ApprovalMemory } from './approvals-memory.ts';
import type { WebClientPort } from '../web/index.ts';
import type { BackgroundCommandPort, BrowserPort, CommandRunnerPort, LauncherPort } from '../../core/contracts/actions.ts';

export {
  APP_CONTROL_ACTIONS,
  type AppControlAction,
  type BackgroundCommand,
  type BackgroundCommandPort,
  type BrowserAction,
  type BrowserPage,
  type BrowserPort,
  type CommandResult,
  type CommandRunnerPort,
  type LauncherPort,
} from '../../core/contracts/actions.ts';

export function isBackgroundPort(runner: unknown): runner is BackgroundCommandPort {
  return typeof runner === 'object' && runner !== null && typeof (runner as BackgroundCommandPort).start === 'function'
    && typeof (runner as BackgroundCommandPort).read === 'function';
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
  /** Enables make_image: the local image engine as an exclusive job (each picture approved). */
  readonly image?: ImageEnginePort;
  /** Enables screen_time: per-app active time the desktop app records locally. */
  readonly usage?: UsagePort;
  /** Tools from the user's MCP servers (mcp.json); each call is approved. */
  readonly mcp?: McpPort;
  /** MCP tools the user chose "Always allow" for, until the app quits. */
  readonly mcpAllowed?: Set<string>;
}
