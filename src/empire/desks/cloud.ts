/**
 * Badal, the engine-backed desk on the opt-in cloud helper (ADR-0035).
 *
 * 1. The privacy wall (`governance/privacy.ts`) checks the twin's task text.
 *    A hit refuses with `CLOUD_REFUSAL` as the tool error, so the twin does the
 *    work locally; the ledger notes `cloud.refused { reason }`.
 * 2. The redacted task goes to the cloud models in order, with the desk brief
 *    and the report format, a fixed system prompt, and no tools. Nothing else:
 *    no memory view, history, identity card or pictures.
 * 3. A model at capacity (or offline, or breaker open) hands over to the next;
 *    quota used up, or any other failure, skips the cloud. Then the local worker
 *    does the task (`local`), and the report says so (`cloud.fallback`).
 *
 * Ledger notes carry the model and sizes only (`cloud.used { model, chars_sent }`),
 * never content, never the key.
 */
import { randomUUID } from 'node:crypto';
import type { ToolActivity } from '../../agent/index.ts';
import { ProviderError, type ModelProvider } from '../../engines/llm/index.ts';
import type { MemoryItem } from '../../storage/memory-items.ts';
import { ToolFailure } from '../../tools/contracts.ts';
import { CLOUD_REFUSAL, prepareForCloud } from '../governance/privacy.ts';
import type { DeskCard } from './registry.ts';
import { DESK_FINAL_REPORT_BRIEF, parseDeskReport, type DeskReport } from './report.ts';

/** One cloud model, already wrapped in its circuit breaker by the app. */
export interface CloudEngine {
  readonly model: string;
  readonly provider: ModelProvider;
}

export interface CloudDeskDeps {
  /** In fallback order; empty means the cloud helper is off. */
  readonly engines: readonly CloudEngine[];
  /** Both twins' forbidden memory (private vaults + kept secrets), read at call time. */
  readonly forbidden: () => readonly MemoryItem[];
  readonly ownerNames?: () => readonly string[];
  /** The local worker runs the same desk on the original task (no memory view) and returns its raw reply. */
  readonly local: (desk: DeskCard, task: string, signal: AbortSignal) => Promise<string>;
  readonly note?: (kind: string, payload: Readonly<Record<string, unknown>>) => void;
  readonly onActivity?: (activity: ToolActivity) => void;
}

/** Fixed, so it never carries anything about the owner. */
export const CLOUD_SYSTEM_PROMPT =
  'You are a careful expert helper. You get one self-contained task and nothing else: no tools, no files, no earlier conversation. Answer it as well as you can, in English.';

const OFF_MESSAGE = 'Badal (the cloud helper) is off. Do the task yourself.';

/** "ergo-1-0" → "Ergo", for the activity line. */
export function cloudModelLabel(model: string): string {
  const head = model.split(/[-_:/]/u)[0] ?? model;
  if (/^deepseek$/iu.test(head)) return 'DeepSeek';
  return head === '' ? model : head.charAt(0).toUpperCase() + head.slice(1);
}

type FallbackReason = 'quota' | 'capacity' | 'error';

export async function runCloudDesk(desk: DeskCard, task: string, signal: AbortSignal, deps: CloudDeskDeps): Promise<DeskReport> {
  if (desk.engine !== 'cloud' || deps.engines.length === 0) throw new ToolFailure(OFF_MESSAGE, 'unsupported-operation');
  const prepared = await prepareForCloud(task, {
    forbidden: deps.forbidden(),
    ...(deps.ownerNames ? { ownerNames: deps.ownerNames() } : {}),
  });
  const id = `cloud-${randomUUID()}`;
  if (!prepared.ok) {
    deps.note?.('cloud.refused', { reason: prepared.reason });
    deps.onActivity?.({ id, toolId: 'cloud_helper', label: `${desk.name} ko nahi bheja: private baat`, status: 'rejected' });
    throw new ToolFailure(CLOUD_REFUSAL, 'permission-denied');
  }

  const content = `${desk.brief}\n\nTask: ${prepared.text}\n\n${DESK_FINAL_REPORT_BRIEF}`;
  let reason: FallbackReason = 'capacity';
  for (const engine of deps.engines) {
    signal.throwIfAborted();
    const label = `${desk.name} (${cloudModelLabel(engine.model)}) se madad li`;
    deps.onActivity?.({ id, toolId: 'cloud_helper', label, status: 'running' });
    try {
      const reply = await engine.provider.complete([{ role: 'user', content }], signal, [], undefined, CLOUD_SYSTEM_PROMPT);
      const text = replyText(reply);
      deps.note?.('cloud.used', {
        model: engine.model,
        chars_sent: CLOUD_SYSTEM_PROMPT.length + content.length,
        redactions: prepared.redactions,
      });
      deps.onActivity?.({ id, toolId: 'cloud_helper', label, status: 'done' });
      return parseDeskReport(text);
    } catch (error) {
      deps.onActivity?.({ id, toolId: 'cloud_helper', label, status: 'failed' });
      if (signal.aborted || (error instanceof ProviderError && error.code === 'cancelled')) throw error;
      const code = error instanceof ProviderError ? error.code : 'error';
      deps.note?.('cloud.failed', { model: engine.model, code });
      if (code === 'unavailable' || code === 'model-not-found') continue;
      // Quota is shared by every model; other failures will not get better by switching.
      reason = code === 'quota' ? 'quota' : 'error';
      break;
    }
  }
  return runLocally(desk, task, signal, deps, reason, id);
}

async function runLocally(desk: DeskCard, task: string, signal: AbortSignal, deps: CloudDeskDeps, reason: FallbackReason, id: string): Promise<DeskReport> {
  deps.note?.('cloud.fallback', { reason });
  deps.onActivity?.({ id: `${id}-local`, toolId: 'cloud_helper', label: `${desk.name} abhi busy tha, kaam yahin local kiya`, status: 'done' });
  const report = parseDeskReport(await deps.local(desk, task, signal));
  const why = reason === 'quota' ? 'its free quota is used up for now' : reason === 'capacity' ? 'the cloud models were busy or unreachable' : 'the cloud call failed';
  return { ...report, summary: `(Done locally: the cloud helper was not used because ${why}.) ${report.summary}` };
}

function replyText(reply: unknown): string {
  const value = reply as { kind?: string; text?: unknown; content?: unknown };
  const text = value.kind === 'final' ? value.text : value.content;
  if (typeof text !== 'string' || text.trim() === '') throw new ProviderError('malformed-response', 'cloud');
  return text;
}
