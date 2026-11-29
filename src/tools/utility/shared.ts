/** Helpers shared by the everyday tools: argument cleaning and the simpleTool builder. */
import type { Tool, ToolArgumentSchema } from '../contracts.ts';

type Args = Readonly<Record<string, unknown>>;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Models often send null for optional arguments and numbers as strings. */
function clean(value: unknown): unknown {
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null && item !== ''));
}

/** A tool whose arguments are checked by one function returning an error message, or undefined when valid. */
export function simpleTool<Input extends Args>(
  definition: { id: string; effect: 'read' | 'network'; description: string; parameters: ToolArgumentSchema },
  check: (input: Record<string, unknown>) => string | undefined,
  run: (input: Input, signal: AbortSignal) => Promise<Record<string, unknown>>,
): Tool<Input, Record<string, unknown>> {
  const allowed = new Set(Object.keys(definition.parameters.properties));
  const error = (value: unknown): string | undefined => {
    if (!isRecord(value)) return 'Arguments must be a JSON object.';
    const unknown = Object.keys(value).find(key => !allowed.has(key));
    if (unknown) return `Unknown argument "${unknown}". Use only: ${[...allowed].join(', ')}.`;
    for (const key of definition.parameters.required ?? []) {
      if (value[key] === undefined) return `${key} is required.`;
    }
    return check(value);
  };
  return {
    ...definition,
    normalizeInput: clean,
    validateInput: (value): value is Input => error(value) === undefined,
    inputError: error,
    validateOutput: (value): value is Record<string, unknown> => isRecord(value),
    run,
  };
}

export const text = (value: unknown, max: number): boolean => typeof value === 'string' && value.trim() !== '' && value.length <= max;
export const optionalText = (value: unknown, max: number): boolean => value === undefined || text(value, max);
