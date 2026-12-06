/**
 * planner: the owner's Mac Calendar and Reminders (spec §6.2, desk 4 Samay).
 * Reading events and reminders needs no approval (it stays on this Mac, with
 * the local model); adding an event or a reminder is shown and approved first.
 * The desktop implements the port with the Mac's own apps (connectors/mac/planner.ts).
 */
import { ToolFailure, type Tool, type ToolRegistry } from '../contracts.ts';
import type { ActionApprovalPort } from '../actions/index.ts';

export type { CalendarEvent, PlannerAction, PlannerPort, PlannerResult, Reminder } from '../../core/planner.ts';
import type { PlannerAction, PlannerPort } from '../../core/planner.ts';

/** Most items returned to the model at once. */
export const MAX_PLANNER_ITEMS = 50;
export const MAX_DAYS = 31;

const ACTIONS = ['events', 'add_event', 'reminders', 'add_reminder'];
const KEYS = ['action', 'from', 'days', 'title', 'start', 'end', 'minutes', 'due', 'calendar', 'list', 'location', 'notes', 'include_done'];
const DAY = /^\d{4}-\d{2}-\d{2}$/u;
/** Local date-time without a zone ("2026-12-07T15:00", seconds optional). */
const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/u;

interface PlannerInput {
  readonly action: string;
  readonly from?: string;
  readonly days?: number;
  readonly title?: string;
  readonly start?: string;
  readonly end?: string;
  readonly minutes?: number;
  readonly due?: string;
  readonly calendar?: string;
  readonly list?: string;
  readonly location?: string;
  readonly notes?: string;
  readonly include_done?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const validTime = (text: string): boolean => LOCAL_TIME.test(text) && !Number.isNaN(new Date(text).getTime());
const shortText = (value: unknown, max: number): boolean => value === undefined || (typeof value === 'string' && value.length <= max);

function inputError(value: unknown): string | undefined {
  if (!isRecord(value)) return 'Arguments must be a JSON object.';
  if (Object.keys(value).some(key => !KEYS.includes(key))) return `Use only ${KEYS.join(', ')}.`;
  const action = value.action;
  if (typeof action !== 'string' || !ACTIONS.includes(action)) return `action must be one of: ${ACTIONS.join(', ')}.`;
  if (value.from !== undefined && (typeof value.from !== 'string' || !DAY.test(value.from))) return 'from must be a date like "2026-12-07" (use current_time for today).';
  if (value.days !== undefined && (!Number.isInteger(value.days) || (value.days as number) < 1 || (value.days as number) > MAX_DAYS)) return `days must be 1–${MAX_DAYS}.`;
  if (action === 'add_event' || action === 'add_reminder') {
    if (typeof value.title !== 'string' || value.title.trim() === '' || value.title.length > 200) return `${action} needs title (at most 200 characters).`;
  }
  if (action === 'add_event') {
    if (typeof value.start !== 'string' || !validTime(value.start)) return 'add_event needs start as local time like "2026-12-07T15:00" (no time zone).';
    if (value.end !== undefined && (typeof value.end !== 'string' || !validTime(value.end))) return 'end must be local time like "2026-12-07T16:00".';
    if (value.minutes !== undefined && (!Number.isInteger(value.minutes) || (value.minutes as number) < 5 || (value.minutes as number) > 24 * 60)) return 'minutes must be 5–1440.';
    if (typeof value.end === 'string' && new Date(value.end).getTime() <= new Date(value.start).getTime()) return 'end must be after start.';
  }
  if (action === 'add_reminder' && value.due !== undefined && (typeof value.due !== 'string' || !validTime(value.due))) return 'due must be local time like "2026-12-07T09:00".';
  if (!shortText(value.calendar, 80) || !shortText(value.list, 80) || !shortText(value.location, 200) || !shortText(value.notes, 1_000)) return 'calendar and list are short names; location ≤ 200 and notes ≤ 1000 characters.';
  if (value.include_done !== undefined && typeof value.include_done !== 'boolean') return 'include_done must be true or false.';
  return undefined;
}

function dropNulls(value: unknown): unknown {
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null && item !== undefined));
}

