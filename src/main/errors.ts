/** The only error text the renderer sees: known, safe messages; everything else a generic line. */
import { AgentError } from '../agent/index.ts';
import { FileOperationApprovalError } from '../empire/governance/safety/file-operation-approval.ts';
import { ActionApprovalError } from '../empire/governance/safety/action-approval.ts';
import { ProviderError } from '../engines/llm/index.ts';
import { LocalSpeechError } from '../engines/stt/local-whisper.ts';
import { MacSpeechError } from '../engines/tts/mac-speech.ts';
import { PersistenceError } from '../storage/sqlite-store.ts';
import { ToolExecutionError } from '../tools/executor.ts';

export function publicErrorMessage(error: unknown): string {
  if (
    error instanceof AgentError ||
    error instanceof ProviderError ||
    error instanceof ToolExecutionError ||
    error instanceof PersistenceError ||
    error instanceof MacSpeechError ||
    error instanceof LocalSpeechError ||
    error instanceof FileOperationApprovalError ||
    error instanceof ActionApprovalError
  ) {
    return error.message;
  }
  return 'The request failed safely. No success is implied; review local configuration and retry.';
}
