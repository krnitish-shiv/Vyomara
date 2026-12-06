/**
 * Calendar and Reminders through the Mac's own apps (JavaScript for
 * Automation via osascript). The request goes in as one JSON argument and is
 * parsed inside the script: nothing the model wrote is ever spliced into
 * script text. macOS asks the owner once for Automation access to Calendar
 * and Reminders.
 */
import { execFile } from 'node:child_process';
import type { CalendarEvent, PlannerAction, PlannerPort, PlannerResult, Reminder } from '../../core/planner.ts';

/** Runs osascript with a JavaScript program and arguments; resolves with stdout. */
export type RunJxa = (script: string, args: readonly string[], signal: AbortSignal) => Promise<string>;

export const runJxa: RunJxa = (script, args, signal) => new Promise((resolve, reject) => {
  const child = execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, ...args], { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
    if (error) reject(new Error(String(stderr || error.message)));
    else resolve(stdout);
  });
  signal.addEventListener('abort', () => child.kill('SIGTERM'), { once: true });
});

/** Shared helpers inside every script: local time text <-> Date. */
const PRELUDE = `
function pad(n) { return (n < 10 ? '0' : '') + n; }
function local(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
function parse(text) { var p = text.split(/[-T:]/).map(Number); return new Date(p[0], p[1] - 1, p[2], p[3] || 0, p[4] || 0); }
`;

const EVENTS = `${PRELUDE}
function run(argv) {
  var req = JSON.parse(argv[0]);
  var from = parse(req.from + 'T00:00');
  var to = new Date(from.getTime() + req.days * 86400000);
  var app = Application('Calendar');
  var out = [];
  app.calendars().forEach(function (cal) {
    var name = cal.name();
    cal.events.whose({ _and: [{ startDate: { _lessThan: to } }, { endDate: { _greaterThan: from } }] })().forEach(function (e) {
      var item = { title: e.summary(), start: local(e.startDate()), end: local(e.endDate()), calendar: name, allDay: e.alldayEvent() };
      var where = e.location();
      if (where) item.location = where;
      out.push(item);
    });
  });
  out.sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
  return JSON.stringify(out);
}`;

const ADD_EVENT = `${PRELUDE}
function run(argv) {
  var req = JSON.parse(argv[0]);
  var app = Application('Calendar');
  var cals = app.calendars().filter(function (c) { return !req.calendar || c.name() === req.calendar; });
  var writable = cals.filter(function (c) { try { return c.writable(); } catch (e) { return true; } });
  if (writable.length === 0) throw new Error(req.calendar ? 'No writable calendar named ' + req.calendar : 'No writable calendar');
  var props = { summary: req.title, startDate: parse(req.start), endDate: parse(req.end) };
  if (req.location) props.location = req.location;
  if (req.notes) props.description = req.notes;
  var cal = writable[0];
  cal.events.push(app.Event(props));
  return JSON.stringify({ calendar: cal.name() });
}`;

const REMINDERS = `${PRELUDE}
function run(argv) {
  var req = JSON.parse(argv[0]);
  var app = Application('Reminders');
  var out = [];
  app.lists().forEach(function (list) {
    var name = list.name();
    if (req.list && name !== req.list) return;
    var items = req.includeDone ? list.reminders() : list.reminders.whose({ completed: false })();
    items.forEach(function (r) {
      var item = { title: r.name(), list: name, done: r.completed() };
      var due = r.dueDate();
      if (due) item.due = local(due);
      out.push(item);
    });
  });
  return JSON.stringify(out);
}`;

const ADD_REMINDER = `${PRELUDE}
function run(argv) {
  var req = JSON.parse(argv[0]);
  var app = Application('Reminders');
  var list = req.list ? app.lists.byName(req.list) : app.defaultList();
  var props = { name: req.title };
  if (req.due) props.dueDate = parse(req.due);
  if (req.notes) props.body = req.notes;
  list.reminders.push(app.Reminder(props));
  return JSON.stringify({ list: list.name() });
}`;

function parseJson<T>(text: string): T {
  try {
    return JSON.parse(text.trim()) as T;
  } catch {
    throw new Error('Calendar or Reminders gave an answer Vyomara could not read.');
  }
}

export class MacPlanner implements PlannerPort {
  readonly #run: RunJxa;

  constructor(run: RunJxa = runJxa) {
    this.#run = run;
  }

  async perform(action: PlannerAction, signal: AbortSignal): Promise<PlannerResult> {
    const request = JSON.stringify(action);
    switch (action.kind) {
      case 'events': {
        const events = parseJson<CalendarEvent[]>(await this.#run(EVENTS, [request], signal));
        return { detail: events.length === 0 ? 'No events in that time.' : `${events.length} event${events.length === 1 ? '' : 's'}.`, events };
      }
      case 'add_event': {
        const { calendar } = parseJson<{ calendar: string }>(await this.#run(ADD_EVENT, [request], signal));
        return { detail: `Added “${action.title}” to ${calendar}, ${action.start.replace('T', ' ')} to ${action.end.replace('T', ' ')}.` };
      }
      case 'reminders': {
        const reminders = parseJson<Reminder[]>(await this.#run(REMINDERS, [request], signal));
        return { detail: reminders.length === 0 ? 'No open reminders.' : `${reminders.length} reminder${reminders.length === 1 ? '' : 's'}.`, reminders };
      }
      case 'add_reminder': {
        const { list } = parseJson<{ list: string }>(await this.#run(ADD_REMINDER, [request], signal));
        return { detail: `Added the reminder “${action.title}” to ${list}${action.due ? `, due ${action.due.replace('T', ' ')}` : ''}.` };
      }
    }
  }
}