/** Local "YYYY-MM-DDTHH:MM" for a Date. */
export function localTime(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function actionFor(input: PlannerInput, now: Date = new Date()): PlannerAction {
  const optional = (key: 'calendar' | 'list' | 'location' | 'notes') => {
    const value = input[key]?.trim();
    return value ? { [key]: value } : {};
  };
  switch (input.action) {
    case 'add_event': {
      const start = input.start!;
      const end = input.end ?? localTime(new Date(new Date(start).getTime() + (input.minutes ?? 60) * 60_000));
      return { kind: 'add_event', title: input.title!.trim(), start, end, ...optional('calendar'), ...optional('location'), ...optional('notes') };
    }
    case 'reminders':
      return { kind: 'reminders', includeDone: input.include_done === true, ...optional('list') };
    case 'add_reminder':
      return { kind: 'add_reminder', title: input.title!.trim(), ...(input.due ? { due: input.due } : {}), ...optional('list'), ...optional('notes') };
    default:
      return { kind: 'events', from: input.from ?? localTime(now).slice(0, 10), days: input.days ?? 1 };
  }
}

const quote = (text: string): string => JSON.stringify(text.length > 80 ? `${text.slice(0, 80)}…` : text);
const human = (time: string): string => time.replace('T', ' ');

/** What the approval card says will happen. */
export function describePlannerAction(action: PlannerAction): string {
  switch (action.kind) {
    case 'add_event':
      return `Add to Calendar${action.calendar ? ` (${action.calendar})` : ''}: ${quote(action.title)}, ${human(action.start)} to ${human(action.end)}${action.location ? ` at ${quote(action.location)}` : ''}`;
    case 'add_reminder':
      return `Add a reminder${action.list ? ` to ${action.list}` : ''}: ${quote(action.title)}${action.due ? `, due ${human(action.due)}` : ''}`;
    case 'reminders':
      return `Read reminders${action.list ? ` in ${action.list}` : ''}`;
    default:
      return `Read Calendar events from ${action.from} for ${action.days} day${action.days === 1 ? '' : 's'}`;
  }
}

export function registerPlannerTool(registry: ToolRegistry, planner: PlannerPort, approval: ActionApprovalPort): void {
  const tool: Tool<PlannerInput, Record<string, unknown>> = {
    id: 'planner',
    effect: 'launch',
    description: 'The owner\'s Mac Calendar and Reminders. events (from: "YYYY-MM-DD", default today; days 1–31) and reminders (list, include_done) read without approval; add_event (title, start "YYYY-MM-DDTHH:MM" local time, end or minutes, calendar, location, notes) and add_reminder (title, due local time, list, notes) are approved by the owner first. Get today\'s date from current_time before using dates.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', description: 'events, add_event, reminders, add_reminder.', maxLength: 12 },
        from: { type: 'string', description: 'events: first day, "YYYY-MM-DD".', maxLength: 10 },
        days: { type: 'integer', description: 'events: how many days, 1–31.', minimum: 1, maximum: MAX_DAYS },
        title: { type: 'string', description: 'add_event / add_reminder: the title.', maxLength: 200 },
        start: { type: 'string', description: 'add_event: local start, "YYYY-MM-DDTHH:MM".', maxLength: 19 },
        end: { type: 'string', description: 'add_event: local end (or use minutes).', maxLength: 19 },
        minutes: { type: 'integer', description: 'add_event: length when no end (default 60).', minimum: 5, maximum: 1440 },
        due: { type: 'string', description: 'add_reminder: local due time, "YYYY-MM-DDTHH:MM".', maxLength: 19 },
        calendar: { type: 'string', description: 'add_event: calendar name (default calendar if omitted).', maxLength: 80 },
        list: { type: 'string', description: 'reminders / add_reminder: list name.', maxLength: 80 },
        location: { type: 'string', description: 'add_event: where.', maxLength: 200 },
        notes: { type: 'string', description: 'add_event / add_reminder: notes.', maxLength: 1_000 },
        include_done: { type: 'boolean', description: 'reminders: include completed ones.' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    normalizeInput: dropNulls,
    validateInput: (value): value is PlannerInput => inputError(value) === undefined,
    inputError,
    validateOutput: (value): value is Record<string, unknown> => isRecord(value) && typeof value.status === 'string',
    async run(input, signal) {
      const action = actionFor(input);
      const detail = describePlannerAction(action);
      if (action.kind === 'add_event' || action.kind === 'add_reminder') {
        const approved = await approval.request({ kind: 'system', action: action.kind, detail }, signal);
        if (!approved) return { status: 'rejected', action: action.kind, detail };
      }
      try {
        const result = await planner.perform(action, signal);
        return {
          status: 'done',
          action: action.kind,
          detail: result.detail,
          ...(result.events ? { events: result.events.slice(0, MAX_PLANNER_ITEMS), ...(result.events.length > MAX_PLANNER_ITEMS ? { more: result.events.length - MAX_PLANNER_ITEMS } : {}) } : {}),
          ...(result.reminders ? { reminders: result.reminders.slice(0, MAX_PLANNER_ITEMS), ...(result.reminders.length > MAX_PLANNER_ITEMS ? { more: result.reminders.length - MAX_PLANNER_ITEMS } : {}) } : {}),
        };
      } catch (error) {
        if (error instanceof ToolFailure) throw error;
        throw new ToolFailure(`Calendar or Reminders could not do that (${action.kind}). If macOS asked for permission, allow Vyomara under Privacy & Security › Automation (or Calendars / Reminders) and try again.`, 'tool-failed');
      }
    },
  };
  registry.register(tool);
}
