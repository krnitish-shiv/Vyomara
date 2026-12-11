import { ToolRegistry } from './contracts.ts';
import type { AppConfig } from '../config/config.ts';
import { registerFilesystemTools } from './filesystem/index.ts';
import type { FileOperationApprovalPort } from '../desktop/contracts.ts';
import { registerActionTools } from './actions/index.ts';
import { registerWebTools } from './web/index.ts';
import type { ActionToolPorts } from './actions/index.ts';
import { registerPlanTool } from './agent/plan.ts';
import { registerMemoryTool } from './agent/memory.ts';
import { registerUtilityTools } from './utility/index.ts';
import { registerGitTools } from './git/index.ts';
import { registerProblemsTool } from './problems/index.ts';
import { registerExploreTool, type ExplorePort } from './agent/explore.ts';
import { registerDelegateTool, type DelegatePort } from './agent/delegate.ts';
import { registerTwinAskTool, type TwinAskPort } from './agent/twin-ask.ts';
import { registerSkillTools, type SkillsPort } from './agent/skills.ts';
import { registerMcpTools } from './mcp/index.ts';
import { registerSystemTool } from './system/index.ts';
import { registerMailTool } from './mail/index.ts';
import { registerMacAppsTool } from './mac-apps/index.ts';
import { registerMessageDraftTool } from './messages/index.ts';
import { registerMapsTool } from './maps/index.ts';
import { registerShortcutsTool } from './shortcuts/index.ts';
import { registerPlannerTool } from './planner/index.ts';
import { registerImageTool } from './image/index.ts';
import { registerVscodeTool } from './vscode/index.ts';
import { registerFileKnowledgeTool, type FileKnowledgePort } from './knowledge/index.ts';
import { MAX_MODEL_TOOLS } from '../engines/llm/index.ts';
import type { MemoryPort } from '../storage/memory-store.ts';

export interface ToolRegistryOptions {
  readonly includeFilesystemTools?: boolean;
  /** Enables write_file, edit_file, create_directory, and delete_path (each reviewed by the user). */
  readonly fileOperationApproval?: FileOperationApprovalPort;
  /** Enables run_command, open_application, open_url, fetch_url, web_search (each approved by the user). */
  readonly actions?: ActionToolPorts;
  /** Enables remember: lasting facts for future conversations. */
  readonly memory?: MemoryPort;
  /** Enables explore: a read-only helper agent; `run` is filled in once the request's provider exists. */
  readonly explore?: ExplorePort;
  /** Enables delegate: the twins' inner team; `run` is filled in once the request's provider exists. */
  readonly delegate?: DelegatePort;
  /** Enables ask_twin (the quiet ask); `ask` is filled in once the request's provider exists. */
  readonly twinAsk?: TwinAskPort;
  /** Enables open_skill, and learn_skill when `actions` can ask the owner (ADR-0040). */
  readonly skills?: SkillsPort;
  /** Enables search_my_files: the owner's chosen folders (file knowledge index); absent when the index is off. */
  readonly fileKnowledge?: FileKnowledgePort;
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
    if (options.actions.planner) registerPlannerTool(registry, options.actions.planner, options.actions.approval);
    if (options.actions.mail) registerMailTool(registry, options.actions.mail, options.actions.approval);
    if (options.actions.macApps) registerMacAppsTool(registry, options.actions.macApps, options.actions.approval);
    if (options.actions.messages) registerMessageDraftTool(registry, options.actions.messages, options.actions.approval);
    if (options.actions.maps) registerMapsTool(registry, options.actions.maps, options.actions.approval, options.actions.approvalMemory);
    if (options.actions.shortcuts) registerShortcutsTool(registry, options.actions.shortcuts, options.actions.approval);
    if (options.actions.image) registerImageTool(registry, options.actions.image, options.actions.approval);
  }
  if (options.delegate) registerDelegateTool(registry, options.delegate);
  if (options.twinAsk) registerTwinAskTool(registry, options.twinAsk);
  if (options.skills) registerSkillTools(registry, options.skills, options.actions?.approval);
  // Clock, calculator, units, dates, and Mac status always; weather, rates, and versions with web access.
  registerUtilityTools(registry, options.actions);
  if (options.fileKnowledge) registerFileKnowledgeTool(registry, options.fileKnowledge);
  // MCP tools last, in whatever room the tool limit leaves.
  if (options.actions?.mcp) {
    registerMcpTools(registry, options.actions.mcp, options.actions.approval, options.actions.mcpAllowed ?? new Set(), MAX_MODEL_TOOLS - registry.modelTools().length);
  }
  return registry;
}
