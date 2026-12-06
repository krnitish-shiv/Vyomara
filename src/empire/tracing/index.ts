/** Public API of request tracing (spec §13). */
export {
  errorCode, RequestTrace,
  type SpanHandle, type SpanStatus, type TraceClock, type TraceOutcome, type TraceSink, type TraceToolActivity,
} from './tracer.ts';
export { OMITTED, REDACTED, requestPreview, safeAttrs, safeLabel, safeText } from './redact.ts';
export { prefixHash, traceMemory, traceProvider } from './wrap.ts';
export { TraceStore, type StoredTrace, type TraceAttrs, type TraceRecord, type TraceSpanRecord } from '../../storage/traces.ts';
