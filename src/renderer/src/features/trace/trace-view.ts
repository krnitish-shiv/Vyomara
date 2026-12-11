/** Pure helpers for the trace viewer: one line per request, one detail line per span. */
import type { DesktopTraceSpan, DesktopTraceSummary } from '../../../../desktop/contracts.ts';
import { formatDuration } from '../../../../core/trace-tree.ts';

const TWIN_NAMES: Readonly<Record<string, string>> = { vyom: 'Vyom', vyomara: 'Vyomara' };

/** "10:42 · Vyom · worker · 3.2 s". */
export function traceHeadline(trace: DesktopTraceSummary): string {
  const at = new Date(trace.startedAt);
  const time = Number.isNaN(at.getTime())
    ? ''
    : `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  return [time, TWIN_NAMES[trace.twin] ?? trace.twin, trace.route, formatDuration(trace.durationMs)].filter(Boolean).join(' · ');
}

/** ok · failed (code) · stopped · paused (reason; resumable). */
export function outcomeLabel(outcome: string): string {
  if (outcome === 'completed') return 'ok';
  if (outcome === 'canceled') return 'stopped';
  if (outcome.startsWith('paused:')) return `paused (${outcome.slice(7)})`;
  return outcome.startsWith('failed:') ? `failed (${outcome.slice(7)})` : outcome;
}

export function statusIcon(status: DesktopTraceSpan['status']): string {
  return status === 'ok' ? '✓' : status === 'canceled' ? '■' : '!';
}

/** The attributes worth reading at a glance, in a fixed order; the rest stay in the tooltip. */
const SHOWN: readonly (readonly [string, (value: string | number | boolean) => string])[] = [
  ['path', value => `→ ${value}`],
  ['twin', value => TWIN_NAMES[String(value)] ?? String(value)],
  ['desk', value => String(value)],
  ['model', value => String(value)],
  ['firstTokenMs', value => `first token ${formatDuration(Number(value))}`],
  ['promptTokens', value => `${value} in`],
  ['prefillMs', value => `prefill ${formatDuration(Number(value))}`],
  ['outputTokens', value => `${value} out`],
  ['tool', value => String(value)],
  ['items', value => `${value} items`],
  ['forbidden', value => `${value} kept back`],
  ['leaked', value => (value === true ? 'leak caught' : 'clean')],
  ['code', value => String(value)],
  ['outcome', value => String(value)],
];

/** "qwen3:14b · first token 840 ms" for one span. */
export function spanDetail(span: DesktopTraceSpan): string {
  const parts: string[] = [];
  for (const [key, show] of SHOWN) {
    const value = span.attrs[key];
    if (value === undefined || (key === 'tool' && span.kind === 'tool' && span.name.includes(String(value)))) continue;
    parts.push(show(value));
  }
  return parts.join(' · ');
}

/** Every attribute, for the row's tooltip. */
export function spanTooltip(span: DesktopTraceSpan): string {
  return Object.entries(span.attrs).map(([key, value]) => `${key}: ${String(value)}`).join('\n');
}
