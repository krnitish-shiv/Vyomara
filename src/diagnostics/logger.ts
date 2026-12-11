import type { DiagnosticEvent } from '../core/contracts/diagnostics.ts';

export type { DiagnosticEvent } from '../core/contracts/diagnostics.ts';

export type LogWriter = (line: string) => void;

export function createLogger(write: LogWriter = line => console.error(line)) {
  const emit = (event: DiagnosticEvent): void => {
    write(JSON.stringify({
      timestamp: new Date().toISOString(),
      ...event,
    }));
  };

  return {
    emit,
    failure(_error?: unknown): void {
      emit({ event: 'request.failed', code: 'request.failed' });
    },
  };
}
