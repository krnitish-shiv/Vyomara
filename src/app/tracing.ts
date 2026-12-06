/** Request tracing (spec §13) for the app: start a trace, read traces back, add late spans. */
import { randomUUID } from 'node:crypto';
import type { AppConfig } from '../config/config.ts';
import { RequestTrace, safeAttrs, TraceStore, type StoredTrace, type TraceRecord } from '../empire/tracing/index.ts';

/** Starts a request's trace; it is written to `traces.db` once, on `finish`. */
export function startTrace(
  config: AppConfig,
  request: { readonly twin: string; readonly prompt: string; readonly sessionId?: string; readonly incognito?: boolean },
): RequestTrace {
  return new RequestTrace({
    save(trace, spans) {
      const store = new TraceStore(config.dataDirectory);
      try {
        store.save(trace, spans);
      } finally {
        store.close();
      }
    },
  }, request);
}

/** Newest traces first. */
export function recentTraces(config: AppConfig, limit = 50): readonly TraceRecord[] {
  const store = new TraceStore(config.dataDirectory);
  try {
    return store.recent(limit);
  } finally {
    store.close();
  }
}

/** One trace by trace id or ledger task id. */
export function readTrace(config: AppConfig, id: string): StoredTrace | undefined {
  const store = new TraceStore(config.dataDirectory);
  try {
    return store.get(id);
  } finally {
    store.close();
  }
}

/** Adds a point event to a trace already saved (the memory write runs after the reply). Never throws. */
export function noteTraceLater(config: AppConfig, traceId: string | undefined, kind: string, payload: Readonly<Record<string, unknown>>): void {
  if (traceId === undefined) return;
  try {
    const store = new TraceStore(config.dataDirectory);
    try {
      const saved = store.get(traceId);
      if (!saved) return;
      store.append(traceId, {
        id: randomUUID().slice(0, 8),
        kind: kind.split('.')[0] ?? 'note',
        name: kind,
        startMs: Math.max(0, Date.now() - Date.parse(saved.trace.startedAt)),
        durationMs: 0,
        status: kind.endsWith('failed') ? 'error' : 'ok',
        attrs: safeAttrs(payload),
      });
    } finally {
      store.close();
    }
  } catch {
    // A trace is a record, not a gate.
  }
}
