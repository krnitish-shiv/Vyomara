/** The terminal app: argument parsing, interactive chat, and one-shot requests. */
import { existsSync } from 'node:fs';
import { AgentError } from '../agent/index.ts';
import { readModelSettings, runRequest, withMode, withSavedModelSettings } from '../app/application.ts';
import { runTaskCommand, TASK_COMMANDS } from './tasks.ts';
import { type AppConfig, loadConfig, validateOllamaModel } from '../config/config.ts';
import { ChromeBrowser } from '../connectors/chrome.ts';
import { MacApplicationLauncher } from '../connectors/mac/launcher.ts';
import { MacSystemControl } from '../connectors/mac/system-control.ts';
import { MacApps } from '../connectors/mac/apps.ts';
import { MacMail } from '../connectors/mac/mail.ts';
import { MacMaps } from '../connectors/mac/maps.ts';
import { MacMessageDrafts } from '../connectors/mac/messages.ts';
import { MacShortcuts } from '../connectors/mac/shortcuts.ts';
import { MacPlanner } from '../connectors/mac/planner.ts';
import { McpManager, readMcpConfig } from '../connectors/mcp/client.ts';
import { ShellCommandRunner } from '../connectors/shell/runner.ts';
import { HttpWebClient } from '../connectors/web/client.ts';
import { DEFAULT_PERSONA, isPersonaId, personaFor, type PersonaId, PERSONAS } from '../core/persona.ts';
import { createLogger } from '../diagnostics/logger.ts';
import { ProviderError } from '../engines/llm/index.ts';
import { PersistenceError, SqliteStore } from '../storage/sqlite-store.ts';
import { ApprovalMemory } from '../tools/actions/index.ts';
import { ToolExecutionError } from '../tools/executor.ts';
import { terminalActionApproval, terminalFileApproval } from './approvals.ts';
import { printActivity, printPlan } from './output.ts';
import { printStorageUsage, runStorageCommand } from './storage-commands.ts';
import { FILE_INDEX_COMMANDS, runFileIndexCommand } from './knowledge-commands.ts';
import { bold, dim, red, terminal } from './terminal.ts';

