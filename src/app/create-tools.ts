/** The tool executor for a request: registry, policy and approvals. */
import type { AppConfig } from '../config/config.ts';
import type { MemoryPort } from '../storage/memory-store.ts';
import type { DelegatePort } from '../tools/agent/delegate.ts';
import type { ExplorePort } from '../tools/agent/explore.ts';
import { createDefaultToolRegistry } from '../tools/default-tools.ts';
import { ToolExecutor } from '../tools/executor.ts';
import { PolicyGateway } from '../tools/policy.ts';
import type { Logger } from '../types.ts';
import type { RequestOptions } from './request.ts';
import type { TwinAskPort } from '../tools/agent/twin-ask.ts';

export function createTools(config: AppConfig, logger: Logger, memory: MemoryPort, options: RequestOptions, explore: ExplorePort = {}, delegate: DelegatePort = {}, twinAsk: TwinAskPort = {}): ToolExecutor {
  return new ToolExecutor({
    registry: createDefaultToolRegistry(config, {
      explore,
      // Always registered (an empty port when priming) so the tool list, and Ollama's cached prefix, never change.
      delegate,
      twinAsk,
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
