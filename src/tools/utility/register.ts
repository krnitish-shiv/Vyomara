/** Registers the everyday tools. */
import type { ActionToolPorts } from '../actions/index.ts';
import { ToolFailure, type ToolRegistry } from '../contracts.ts';
import { evaluateExpression, tidy } from './calc.ts';
import { dateMath } from './dates.ts';
import { optionalText, simpleTool, text } from './shared.ts';
import { systemInfo } from './system-info.ts';
import { describeTime, resolveTimeZone } from './time.ts';
import { convertUnits } from './units.ts';
import { type Ecosystem, exchange, REGISTRY_HOSTS, softwareVersion, weather } from './lookups.ts';

// ── Registration ───────────────────────────────────────────────────────────

const CURRENCY = /^[A-Za-z]{3}$/u;
const ECOSYSTEMS = new Set(['npm', 'pypi', 'github', 'homebrew']);

function parseNumber(value: unknown): number | undefined {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.replace(/,/gu, '').trim()) : Number.NaN;
  return Number.isFinite(number) ? number : undefined;
}

export function registerUtilityTools(registry: ToolRegistry, ports?: ActionToolPorts): void {
  registry.register(simpleTool<{ timezone?: string }>({
    id: 'current_time',
    effect: 'read',
    description: 'The exact current date, time, and weekday on this Mac, and optionally in another place or time zone (a city like "London" or an IANA zone like "America/New_York"). Use for any question about the time, today\'s date or day, or the time somewhere else. Never guess the time.',
    parameters: {
      type: 'object',
      properties: { timezone: { type: 'string', description: 'Optional city, country, or IANA time zone to also show.', maxLength: 64 } },
      additionalProperties: false,
    },
  }, input => (optionalText(input.timezone, 64) ? undefined : 'timezone must be a short place or zone name.'), async input => {
    const now = new Date();
    const result: Record<string, unknown> = { here: describeTime(now) };
    if (input.timezone) {
      const zone = resolveTimeZone(input.timezone);
      if (!zone) throw new ToolFailure(`Unknown place or time zone "${input.timezone}". Use an IANA zone like "Asia/Tokyo" or "Europe/Paris".`, 'not-found');
      result.there = { place: input.timezone, ...describeTime(now, zone) };
    }
    return result;
  }));

  registry.register(simpleTool<{ expression: string }>({
    id: 'calculate',
    effect: 'read',
    description: 'Exact arithmetic. Use it for every calculation instead of working it out yourself: + - * / ^, mod, parentheses, percent ("18% of 2499", "2499 * 1.18"), factorial (5!), sqrt, cbrt, abs, round, floor, ceil, log (base 10), ln, log2, exp, sin/cos/tan (degrees), min, max, pow, pi, e.',
    parameters: {
      type: 'object',
      properties: { expression: { type: 'string', description: 'The expression, e.g. "(1200 + 350) * 12" or "15% of 84000".', maxLength: 300 } },
      required: ['expression'],
      additionalProperties: false,
    },
  }, input => (text(input.expression, 300) ? undefined : 'expression must be a short arithmetic expression.'), async input => {
    const result = tidy(evaluateExpression(input.expression));
    return { expression: input.expression, result, formatted: new Intl.NumberFormat('en-IN', { maximumFractionDigits: 10 }).format(result) };
  }));

  registry.register(simpleTool<{ value: string; from: string; to: string }>({
    id: 'convert_units',
    effect: 'read',
    description: 'Convert a measurement between units: length (km, mi, m, ft, in, cm…), mass (kg, g, lb, oz, quintal…), volume (L, mL, gal, cup…), area (sq ft, m2, acre, hectare…), speed (km/h, mph, m/s, knots), data (MB, GB, GiB…), time (min, h, days, weeks, years), and temperature (C, F, K). Not for currencies.',
    parameters: {
      type: 'object',
      properties: {
        value: { type: 'string', description: 'The number to convert, e.g. "5.5".', maxLength: 40 },
        from: { type: 'string', description: 'Unit to convert from, e.g. "km".', maxLength: 30 },
        to: { type: 'string', description: 'Unit to convert to, e.g. "mi".', maxLength: 30 },
      },
      required: ['value', 'from', 'to'],
      additionalProperties: false,
    },
  }, input => (parseNumber(input.value) === undefined ? 'value must be a number.' : !text(input.from, 30) || !text(input.to, 30) ? 'from and to must be unit names.' : undefined), async input => {
    const value = parseNumber(input.value) as number;
    const result = convertUnits(value, input.from, input.to);
    return { input: `${value} ${result.from}`, result: `${result.value} ${result.to}`, value: result.value };
  }));

  registry.register(simpleTool<{ date?: string; other_date?: string; add?: string }>({
    id: 'date_math',
    effect: 'read',
    description: 'Date arithmetic on the calendar. Count the days between two dates (pass other_date: "how many days until 2027-01-01", age, deadlines), or add/subtract a period (pass add: "+45 days", "-2 weeks", "3 months"). date defaults to today. Dates are YYYY-MM-DD.',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Start date YYYY-MM-DD (default: today).', maxLength: 10 },
        other_date: { type: 'string', description: 'Second date YYYY-MM-DD, to count the days between.', maxLength: 10 },
        add: { type: 'string', description: 'Period to add, e.g. "+45 days", "-2 weeks", "3 months", "1 year".', maxLength: 20 },
      },
      additionalProperties: false,
    },
  }, input => {
    if (!optionalText(input.date, 10) || !optionalText(input.other_date, 10) || !optionalText(input.add, 20)) return 'Dates must be YYYY-MM-DD and add like "+45 days".';
    if ((input.other_date === undefined) === (input.add === undefined)) return 'Pass either other_date or add.';
    return undefined;
  }, async input => dateMath(input)));

  registry.register(simpleTool<Record<string, never>>({
    id: 'system_info',
    effect: 'read',
    description: 'This Mac\'s status: macOS version, model, chip, memory, free disk space, battery level and charging state, and uptime. Use for "battery kitna hai", "disk space", "which macOS".',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  }, () => undefined, systemInfo));

  const usage = ports?.usage;
  if (usage) {
    registry.register(simpleTool<{ days?: string }>({
      id: 'screen_time',
      effect: 'read',
      description: 'How long the user actively used each app on this Mac, recorded locally by the Vyomara app while it runs. Use for "aaj kitna time VS Code pe laga", "screen time", "which apps did I use this week". days: how many days back to include (default 1 = today, max 30).',
      parameters: {
        type: 'object',
        properties: { days: { type: 'string', description: 'Days to include: 1 = today only (default), 7 = this week.', maxLength: 2 } },
        additionalProperties: false,
      },
    }, input => {
      if (input.days === undefined) return undefined;
      const days = parseNumber(input.days);
      return days !== undefined && Number.isInteger(days) && days >= 1 && days <= 30 ? undefined : 'days must be a whole number from 1 to 30.';
    }, async input => {
      const days = input.days === undefined ? 1 : (parseNumber(input.days) as number);
      const from = new Date();
      from.setDate(from.getDate() - (days - 1));
      const rows = usage.usageSince(from.toLocaleDateString('en-CA'));
      const byApp = new Map<string, number>();
      for (const row of rows) byApp.set(row.app, (byApp.get(row.app) ?? 0) + row.seconds);
      const apps = [...byApp.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([app, seconds]) => ({ app, minutes: Math.round(seconds / 60) }));
      const totalMinutes = apps.reduce((sum, entry) => sum + entry.minutes, 0);
      return {
        from: from.toLocaleDateString('en-CA'),
        days,
        total: `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`,
        apps: apps.slice(0, 20),
        note: rows.length === 0
          ? 'No usage recorded yet. Time is only recorded while the Vyomara app is running.'
          : 'Active time at the screen; recorded only while the Vyomara app runs, and kept only on this Mac.',
      };
    }));
  }

  const approval = ports?.approval;
  const fetchRaw = ports?.web?.fetchRaw?.bind(ports.web);
  if (!approval || !fetchRaw) return;
  const memory = ports.approvalMemory;
  const approve = async (target: string, host: string, signal: AbortSignal): Promise<boolean> => {
    if (memory?.hasHost(host)) return true;
    const decision = await approval.request({ kind: 'web', operation: 'fetch', target, host }, signal);
    if (decision === 'always') memory?.allowHost(host);
    return decision !== false;
  };

  registry.register(simpleTool<{ place: string; days?: number }>({
    id: 'weather',
    effect: 'network',
    description: 'Current weather and a daily forecast (up to 7 days) for a place, from Open-Meteo (after approval): conditions, temperature, feels-like, humidity, rain chance, wind, sunrise and sunset. Use for "mausam kaisa hai", "will it rain tomorrow in Pune".',
    parameters: {
      type: 'object',
      properties: {
        place: { type: 'string', description: 'City or town, in English, e.g. "Patna".', maxLength: 80 },
        days: { type: 'integer', description: 'Forecast days, 1-7 (default 3).', minimum: 1, maximum: 7 },
      },
      required: ['place'],
      additionalProperties: false,
    },
  }, input => {
    if (!text(input.place, 80)) return 'place must be a city name.';
    // "current", "here", "my location": not a place. Ask instead of looking up a town called "Current".
    if (/^(?:current|current location|here|my location|my city|local|nearby|home|yahan|idhar)$/iu.test(String(input.place).trim())) {
      return 'place must be a real city name. Use the owner\'s city from what you remember; if you do not know it, ask the owner once and remember it.';
    }
    if (input.days !== undefined && (!Number.isInteger(input.days) || (input.days as number) < 1 || (input.days as number) > 7)) return 'days must be 1-7.';
    return undefined;
  }, async (input, signal) => {
    if (!await approve(input.place, 'open-meteo.com', signal)) return { status: 'rejected', place: input.place };
    return weather(fetchRaw, input.place.trim(), input.days ?? 3, signal);
  }));

  registry.register(simpleTool<{ amount: string; from: string; to: string }>({
    id: 'currency_convert',
    effect: 'network',
    description: 'Convert money between currencies at today\'s reference rate (European Central Bank, after approval). Use ISO codes; major currencies are covered (INR, USD, EUR, GBP, JPY, AUD, CAD, SGD, CNY, CHF…), but not AED or crypto. Use for "100 dollar kitne rupaye", exchange rates.',
    parameters: {
      type: 'object',
      properties: {
        amount: { type: 'string', description: 'Amount, e.g. "100".', maxLength: 30 },
        from: { type: 'string', description: 'Three-letter currency code, e.g. "USD".', maxLength: 3 },
        to: { type: 'string', description: 'Three-letter currency code, e.g. "INR".', maxLength: 3 },
      },
      required: ['amount', 'from', 'to'],
      additionalProperties: false,
    },
  }, input => {
    if (parseNumber(input.amount) === undefined) return 'amount must be a number.';
    if (typeof input.from !== 'string' || typeof input.to !== 'string' || !CURRENCY.test(input.from) || !CURRENCY.test(input.to)) return 'from and to must be three-letter currency codes like USD and INR.';
    return undefined;
  }, async (input, signal) => {
    const from = input.from.toUpperCase();
    const to = input.to.toUpperCase();
    if (!await approve(`${from} → ${to}`, 'frankfurter.dev', signal)) return { status: 'rejected' };
    if (from === to) return { status: 'fetched', result: `${parseNumber(input.amount)} ${to}` };
    return exchange(fetchRaw, parseNumber(input.amount) as number, from, to, signal);
  }));

  registry.register(simpleTool<{ name: string; ecosystem?: string }>({
    id: 'software_version',
    effect: 'network',
    description: 'The latest released version of a library, framework, or tool, straight from its official registry (after approval): npm (JavaScript: react, react-native, next, typescript…), pypi (Python: django, numpy…), homebrew (Mac tools: node, git, python…), or github (owner/repo releases). Use for any "latest version of X" question instead of web_search or memory.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Package name ("react-native", "django"), or owner/repo for github.', maxLength: 120 },
        ecosystem: { type: 'string', description: '"npm" (default), "pypi", "homebrew", or "github".', maxLength: 10 },
      },
      required: ['name'],
      additionalProperties: false,
    },
  }, input => {
    if (!text(input.name, 120)) return 'name must be a package name.';
    if (input.ecosystem !== undefined && (typeof input.ecosystem !== 'string' || !ECOSYSTEMS.has(input.ecosystem.toLowerCase()))) return 'ecosystem must be npm, pypi, homebrew, or github.';
    return undefined;
  }, async (input, signal) => {
    const ecosystem = (input.ecosystem?.toLowerCase() ?? 'npm') as Ecosystem;
    if (!await approve(`${input.name} (${ecosystem})`, REGISTRY_HOSTS[ecosystem], signal)) return { status: 'rejected' };
    return softwareVersion(fetchRaw, input.name.trim(), ecosystem, signal);
  }));
}
