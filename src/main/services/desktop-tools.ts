/**
 * The connectors behind a desktop chat request's tools (shell, MCP, Chrome,
 * Mac controls, Calendar, Mail, Notes/Contacts/Music/Photos, chat drafts,
 * Maps, Shortcuts, images, screen time) and the tool options
 * built from them. Priming must use the same options as requests, or the
 * cached prompt does not match.
 */
import { existsSync } from 'node:fs';
import { createTalkerProvider } from '../../app/application.ts';
import type { RequestOptions } from '../../app/application.ts';
import type { AppConfig } from '../../config/config.ts';
import { ChromeBrowser } from '../../connectors/chrome.ts';
import { MacApps } from '../../connectors/mac/apps.ts';
import { MacApplicationLauncher } from '../../connectors/mac/launcher.ts';
import { MacMail } from '../../connectors/mac/mail.ts';
import { MacMaps } from '../../connectors/mac/maps.ts';
import { MacMessageDrafts } from '../../connectors/mac/messages.ts';
import { MacShortcuts } from '../../connectors/mac/shortcuts.ts';
import { MacPlanner } from '../../connectors/mac/planner.ts';
import { MacSystemControl } from '../../connectors/mac/system-control.ts';
import { McpManager } from '../../connectors/mcp/client.ts';
import { ShellCommandRunner } from '../../connectors/shell/runner.ts';
import { HttpWebClient } from '../../connectors/web/client.ts';
import type { ActionApprovalManager } from '../../empire/governance/safety/action-approval.ts';
import type { FileOperationApprovalManager } from '../../empire/governance/safety/file-operation-approval.ts';
import { FullControlApproval } from '../../empire/governance/safety/full-control.ts';
import { ExclusiveImageJobs, MfluxImageEngine } from '../../engines/image.ts';
import type { SqliteStore } from '../../storage/sqlite-store.ts';
import type { PermissionsService } from './permissions.ts';

export class DesktopTools {
  readonly shellCommandRunner = new ShellCommandRunner();
  /** The user's MCP servers (mcp.json in the data folder), started at launch. */
  readonly mcpManager = new McpManager();
  readonly mcpAllowed = new Set<string>();
  /** Drives the user's Chrome for the browser tool, when Chrome is installed. */
  readonly chromeBrowser = existsSync('/Applications/Google Chrome.app') ? new ChromeBrowser() : undefined;
  readonly macSystemControl = process.platform === 'darwin' ? new MacSystemControl() : undefined;
  readonly macPlanner = process.platform === 'darwin' ? new MacPlanner() : undefined;
  readonly macMail = process.platform === 'darwin' ? new MacMail() : undefined;
  readonly macApps = process.platform === 'darwin' ? new MacApps() : undefined;
  /** The Doot connectors: chat drafts (never sent), Apple Maps, and the owner's Shortcuts. */
  readonly macDoot = process.platform === 'darwin' ? { messages: new MacMessageDrafts(), maps: new MacMaps(), shortcuts: new MacShortcuts() } : {};
  readonly macApplicationLauncher = process.platform === 'darwin'
    ? new MacApplicationLauncher()
    : undefined;
  /** Records per-app screen time locally while the app runs (screen_time tool, break nudges). */
  usageStore: SqliteStore | undefined;
  #imageQueue: ExclusiveImageJobs | undefined;
  readonly #permissions: PermissionsService;

  constructor(permissions: PermissionsService) {
    this.#permissions = permissions;
  }

  /** Spec §9.2 "Image job": one picture at a time; the talker leaves memory first and is warmed again after. */
  imageJobs(current: AppConfig): ExclusiveImageJobs {
    this.#imageQueue ??= new ExclusiveImageJobs(new MfluxImageEngine({ model: current.imageEngine?.model ?? 'schnell' }), {
      before: async () => {
        if (current.talkerModel !== undefined) await createTalkerProvider(current, current.talkerModel).unload(AbortSignal.timeout(5_000));
      },
      after: async () => {
        if (current.talkerModel !== undefined) await createTalkerProvider(current, current.talkerModel).warmUp(AbortSignal.timeout(60_000));
      },
    });
    return this.#imageQueue;
  }

  /** Tools of a desktop chat request; priming must use the same ones, or the cached prompt does not match. */
  options(
    desktopConfig: AppConfig,
    approvals: FileOperationApprovalManager,
    actionApprovals: ActionApprovalManager,
  ): Pick<RequestOptions, 'includeFilesystemTools' | 'fileOperationApproval' | 'actions'> {
    const permissions = this.#permissions;
    // Full control: edits apply at once, and everyday actions run without a card.
    if (permissions.fullControl) approvals.approveEditsAutomatically();
    return {
      includeFilesystemTools: true,
      fileOperationApproval: approvals,
      actions: {
        approval: new FullControlApproval(actionApprovals, () => permissions.fullControl),
        approvalMemory: permissions.memory,
        commandRunner: this.shellCommandRunner,
        ...(this.macApplicationLauncher ? { launcher: this.macApplicationLauncher } : {}),
        web: new HttpWebClient(desktopConfig.searxngUrl === undefined ? {} : { searxngUrl: desktopConfig.searxngUrl }),
        ...(this.chromeBrowser ? { browser: this.chromeBrowser } : {}),
        ...(this.macSystemControl ? { system: this.macSystemControl } : {}),
        ...(this.macPlanner ? { planner: this.macPlanner } : {}),
        ...(this.macMail ? { mail: this.macMail } : {}),
        ...(this.macApps ? { macApps: this.macApps } : {}),
        ...this.macDoot,
        ...(desktopConfig.imageEngine ? { image: this.imageJobs(desktopConfig) } : {}),
        ...(this.usageStore ? { usage: { usageSince: (day: string) => this.usageStore!.appUsageSince(day) } } : {}),
        mcp: this.mcpManager,
        mcpAllowed: this.mcpAllowed,
      },
    };
  }
}
