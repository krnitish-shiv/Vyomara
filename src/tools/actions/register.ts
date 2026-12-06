/** Registers the action tools: run_command, apps, open_url, browser, usage. */
import type { AppConfig } from '../../config/config.ts';
import type { Tool, ToolRegistry } from '../contracts.ts';
import { resolveSafeFilesystemPath } from '../filesystem/index.ts';
import { DEFAULT_BROWSER } from './approvals-memory.ts';
import { type ActionToolPorts, type AppControlAction, type BrowserAction, isBackgroundPort } from './ports.ts';
import { applicationError, type ApplicationInput, type ApplicationOutput, type BrowserInput, browserInputError, commandError, type CommandInput, type CommandOutput, controlError, dropNulls, isRecord, normalizeApplicationName, urlError, type UrlInput, type UrlOutput } from './validation.ts';

export function registerActionTools(
  registry: ToolRegistry,
  config: AppConfig,
  ports: ActionToolPorts,
): void {
  const { approval, commandRunner, approvalMemory, launcher } = ports;
  const maxTimeoutSeconds = Math.floor(config.commandTimeoutMs / 1_000);

  if (commandRunner) {
    const runCommand: Tool<CommandInput, CommandOutput> = {
      id: 'run_command',
      effect: 'shell',
      description: `Run a shell command (zsh) in a directory after the user approves it, e.g. tests, builds, git, package managers. Output (stdout+stderr) and exit code are returned. Commands must not wait for input. Default timeout ${Math.min(120, maxTimeoutSeconds)}s.${isBackgroundPort(commandRunner) ? ' For servers and watchers that keep running (pnpm dev, npm start, a watch mode), set background=true: it returns an id and the first output, keeps running after this request, and command_output reads or stops it.' : ''}`,
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'The exact shell command, e.g. "pnpm test" or "git status".', maxLength: 8_000 },
          cwd: { type: 'string', description: 'Absolute working directory, usually the project root.', maxLength: 4_096 },
          timeout_seconds: { type: 'integer', description: 'Optional timeout in seconds.', minimum: 1, maximum: maxTimeoutSeconds },
          ...(isBackgroundPort(commandRunner) ? { background: { type: 'boolean' as const, description: 'Optional: keep it running in the background (servers, watchers).' } } : {}),
        },
        required: ['command', 'cwd'],
        additionalProperties: false,
      },
      normalizeInput: dropNulls,
      validateInput: (value): value is CommandInput => commandError(value, maxTimeoutSeconds) === undefined,
      inputError: value => commandError(value, maxTimeoutSeconds),
      validateOutput: (value): value is CommandOutput =>
        isRecord(value) && (value.status === 'completed' || value.status === 'rejected'),
      async run(input, signal) {
        const cwd = (await resolveSafeFilesystemPath(input.cwd, config, 'directory', signal)).target;
        const timeoutSeconds = input.timeout_seconds ?? Math.min(120, maxTimeoutSeconds);
        const remembered = approvalMemory?.has(input.command, cwd) === true;
        const decision = remembered || await approval.request(
          { kind: 'command', command: input.command, cwd, timeoutSeconds },
          signal,
        );
        if (!decision) return { status: 'rejected', command: input.command, cwd };
        if (decision === 'always') approvalMemory?.allow(input.command, cwd);
        if (input.background === true && isBackgroundPort(commandRunner)) {
          const started = commandRunner.start(input.command, cwd);
          // A moment for servers to print their address or first error.
          for (let waited = 0; waited < 8_000 && !signal.aborted; waited += 500) {
            await new Promise(resolve => setTimeout(resolve, 500));
            if (commandRunner.read(started.id, true).status !== 'running') break;
            if (waited >= 3_000 && /localhost:\d+|127\.0\.0\.1:\d+|ready|listening|compiled|error/iu.test(commandRunner.read(started.id, true).output ?? '')) break;
          }
          const now = commandRunner.read(started.id);
          return {
            status: 'completed',
            command: input.command,
            cwd,
            approval: remembered ? 'remembered' : 'user',
            background: true,
            id: now.id,
            state: now.status,
            ...(now.exitCode === undefined ? {} : { exitCode: now.exitCode }),
            output: now.output ?? '',
            note: now.status === 'running' ? `Running in the background as ${now.id}. Read new output or stop it with command_output.` : 'It already exited; see output.',
          };
        }
        const result = await commandRunner.run(input.command, cwd, timeoutSeconds * 1_000, signal);
        return {
          status: 'completed',
          command: input.command,
          cwd,
          approval: remembered ? 'remembered' : 'user',
          exitCode: result.exitCode,
          timedOut: result.timedOut,
          output: result.output,
          truncated: result.truncated,
          durationMs: result.durationMs,
        };
      },
    };
    registry.register(runCommand);

    if (isBackgroundPort(commandRunner)) {
      const background = commandRunner;
      const outputTool: Tool<{ id?: string; action?: string }, Record<string, unknown>> = {
        id: 'command_output',
        effect: 'read',
        description: 'Manage commands started with run_command background=true: "read" (default) returns the new output since the last read and whether it is still running, "stop" stops it, "list" shows all of them.',
        parameters: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'The id returned by run_command (not needed for "list").', maxLength: 20 },
            action: { type: 'string', description: '"read" (default), "stop", or "list".', maxLength: 5 },
          },
          additionalProperties: false,
        },
        normalizeInput: dropNulls,
        validateInput: (value): value is { id?: string; action?: string } => isRecord(value)
          && (value.action === undefined || value.action === 'read' || value.action === 'stop' || value.action === 'list')
          && (value.action === 'list' || typeof value.id === 'string'),
        inputError: value => (isRecord(value) && (value.action === 'list' || typeof value.id === 'string') ? 'action must be read, stop, or list.' : 'id is required (from run_command), unless action is "list".'),
        validateOutput: (value): value is Record<string, unknown> => isRecord(value),
        async run(input) {
          if (input.action === 'list') return { commands: background.list() };
          const id = input.id as string;
          return input.action === 'stop' ? { ...background.stop(id) } : { ...background.read(id) };
        },
      };
      registry.register(outputTool);
    }
  }

  if (launcher) {
    const openApplication: Tool<ApplicationInput, ApplicationOutput> = {
      id: 'open_application',
      effect: 'launch',
      description: 'Open a macOS application after the user approves, optionally with a file or folder (and, for VS Code, a line). Examples: {"application":"Visual Studio Code","path":"/Users/me/Projects/app"} opens a project; {"application":"Visual Studio Code","path":"/Users/me/Projects/app/src/cart.js","line":9} opens a file at line 9; {"application":"Google Chrome"}.',
      parameters: {
        type: 'object',
        properties: {
          application: { type: 'string', description: 'Application name, e.g. "Visual Studio Code", "Google Chrome", "Finder", "Notes".', maxLength: 80 },
          path: { type: 'string', description: 'Optional absolute file or folder to open in it.', maxLength: 4_096 },
          line: { type: 'integer', description: 'Optional line number to jump to in a file (VS Code).', minimum: 1 },
        },
        required: ['application'],
        additionalProperties: false,
      },
      normalizeInput: dropNulls,
      validateInput: (value): value is ApplicationInput => applicationError(value) === undefined,
      inputError: applicationError,
      validateOutput: (value): value is ApplicationOutput =>
        isRecord(value) && (value.status === 'opened' || value.status === 'rejected'),
      async run(input, signal) {
        const application = normalizeApplicationName(input.application);
        let target: string | undefined;
        if (input.path !== undefined) {
          try {
            target = (await resolveSafeFilesystemPath(input.path, config, 'directory', signal)).target;
          } catch {
            target = (await resolveSafeFilesystemPath(input.path, config, 'file', signal)).target;
          }
        }
        const line = target === undefined ? undefined : input.line;
        const remembered = approvalMemory?.hasGrant({ kind: 'app', application }) === true;
        const approved = remembered || await approval.request(
          {
            kind: 'application',
            application,
            ...(target === undefined ? {} : { target }),
            ...(line === undefined ? {} : { line }),
          },
          signal,
        );
        if (!approved) return { status: 'rejected', application, ...(target === undefined ? {} : { path: target }) };
        if (approved === 'always') approvalMemory?.grant({ kind: 'app', application });
        await launcher.openApplication(application, target, signal, line);
        return {
          status: 'opened',
          application,
          ...(target === undefined ? {} : { path: target }),
          approval: remembered ? 'remembered' : 'user',
        };
      },
    };
    registry.register(openApplication);

    const controlApplication = launcher.controlApplication?.bind(launcher);
    if (controlApplication) {
      const controlTool: Tool<{ readonly application: string; readonly action: AppControlAction }, Record<string, unknown>> = {
        id: 'control_application',
        effect: 'launch',
        description: 'Control a running macOS app\'s windows: "focus" brings it to the front, "hide" hides it, "minimize" sends its windows to the Dock, "restore" brings minimized windows back, "maximize" fills the screen with its front window, "fullscreen" toggles macOS full screen, "quit" closes the app (it may ask to save). Use this instead of AppleScript in run_command.',
        parameters: {
          type: 'object',
          properties: {
            application: { type: 'string', description: 'Application name, e.g. "Visual Studio Code".', maxLength: 80 },
            action: { type: 'string', description: 'One of: focus, hide, minimize, restore, maximize, fullscreen, quit, scroll-down, scroll-up.', maxLength: 16 },
          },
          required: ['application', 'action'],
          additionalProperties: false,
        },
        normalizeInput: dropNulls,
        validateInput: (value): value is { readonly application: string; readonly action: AppControlAction } => controlError(value) === undefined,
        inputError: controlError,
        validateOutput: (value): value is Record<string, unknown> => isRecord(value) && typeof value.status === 'string',
        async run(input, signal) {
          const application = normalizeApplicationName(input.application);
          const action = input.action;
          // A standing app grant covers harmless window actions; quitting always asks.
          const remembered = action !== 'quit' && approvalMemory?.hasGrant({ kind: 'app', application }) === true;
          const approved = remembered || await approval.request({ kind: 'app-control', application, action }, signal);
          if (!approved) return { status: 'rejected', application, action };
          if (approved === 'always' && action !== 'quit') approvalMemory?.grant({ kind: 'app', application });
          await controlApplication(application, action, signal);
          return { status: 'done', application, action, approval: remembered ? 'remembered' : 'user' };
        },
      };
      registry.register(controlTool);
    }

    const openUrl: Tool<UrlInput, UrlOutput> = {
      id: 'open_url',
      effect: 'network',
      description: 'Show a web page to the USER in their browser (after approval) when they only want it opened, e.g. "open YouTube", "github.com kholo". You cannot see the page afterwards, so never use it when the user expects an answer: to search or read in Chrome and answer from it use browser; to read a page in the background use fetch_url. Optional browser, e.g. "Google Chrome" or "Safari".',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Full http(s) address.', maxLength: 4_096 },
          browser: { type: 'string', description: 'Optional browser application name.', maxLength: 80 },
        },
        required: ['url'],
        additionalProperties: false,
      },
      normalizeInput: dropNulls,
      validateInput: (value): value is UrlInput => urlError(value) === undefined,
      inputError: urlError,
      validateOutput: (value): value is UrlOutput =>
        isRecord(value) && (value.status === 'opened' || value.status === 'rejected'),
      async run(input, signal) {
        const browser = input.browser === undefined ? undefined : normalizeApplicationName(input.browser);
        const url = new URL(input.url).toString();
        const browserGrant = { kind: 'browser', browser: browser ?? DEFAULT_BROWSER } as const;
        const remembered = approvalMemory?.hasGrant(browserGrant) === true;
        const approved = remembered || await approval.request(
          { kind: 'url', url, ...(browser === undefined ? {} : { application: browser }) },
          signal,
        );
        if (!approved) return { status: 'rejected', url, ...(browser === undefined ? {} : { browser }) };
        if (approved === 'always') approvalMemory?.grant(browserGrant);
        await launcher.openUrl(url, browser, signal);
        return { status: 'opened', url, ...(browser === undefined ? {} : { browser }), approval: remembered ? 'remembered' : 'user' };
      },
    };
    registry.register(openUrl);
  }

  const browser = ports.browser;
  if (browser) {
    const windowChars = Math.max(1_000, config.maxToolOutputChars - 5_000);
    const browserGrant = { kind: 'browser', browser: 'Google Chrome' } as const;
    const browserTool: Tool<BrowserInput, Record<string, unknown>> = {
      id: 'browser',
      effect: 'network',
      description: 'Use the user\'s Google Chrome like a person, visibly (after approval): "search" Google and read the results, "open" any site, "read" the front tab (what the user is looking at, including pages they are signed in to), "click" a link by its number from the last read, "type" text into a numbered input from the last read (search boxes, forms; submit=true presses Enter), "find" text on the page, "scroll" down/up, "back", "tabs" (list the window\'s tabs), "switch" to a tab, "close" the tab. Returns the page title, URL, text (long pages: read again with offset = nextOffset), numbered links, and numbered inputs. Use it to browse for anything: research, prices, docs, comparisons, following links across pages, searching inside a site. If a page asks for a CAPTCHA or sign-in, stop and tell the user; never try to get around it.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', description: 'search, open, read, click, type, find, scroll, back, tabs, switch, or close.', maxLength: 8 },
          query: { type: 'string', description: 'For search: the search words.', maxLength: 400 },
          url: { type: 'string', description: 'For open: full http(s) address.', maxLength: 4_096 },
          link: { type: 'integer', description: 'For click: link number from the last read.', minimum: 1, maximum: 200 },
          field: { type: 'integer', description: 'For type: input number from the last read.', minimum: 1, maximum: 200 },
          text: { type: 'string', description: 'For type: the text to enter; for find: the words to look for.', maxLength: 2_000 },
          submit: { type: 'boolean', description: 'For type: press Enter / submit the form afterwards.' },
          tab: { type: 'integer', description: 'For switch: tab number from tabs.', minimum: 1, maximum: 200 },
          direction: { type: 'string', description: 'For scroll: "down" (default) or "up".', maxLength: 4 },
          offset: { type: 'integer', description: 'For read: character offset from a previous truncated result.', minimum: 0 },
        },
        required: ['action'],
        additionalProperties: false,
      },
      normalizeInput: dropNulls,
      validateInput: (value): value is BrowserInput => browserInputError(value) === undefined,
      inputError: browserInputError,
      validateOutput: (value): value is Record<string, unknown> => isRecord(value) && typeof value.status === 'string',
      async run(input, signal) {
        const action = browserActionFor(input);
        // One "always allow" for Chrome covers browsing; otherwise each navigation asks.
        const remembered = approvalMemory?.hasGrant(browserGrant) === true;
        if (!remembered) {
          const target = action.kind === 'search'
            ? `https://www.google.com/search?q=${encodeURIComponent(action.query)}`
            : action.kind === 'open' ? action.url : undefined;
          const decision = target
            ? await approval.request({ kind: 'url', url: target, application: 'Google Chrome' }, signal)
            : await approval.request({ kind: 'app-control', application: 'Google Chrome', action: 'read-page' }, signal);
          if (!decision) return { status: 'rejected', action: input.action };
          if (decision === 'always') approvalMemory?.grant(browserGrant);
        }
        const page = await browser.perform(action, signal);
        const offset = Math.min(input.offset ?? 0, page.text.length);
        const text = page.text.slice(offset, offset + windowChars);
        const nextOffset = offset + text.length;
        return {
          status: 'done',
          action: input.action,
          url: page.url,
          title: page.title,
          ...(page.captcha ? { warning: 'The page shows a CAPTCHA or "unusual traffic" check. Stop and ask the user to deal with it in Chrome.' } : {}),
          ...(page.results && page.results.length > 0 ? { results: page.results } : {}),
          text,
          totalChars: page.text.length,
          ...(nextOffset < page.text.length ? { truncated: true, nextOffset } : {}),
          ...(offset === 0 ? { links: page.links.slice(0, 60) } : {}),
          ...(offset === 0 && page.inputs && page.inputs.length > 0 ? { inputs: page.inputs.slice(0, 40) } : {}),
          ...(page.tabs ? { tabs: page.tabs.slice(0, 60) } : {}),
          ...(page.found ? { found: page.found } : {}),
          ...(page.height !== undefined && page.scroll !== undefined && page.viewport !== undefined
            ? { scrolledTo: `${Math.round(((page.scroll + page.viewport) / Math.max(page.height, 1)) * 100)}% of the page` }
            : {}),
        };
      },
    };
    registry.register(browserTool);
  }
}

function browserActionFor(input: BrowserInput): BrowserAction {
  switch (input.action) {
    case 'search': return { kind: 'search', query: (input.query ?? '').trim() };
    case 'open': return { kind: 'open', url: new URL(input.url ?? '').href };
    case 'click': return { kind: 'click', link: input.link ?? 1 };
    case 'scroll': return { kind: 'scroll', direction: input.direction ?? 'down' };
    case 'type': return { kind: 'type', field: input.field ?? 1, text: input.text ?? '', submit: input.submit === true };
    case 'find': return { kind: 'find', text: (input.text ?? '').trim() };
    case 'switch': return { kind: 'switch', tab: input.tab ?? 1 };
    case 'tabs': return { kind: 'tabs' };
    case 'close': return { kind: 'close' };
    case 'back': return { kind: 'back' };
    default: return { kind: 'read' };
  }
}
