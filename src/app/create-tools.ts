/** The tool executor for a request: registry, policy and approvals. */
import type { AppConfig } from '../config/config.ts';
import { deskRoster } from '../empire/desks/index.ts';
import type { MemoryPort } from '../storage/memory-store.ts';
import type { DelegatePort } from '../tools/agent/delegate.ts';
import type { ExplorePort } from '../tools/agent/explore.ts';
import { createDefaultToolRegistry } from '../tools/default-tools.ts';
import { ToolExecutor } from '../tools/executor.ts';
import { PolicyGateway } from '../tools/policy.ts';
import type { Logger } from '../types.ts';
import type { RequestOptions } from './request.ts';
import type { TwinAskPort } from '../tools/agent/twin-ask.ts';
import { DEFAULT_PERSONA } from '../core/persona.ts';
import { createSkillsPort } from './skills.ts';
import { fileKnowledgePort } from './knowledge.ts';

export function createTools(config: AppConfig, logger: Logger, memory: MemoryPort, options: RequestOptions, explore: ExplorePort = {}, delegate: DelegatePort = {}, twinAsk: TwinAskPort = {}): ToolExecutor {
  // The roster follows `config.cloudHelper`: fixed per process in the CLI (environment), and
  // changed in the desktop only when the owner flips the cloud switch (then the model is primed
  // again). Between flips priming and every request get the same roster and delegate text.
  delegate.roster ??= deskRoster(config.cloudHelper !== undefined);
  return new ToolExecutor({
    registry: createDefaultToolRegistry(config, {
      explore,
      // Always registered (an empty port when priming) so the tool list, and Ollama's cached prefix, never change.
      delegate,
      twinAsk,
      // Always registered (priming too): open_skill, and learn_skill where the owner can approve.
      skills: createSkillsPort(config.dataDirectory, options.persona ?? DEFAULT_PERSONA),
      // The file knowledge index: on only when the owner chose folders, fixed for the process (cached prefix).
      ...(config.knowledgeFolders && config.knowledgeFolders.length > 0 ? { fileKnowledge: fileKnowledgePort(config) } : {}),
      ...(options.includeFilesystemTools === undefined ? {} : { includeFilesystemTools: options.includeFilesystemTools }),
      ...(options.fileOperationApproval ? { fileOperationApproval: options.fileOperationApproval } : {}),
      ...(options.actions ? { actions: options.actions } : {}),
      memory,
    }),
    policy: new PolicyGateway({
      allowedEffects: options.actions ? ['launch', 'shell', 'network'] : [],
    }),
    config,
    logger,
  });
}
