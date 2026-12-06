/**
 * One request's trace (spec §13): a tree of timed spans kept in memory and
 * written once, when the request finishes. Nesting follows the async call
 * chain (`AsyncLocalStorage`), so a desk's model calls and tools sit under the
 * desk, and a desk sits under the `delegate` tool call that started it.
 *
 * Tracing is a record, never a gate: no method throws into the request, and a
 * trace that cannot be saved is dropped.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { MAX_SPANS_PER_TRACE, type TraceAttrs, type TraceRecord, type TraceSpanRecord } from '../../storage/traces.ts';
import { requestPreview, safeAttrs, safeLabel } from './redact.ts';

export type SpanStatus = TraceSpanRecord['status'];

/** Where a finished trace goes (the app writes it to `traces.db`). */
export interface TraceSink {
  save(trace: TraceRecord, spans: readonly TraceSpanRecord[]): void;
}

export interface TraceClock {
  /** Monotonic milliseconds. */
  readonly now: () => number;
  readonly date: () => Date;
}

export type TraceOutcome =
  | { readonly kind: 'completed' }
  | { readonly kind: 'canceled' }
  | { readonly kind: 'failed'; readonly code: string }
  /** Stopped by the Resources governor (budget, loop) or a dead engine; resumable. */
  | { readonly kind: 'paused'; readonly reason: string };

/** The subset of a tool activity event a trace records (same shape as the agent's ToolActivity). */
export interface TraceToolActivity {
  readonly id: string;
  readonly toolId: string;
  readonly label: string;
  readonly status: string;
}

export interface SpanHandle {
  readonly id: string;
  /** Milliseconds since this span began. */
  elapsed(): number;
  end(status?: SpanStatus, attrs?: Readonly<Record<string, unknown>>): void;
}

interface Frame {
  readonly spanId: string | undefined;
  /** Tool spans running in this frame; work started meanwhile nests under the newest. */
  readonly openTools: string[];
}

const SYSTEM_CLOCK: TraceClock = { now: () => performance.now(), date: () => new Date() };

/** A thrown error's stable code, for span status and attributes. */
export function errorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) return String((error as { code: unknown }).code).slice(0, 40);
  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) return 'cancelled';
  return 'internal-error';
}

function statusFor(error: unknown): SpanStatus {
  return errorCode(error) === 'cancelled' ? 'canceled' : 'error';
}

export class RequestTrace {
  readonly id: string;
  readonly #sink: TraceSink;
  readonly #clock: TraceClock;
  readonly #t0: number;
  readonly #startedAt: Date;
  readonly #preview: string;
  readonly #sessionId: string | undefined;
  readonly #als = new AsyncLocalStorage<Frame>();
  readonly #root: Frame = { spanId: undefined, openTools: [] };
  readonly #spans: TraceSpanRecord[] = [];
  readonly #tools = new Map<string, { handle: SpanHandle; frame: Frame }>();
  #twin: string;
  #taskId: string | undefined;
  #route = 'worker';
  #dropped = 0;
  #finished = false;

  constructor(
    sink: TraceSink,
    request: { readonly twin: string; readonly prompt: string; readonly sessionId?: string; readonly incognito?: boolean },
    clock: TraceClock = SYSTEM_CLOCK,
  ) {
    this.id = randomUUID();
    this.#sink = sink;
    this.#clock = clock;
    this.#t0 = clock.now();
    this.#startedAt = clock.date();
    this.#twin = request.twin;
    this.#sessionId = request.sessionId;
    this.#preview = requestPreview(request.prompt, request.incognito === true);
  }

