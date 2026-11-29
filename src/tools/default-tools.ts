import { ToolRegistry } from './contracts.ts';
import type { AppConfig } from '../config/config.ts';
import { registerFilesystemTools } from './filesystem/index.ts';
import type { FileOperationApprovalPort } from '../desktop/contracts.ts';
import { registerActionTools } from './actions/index.ts';
import { registerWebTools } from './web/index.ts';
import type { ActionToolPorts } from './actions/index.ts';
import { registerPlanTool } from './plan-tool.ts';
import { registerMemoryTool } from './memory-tool.ts';
import { registerUtilityTools } from './utility/index.ts';
import { registerGitTools } from './git-tools.ts';
import { registerProblemsTool } from './problems-tool.ts';
import { registerExploreTool, type ExplorePort } from './explore-tool.ts';
import { registerDelegateTool, type DelegatePort } from './delegate-tool.ts';
import { registerMcpTools } from './mcp-tools.ts';
import { registerSystemTool } from './system-tool.ts';
import { registerVscodeTool } from './vscode-tool.ts';
import { MAX_MODEL_TOOLS } from '../engines/llm/index.ts';
import type { MemoryStore } from '../storage/memory-store.ts';

export interface ToolRegistryOptions {
  readonly includeFilesystemTools?: boolean;
  /** Enables write_file, edit_file, create_directory, and delete_path (each reviewed by the user). */
  readonly fileOperationApproval?: FileOperationApprovalPort;
  /** Enables run_command, open_application, open_url, fetch_url, web_search (each approved by the user). */
  readonly actions?: ActionToolPorts;
  /** Enables remember: lasting facts for future conversations. */
  readonly memory?: MemoryStore;
  /** Enables explore: a read-only helper agent; `run` is filled in once the request's provider exists. */
  readonly explore?: ExplorePort;
  /** Enables delegate: the twins' inner team; `run` is filled in once the request's provider exists. */
  readonly delegate?: DelegatePort;
}

export function createDefaultToolRegistry(
  config: AppConfig,
  options: ToolRegistryOptions = {},
): ToolRegistry {
  const registry = new ToolRegistry();
  registerPlanTool(registry);
  if (options.memory) registerMemoryTool(registry, options.memory);
  const includeFilesystemTools = options.includeFilesystemTools ?? config.filesystemAllowedRoots.length > 0;
  if (includeFilesystemTools) {
    registerFilesystemTools(registry, config, {}, options.fileOperationApproval);
    registerGitTools(registry, config, options.actions);
    registerProblemsTool(registry, config, options.actions);
    if (options.explore) registerExploreTool(registry, options.explore);
  }
  if (options.actions) {
    registerActionTools(registry, config, options.actions);
    registerWebTools(registry, config, options.actions);
    if (includeFilesystemTools) registerVscodeTool(registry, config, options.actions);
    if (options.actions.system) registerSystemTool(registry, options.actions.system, options.actions.approval);
  }
  if (options.delegate) registerDelegateTool(registry, options.delegate);
  // Clock, calculator, units, dates, and Mac status always; weather, rates, and versions with web access.
  registerUtilityTools(registry, options.actions);
  // MCP tools last, in whatever room the tool limit leaves.
  if (options.actions?.mcp) {
    registerMcpTools(registry, options.actions.mcp, options.actions.approval, options.actions.mcpAllowed ?? new Set(), MAX_MODEL_TOOLS - registry.modelTools().length);
  }
  return registry;
}
