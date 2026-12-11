/**
 * IPC for the trace viewer (spec §13): list recent request traces and read
 * one span tree. Only the main window may ask. Traces hold ids, counts and
 * timings only (see empire/tracing/redact.ts), never prompts or memory text.
 */
import { ipcMain } from 'electron';
import { readTrace, recentTraces } from '../../app/application.ts';
import type { DesktopTrace, DesktopTraceSummary } from '../../desktop/contracts.ts';
import type { TraceRecord } from '../../empire/tracing/index.ts';
import { requireConfig, type MainContext } from '../context.ts';
import { publicErrorMessage } from '../errors.ts';

const MAX_LISTED = 50;
const TRACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function summary(trace: TraceRecord): DesktopTraceSummary {
  return {
    id: trace.id,
    ...(trace.taskId ? { taskId: trace.taskId } : {}),
    twin: trace.twin,
    startedAt: trace.startedAt,
    durationMs: trace.durationMs,
    outcome: trace.outcome,
    route: trace.route,
    preview: trace.preview,
    spanCount: trace.spanCount,
  };
}

export function registerTraceIpc(context: MainContext): void {
  const config = () => requireConfig(context);
  const fromMainWindow = (sender: Electron.WebContents): void => {
    if (sender !== context.mainWindow()?.webContents) throw new Error('Trace request is invalid.');
  };

  ipcMain.handle('vyomara:traces-list', (event): readonly DesktopTraceSummary[] => {
    fromMainWindow(event.sender);
    try {
      return recentTraces(config(), MAX_LISTED).map(summary);
    } catch (error) {
      throw new Error(publicErrorMessage(error));
    }
  });

  ipcMain.handle('vyomara:trace-get', (event, id: unknown): DesktopTrace | undefined => {
    fromMainWindow(event.sender);
    if (typeof id !== 'string' || !TRACE_ID.test(id)) throw new Error('Trace request is invalid.');
    try {
      const stored = readTrace(config(), id);
      if (!stored) return undefined;
      return {
        summary: summary(stored.trace),
        spans: stored.spans.map(span => ({ ...span, attrs: { ...span.attrs } })),
        dropped: stored.trace.dropped,
      };
    } catch (error) {
      throw new Error(publicErrorMessage(error));
    }
  });
}