  /** The ledger task this request became. */
  setTask(taskId: string): void { this.#taskId = taskId; }
  /** The twin who answers (after the door). */
  setTwin(twin: string): void { this.#twin = twin; }
  setRoute(route: 'talker' | 'worker'): void { this.#route = route; }

  /** Starts a span under the current parent. End it exactly once. */
  begin(kind: string, name: string, attrs: Readonly<Record<string, unknown>> = {}): SpanHandle {
    const id = randomUUID().slice(0, 8);
    const parentId = this.#parent();
    const start = this.#clock.now();
    const startAttrs = safeAttrs(attrs);
    let ended = false;
    return {
      id,
      elapsed: () => this.#clock.now() - start,
      end: (status = 'ok', endAttrs = {}) => {
        if (ended) return;
        ended = true;
        this.#push({
          id,
          ...(parentId === undefined ? {} : { parentId }),
          kind,
          name: safeLabel(name),
          startMs: start - this.#t0,
          durationMs: this.#clock.now() - start,
          status,
          attrs: { ...startAttrs, ...safeAttrs(endAttrs) },
        });
      },
    };
  }

  /** A point event (a decision, a verdict, a ledger note). */
  event(kind: string, name: string, attrs: Readonly<Record<string, unknown>> = {}, status: SpanStatus = 'ok'): void {
    this.begin(kind, name, attrs).end(status);
  }

  /** Runs `work` as a span; spans started inside nest under it. Errors pass through unchanged. */
  async within<T>(kind: string, name: string, attrs: Readonly<Record<string, unknown>>, work: () => Promise<T>): Promise<T> {
    const span = this.begin(kind, name, attrs);
    try {
      const result = await this.#als.run({ spanId: span.id, openTools: [] }, work);
      span.end('ok');
      return result;
    } catch (error) {
      span.end(statusFor(error), { code: errorCode(error) });
      throw error;
    }
  }

  /** Tool activity from the agent or a desk: `running` opens a span, any other status closes it. */
  tool(activity: TraceToolActivity): void {
    if (this.#finished) return;
    const open = this.#tools.get(activity.id);
    if (activity.status === 'running') {
      if (open) return;
      const handle = this.begin('tool', activity.label, { tool: activity.toolId });
      const frame = this.#frame();
      frame.openTools.push(handle.id);
      this.#tools.set(activity.id, { handle, frame });
      return;
    }
    if (!open) {
      this.event('tool', activity.label, { tool: activity.toolId, outcome: activity.status }, activity.status === 'done' ? 'ok' : 'error');
      return;
    }
    this.#tools.delete(activity.id);
    const index = open.frame.openTools.lastIndexOf(open.handle.id);
    if (index >= 0) open.frame.openTools.splice(index, 1);
    const status: SpanStatus = activity.status === 'done' ? 'ok' : activity.status === 'rejected' ? 'canceled' : 'error';
    open.handle.end(status, activity.status === 'done' ? {} : { outcome: activity.status });
  }

  /** A ledger note (desk help, verify, privacy, cloud, memory): kind and safe attributes only. */
  note(kind: string, payload: Readonly<Record<string, unknown>> = {}): void {
    if (this.#finished) return;
    const status: SpanStatus = /(?:failed|blocked|refused)$/u.test(kind) ? 'error' : 'ok';
    this.event(kind.split('.')[0] ?? 'note', kind, payload, status);
  }

  /** Writes the trace once. Open tool spans are closed as canceled. Never throws. */
  finish(outcome: TraceOutcome): void {
    if (this.#finished) return;
    for (const { handle } of this.#tools.values()) handle.end('canceled', { outcome: 'unfinished' });
    this.#tools.clear();
    this.#finished = true;
    const record: TraceRecord = {
      id: this.id,
      ...(this.#taskId === undefined ? {} : { taskId: this.#taskId }),
      ...(this.#sessionId === undefined ? {} : { sessionId: this.#sessionId }),
      twin: this.#twin,
      startedAt: this.#startedAt.toISOString(),
      durationMs: this.#clock.now() - this.#t0,
      outcome: outcome.kind === 'failed' ? `failed:${outcome.code}` : outcome.kind === 'paused' ? `paused:${outcome.reason}` : outcome.kind,
      route: this.#route,
      preview: this.#preview,
      spanCount: this.#spans.length,
      dropped: this.#dropped,
    };
    try {
      this.#sink.save(record, this.#spans);
    } catch {
      // A trace is a record, not a gate.
    }
  }

  /** The spans so far (tests and the in-process viewer). */
  spans(): readonly TraceSpanRecord[] { return this.#spans; }

  #frame(): Frame { return this.#als.getStore() ?? this.#root; }

  #parent(): string | undefined {
    const frame = this.#frame();
    return frame.openTools.at(-1) ?? frame.spanId;
  }

  #push(span: TraceSpanRecord): void {
    if (this.#finished) return;
    if (this.#spans.length >= MAX_SPANS_PER_TRACE) {
      this.#dropped += 1;
      return;
    }
    this.#spans.push(span);
  }
}

export type { TraceAttrs };
