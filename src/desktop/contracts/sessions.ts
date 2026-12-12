/** IPC contract: Conversations, unfinished tasks and request traces. */

/** A task from an earlier run that never finished (crash, quit, model gone): offered for "continue". */
export interface DesktopUnfinishedTask {
  readonly id: string;
  readonly request: string;
  readonly twin: string;
  readonly createdAt: string;
  readonly sessionId?: string;
  /** The continue request built in main (spec §7.4): the task and the steps that already ran, not to redo. */
  readonly continueText?: string;
}

/** One request's trace in the list (spec §13): ids, timings and a safe preview, never the prompt. */
export interface DesktopTraceSummary {
  readonly id: string;
  readonly taskId?: string;
  readonly twin: string;
  readonly startedAt: string;
  readonly durationMs: number;
  /** completed | failed:<code> | canceled */
  readonly outcome: string;
  /** talker | worker */
  readonly route: string;
  readonly preview: string;
  readonly spanCount: number;
}

/** One span of a trace: door, route, model, tool, desk, privacy, memory… */
export interface DesktopTraceSpan {
  readonly id: string;
  readonly parentId?: string;
  readonly kind: string;
  readonly name: string;
  /** Milliseconds after the request started. */
  readonly startMs: number;
  readonly durationMs: number;
  readonly status: 'ok' | 'error' | 'canceled';
  readonly attrs: Readonly<Record<string, string | number | boolean>>;
}

export interface DesktopTrace {
  readonly summary: DesktopTraceSummary;
  readonly spans: readonly DesktopTraceSpan[];
  /** Spans not kept because of the per-trace cap. */
  readonly dropped: number;
}

export interface DesktopSessionSummary {
  readonly id: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly messageCount: number;
  /** The first thing the user asked, shortened. */
  readonly title?: string;
  /** The last final reply, shortened. */
  readonly preview?: string;
  /** The project folder the conversation worked in, if any. */
  readonly project?: string;
  /** Pinned conversations come first. */
  readonly pinned: boolean;
}

export interface DesktopConversationMessage {
  readonly role: 'user' | 'assistant';
  readonly content: string;
}

export interface DesktopSessionHistory {
  readonly sessionId: string;
  readonly messages: readonly DesktopConversationMessage[];
}

export type DesktopSessionExportResult =
  | { readonly status: 'cancelled' }
  | { readonly status: 'exported' };
