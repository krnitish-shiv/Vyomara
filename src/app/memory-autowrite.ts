/**
 * Runs the memory write pipeline (spec §4.4) after a request has returned its
 * reply: never on the reply path, never throwing into it. Off unless
 * VYOM_MEMORY_AUTOWRITE is on. A new request cancels a write still running,
 * so the next answer never waits behind it in the model queue.
 */
import type { AppConfig } from '../config/config.ts';
import { LedgerStore } from '../empire/ledger/index.ts';
import { MemoryItemStore, modelJudge, writeTurnMemory, type TwinId } from '../empire/memory/index.ts';
import type { ModelProvider } from '../engines/llm/index.ts';
import { createProvider } from './providers.ts';
import { noteTraceLater } from './tracing.ts';

/** The worker gets this long to extract and reconcile one turn. */
export const MEMORY_WRITE_TIMEOUT_MS = 30_000;

export interface MemoryWriteRequest {
  readonly twin: TwinId;
  readonly utterance: string;
  readonly reply: string;
  /** The request's ledger task, for the `memory.written` note. */
  readonly taskId?: string;
  /** The request's trace (spec §13), for the same note as a late span. */
  readonly traceId?: string;
  readonly incognito?: boolean;
}

const pending = new Set<Promise<void>>();
const running = new Set<AbortController>();

function errorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) return String((error as { code: unknown }).code);
  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) return 'cancelled';
  return 'internal-error';
}

/** Adds a step event to a ledger task that has already finished; a ledger failure is ignored. */
function noteLater(config: AppConfig, taskId: string | undefined, kind: string, payload: Readonly<Record<string, unknown>>): void {
  if (taskId === undefined) return;
  try {
    const store = new LedgerStore(config.dataDirectory);
    try {
      store.addEvent({ taskId, stepId: '-', at: new Date().toISOString(), kind, payload });
    } finally {
      store.close();
    }
  } catch {
    // The ledger is a record, not a gate.
  }
}

async function runWrite(config: AppConfig, request: MemoryWriteRequest, provider: ModelProvider, signal: AbortSignal): Promise<void> {
  let store: MemoryItemStore | undefined;
  try {
    store = new MemoryItemStore(config.dataDirectory);
    const result = await writeTurnMemory({
      provider,
      store,
      twin: request.twin,
      utterance: request.utterance,
      reply: request.reply,
      signal,
      ...(config.memoryAutoWrite === 'judge' ? { judge: modelJudge(provider) } : {}),
    });
    const written = { added: result.added, updated: result.updated, skipped: result.skipped };
    noteLater(config, request.taskId, 'memory.written', written);
    noteTraceLater(config, request.traceId, 'memory.written', written);
  } catch (error) {
    noteLater(config, request.taskId, 'memory.write_failed', { code: errorCode(error) });
    noteTraceLater(config, request.traceId, 'memory.write_failed', { code: errorCode(error) });
  } finally {
    try { store?.close(); } catch { /* already closed */ }
  }
}

/**
 * Schedules the write for after the caller has its reply. Does nothing when
 * the setting is off, in incognito, or for an empty turn. Never throws.
 */
export function scheduleMemoryWrite(config: AppConfig, request: MemoryWriteRequest, provider?: ModelProvider): void {
  if (!config.memoryAutoWrite || request.incognito || request.utterance.trim() === '') return;
  const controller = new AbortController();
  running.add(controller);
  const job = new Promise<void>(resolve => {
    setImmediate(() => {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(MEMORY_WRITE_TIMEOUT_MS)]);
      let chosen: ModelProvider;
      try {
        chosen = provider ?? createProvider(config);
      } catch {
        running.delete(controller);
        resolve();
        return;
      }
      runWrite(config, request, chosen, signal).finally(() => {
        running.delete(controller);
        resolve();
      });
    });
  });
  pending.add(job);
  void job.finally(() => pending.delete(job));
}

/** Cancels writes still running (a new request is starting); they are noted as cancelled. */
export function cancelMemoryWrites(): void {
  for (const controller of running) controller.abort();
}

/** Resolves when every scheduled write has finished (tests, and a CLI about to exit). */
export async function settleMemoryWrites(): Promise<void> {
  while (pending.size > 0) await Promise.all([...pending]);
}
