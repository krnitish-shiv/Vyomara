/**
 * The trace viewer (spec §13) inside the activity drawer: recent requests and,
 * for the chosen one, its span tree (door, route, model calls with first-token
 * time, tools, desks, leak checks, memory) with timings. Traces hold no prompt
 * or memory text, only ids, counts and timings.
 */
import { useCallback, useEffect, useState } from 'react';
import type { DesktopTrace, DesktopTraceSummary } from '../../../../desktop/contracts.ts';
import { buildSpanTree, flattenSpanTree, formatDuration } from '../../../../core/trace-tree.ts';
import { outcomeLabel, spanDetail, spanTooltip, statusIcon, traceHeadline } from './trace-view.ts';
import './trace.css';

const SHOWN = 8;

export function TraceViewer(props: {
  /** A request is running; the list refreshes when it ends. */
  readonly running: boolean;
}) {
  const [traces, setTraces] = useState<readonly DesktopTraceSummary[]>([]);
  const [selected, setSelected] = useState<DesktopTrace | undefined>();
  const [error, setError] = useState('');

  const refresh = useCallback(() => {
    void window.vyomara.listTraces().then(found => {
      setTraces(found);
      setError('');
    }).catch(() => setError('Traces could not be read.'));
  }, []);

  useEffect(() => {
    if (!props.running) refresh();
  }, [props.running, refresh]);

  function open(id: string): void {
    if (selected?.summary.id === id) {
      setSelected(undefined);
      return;
    }
    void window.vyomara.getTrace(id).then(found => {
      setSelected(found);
      if (!found) refresh();
    }).catch(() => setError('That trace could not be read.'));
  }

  const rows = selected ? flattenSpanTree(buildSpanTree(selected.spans)) : [];
  return (
    <section className="trace-card" aria-label="Traces">
      <div className="trace-heading">
        <h3>Traces</h3>
        <button type="button" className="trace-refresh" onClick={refresh}>Refresh</button>
      </div>
      {error && <p className="trace-error" role="status">{error}</p>}
      {traces.length === 0 ? (
        <p className="trace-empty">Each request’s steps and timings appear here.</p>
      ) : (
        <ol className="trace-list">
          {traces.slice(0, SHOWN).map(trace => (
            <li key={trace.id}>
              <button
                type="button"
                className={`trace-row${selected?.summary.id === trace.id ? ' trace-row-open' : ''}`}
                aria-expanded={selected?.summary.id === trace.id}
                onClick={() => open(trace.id)}
              >
                <span className="trace-row-head">{traceHeadline(trace)}</span>
                <span className={`trace-outcome trace-outcome-${trace.outcome.split(':')[0]}`}>{outcomeLabel(trace.outcome)}</span>
                <small>{trace.preview}</small>
              </button>
              {selected?.summary.id === trace.id && (
                <ol className="trace-spans" aria-label="Spans">
                  {rows.map(({ span, depth }) => (
                    <li
                      key={span.id}
                      className={`trace-span trace-span-${span.status}`}
                      style={{ paddingLeft: `${depth * 10}px` }}
                      title={spanTooltip(span)}
                    >
                      <span className="trace-span-icon" aria-hidden="true">{statusIcon(span.status)}</span>
                      <span className="trace-span-kind">{span.kind}</span>
                      <span className="trace-span-name">
                        {span.name}
                        {spanDetail(span) && <small>{spanDetail(span)}</small>}
                      </span>
                      <span className="trace-span-time">
                        +{formatDuration(span.startMs)}{span.durationMs > 0 ? ` · ${formatDuration(span.durationMs)}` : ''}
                      </span>
                    </li>
                  ))}
                  {selected.dropped > 0 && <li className="trace-span">{selected.dropped} more steps not kept</li>}
                </ol>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
