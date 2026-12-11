/**
 * The owner's calendar and reminders as plain data (spec §6.2, desk 4 Samay):
 * the port the planner tool uses and the Mac connector implements. Layer 0, so
 * both sides can import it.
 */
export interface CalendarEvent {
  readonly title: string;
  /** Local time, "2026-12-07T15:00". */
  readonly start: string;
  readonly end: string;
  readonly calendar: string;
  readonly allDay: boolean;
  readonly location?: string;
}

export interface Reminder {
  readonly title: string;
  readonly list: string;
  readonly due?: string;
  readonly done: boolean;
}

export type PlannerAction =
  | { readonly kind: 'events'; readonly from: string; readonly days: number }
  | { readonly kind: 'add_event'; readonly title: string; readonly start: string; readonly end: string; readonly calendar?: string; readonly location?: string; readonly notes?: string }
  | { readonly kind: 'reminders'; readonly list?: string; readonly includeDone: boolean }
  | { readonly kind: 'add_reminder'; readonly title: string; readonly due?: string; readonly list?: string; readonly notes?: string };

export interface PlannerResult {
  readonly detail: string;
  readonly events?: readonly CalendarEvent[];
  readonly reminders?: readonly Reminder[];
}

export interface PlannerPort {
  perform(action: PlannerAction, signal: AbortSignal): Promise<PlannerResult>;
}