async function main(): Promise<void> {
  const debug = process.env.VYOM_DEBUG === '1';
  const logger = createLogger(debug ? undefined : () => undefined);
  let config: AppConfig;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    logger.failure(error);
    console.error(error instanceof Error ? error.message : 'Configuration is invalid.');
    process.exitCode = 2;
    return;
  }

  const args = process.argv.slice(2);
  if (args[0] === '--') args.shift();
  if (TASK_COMMANDS.has(args[0] ?? '')) {
    try {
      if (!runTaskCommand(args, config.dataDirectory)) {
        printStorageUsage();
        process.exitCode = 1;
      }
    } finally {
      terminal.close();
    }
    return;
  }
  if (FILE_INDEX_COMMANDS.has(args[0] ?? '')) {
    try {
      process.exitCode = await runFileIndexCommand(args, config);
    } finally {
      terminal.close();
    }
    return;
  }
  if (args[0] === '--sessions' || args[0] === '--memory') {
    try {
      await runStorageCommand(args, config.dataDirectory);
    } catch (error) {
      console.error(error instanceof PersistenceError
        ? error.message
        : 'Local data operation failed safely.');
      process.exitCode = 1;
    } finally {
      terminal.close();
    }
    return;
  }
  let sessionId: string | undefined;
  let modelOverride: string | undefined;
  let persona: PersonaId = DEFAULT_PERSONA;
  while (args[0] === '--session' || args[0] === '--model' || args[0] === '--agent') {
    const flag = args.shift();
    const value = args.shift();
    if (!value) {
      printStorageUsage();
      process.exitCode = 2;
      return;
    }
    if (flag === '--session') sessionId = value;
    else if (flag === '--agent') {
      const id = value.toLowerCase();
      if (!isPersonaId(id)) {
        console.error(`Unknown assistant "${value}". Choose one of: ${Object.keys(PERSONAS).join(', ')} (the inner team works through them).`);
        process.exitCode = 2;
        return;
      }
      persona = id;
    } else modelOverride = value;
  }
  try {
    // Settings saved from the app apply unless the environment sets them explicitly.
    const saved = readModelSettings(config);
    config = withSavedModelSettings(config, {
      ...(saved.model && !process.env.VYOM_OLLAMA_MODEL ? { model: validateOllamaModel(saved.model) } : {}),
      ...(saved.numCtx !== undefined && !process.env.VYOM_OLLAMA_NUM_CTX ? { numCtx: saved.numCtx } : {}),
      ...(saved.think !== undefined && !process.env.VYOM_OLLAMA_THINK ? { think: saved.think } : {}),
    });
    if (modelOverride) config = { ...config, ollamaModel: validateOllamaModel(modelOverride) };
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'The model name is invalid.');
    process.exitCode = 2;
    return;
  }

  // MCP servers from <data dir>/mcp.json, if any (failures are reported, never fatal).
  const mcp = new McpManager();
  try {
    const servers = await readMcpConfig(config.dataDirectory);
    if (Object.keys(servers).length > 0) {
      await mcp.start(servers);
      for (const server of mcp.status()) {
        console.error(dim(`MCP ${server.name}: ${server.state === 'ready' ? `${server.tools} tools` : `${server.state}${server.error ? ` (${server.error})` : ''}`}`));
      }
    }
  } catch (error) {
    console.error(dim(`MCP: ${error instanceof Error ? error.message : 'mcp.json could not be read'}`));
  }
  process.once('exit', () => mcp.stopAll());
  const commandRunner = new ShellCommandRunner();
  process.once('exit', () => commandRunner.stopAll());

  const actions = {
    approval: terminalActionApproval,
    approvalMemory: new ApprovalMemory(),
    commandRunner,
    mcp,
    mcpAllowed: new Set<string>(),
    web: new HttpWebClient(config.searxngUrl === undefined ? {} : { searxngUrl: config.searxngUrl }),
    ...(process.platform === 'darwin' ? { launcher: new MacApplicationLauncher() } : {}),
    // Same browsing as the desktop app: the user's own Chrome, visibly, after approval.
    ...(process.platform === 'darwin' && existsSync('/Applications/Google Chrome.app') ? { browser: new ChromeBrowser() } : {}),
    ...(process.platform === 'darwin' ? { system: new MacSystemControl(), planner: new MacPlanner(), mail: new MacMail(), macApps: new MacApps(), messages: new MacMessageDrafts(), maps: new MacMaps(), shortcuts: new MacShortcuts() } : {}),
    // Screen time recorded by the desktop app, readable here too.
    usage: {
      usageSince: (day: string) => {
        const store = new SqliteStore(config.dataDirectory);
        try {
          return store.appUsageSince(day);
        } finally {
          store.close();
        }
      },
    },
  };
  const fileOperationApproval = terminalFileApproval(config);
  // VYOM_MODE=deep (spec §9.2): the deep model at its pinned context, no talker; shown here so the switch is visible.
  const worker = withMode(config);
  console.error(dim(config.provider === 'ollama'
    ? `${personaFor(persona).name} · local Ollama · ${config.mode === 'deep' ? 'Deep work · ' : ''}${worker.ollamaModel} · ${worker.ollamaNumCtx.toLocaleString()} token context`
    : `${personaFor(persona).name} · deterministic placeholder (no model service is contacted)`));

  const ask = async (prompt: string): Promise<boolean> => {
    const controller = new AbortController();
    const onInterrupt = () => controller.abort();
    process.once('SIGINT', onInterrupt);
    try {
      const result = await runRequest(prompt, controller.signal, config, logger, {
        ...(sessionId === undefined ? {} : { sessionId }),
        persona,
        onToolActivity: printActivity,
        onPlan: printPlan,
        fileOperationApproval,
        actions,
      });
      sessionId = result.sessionId;
      // "Vyomara, …" (spec §8 door): the twin called by name answered and stays active.
      if (result.answeredBy !== persona) {
        persona = result.answeredBy;
        console.error(dim(`${personaFor(persona).name} answered.`));
      }
      console.log(`\n${result.response}\n`);
      console.error(dim(`Session ID: ${result.sessionId}`));
      return true;
    } catch (error) {
      if (
        error instanceof ProviderError ||
        error instanceof AgentError ||
        error instanceof ToolExecutionError ||
        error instanceof PersistenceError
      ) {
        console.error(red(error.message));
      } else {
        console.error(red('Request failed or was cancelled. No success is implied; review configuration and retry.'));
      }
      process.exitCode = 1;
      return false;
    } finally {
      process.removeListener('SIGINT', onInterrupt);
    }
  };

  const prompt = args.join(' ').trim();
  if (prompt) {
    await ask(prompt);
    terminal.close();
    return;
  }
  if (!process.stdin.isTTY) {
    printStorageUsage();
    process.exitCode = 2;
    terminal.close();
    return;
  }
  console.error(dim('Type a request. Empty line or "exit" to quit; Ctrl+C stops the current task.'));
  while (true) {
    const line = await terminal.ask(`${bold('you ›')} `);
    if (line === undefined || line.trim() === '' || /^(?:exit|quit)$/iu.test(line.trim())) break;
    await ask(line.trim());
  }
  terminal.close();
}

void main();
