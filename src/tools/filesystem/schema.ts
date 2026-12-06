/** Schema-driven argument checks and the defineTool helper. */
import type { Tool, ToolArgumentSchema } from '../contracts.ts';
import { isRecord, validPath, validUnicode } from './shared.ts';

// ---------------------------------------------------------------------------
// Schema-driven argument validation
// ---------------------------------------------------------------------------

function argumentError(
  value: unknown,
  schema: ToolArgumentSchema,
  pathKeys: readonly string[],
): string | undefined {
  if (!isRecord(value)) return 'Arguments must be a JSON object.';
  const allowed = Object.keys(schema.properties);
  const unknown = Object.keys(value).filter(key => !allowed.includes(key));
  if (unknown.length > 0) {
    return `Unknown argument(s): ${unknown.join(', ')}. Use only: ${allowed.join(', ')}.`;
  }
  for (const key of schema.required ?? []) {
    if (value[key] === undefined || value[key] === null) return `The required argument "${key}" is missing.`;
  }
  for (const [key, property] of Object.entries(schema.properties)) {
    const candidate = value[key];
    if (candidate === undefined) continue;
    if (property.type === 'string') {
      if (typeof candidate !== 'string') return `"${key}" must be a string.`;
      if (!validUnicode(candidate) || candidate.includes('\0')) return `"${key}" contains invalid characters.`;
      if (property.maxLength !== undefined && candidate.length > property.maxLength) {
        return `"${key}" is longer than ${property.maxLength} characters.`;
      }
      if (pathKeys.includes(key) && !validPath(candidate)) {
        return `"${key}" must be an absolute path (starting with /) without "..".`;
      }
    } else if (property.type === 'integer') {
      if (typeof candidate !== 'number' || !Number.isSafeInteger(candidate)) {
        return `"${key}" must be an integer number.`;
      }
      if (property.minimum !== undefined && candidate < property.minimum) {
        return `"${key}" must be at least ${property.minimum}.`;
      }
      if (property.maximum !== undefined && candidate > property.maximum) {
        return `"${key}" must be at most ${property.maximum}.`;
      }
    } else if (typeof candidate !== 'boolean') {
      return `"${key}" must be true or false.`;
    }
  }
  return undefined;
}

/** Remove `null` optional arguments and coerce integer strings, as small models often send them. */
function normalizeArguments(value: unknown, schema: ToolArgumentSchema): unknown {
  if (!isRecord(value)) return value;
  const normalized: Record<string, unknown> = {};
  for (const [key, candidate] of Object.entries(value)) {
    const property = schema.properties[key];
    if ((candidate === null || candidate === '') && !(schema.required ?? []).includes(key)) continue;
    if (property?.type === 'integer' && typeof candidate === 'string' && /^-?\d+$/.test(candidate)) {
      normalized[key] = Number(candidate);
    } else if (property?.type === 'boolean' && (candidate === 'true' || candidate === 'false')) {
      normalized[key] = candidate === 'true';
    } else {
      normalized[key] = candidate;
    }
  }
  return normalized;
}

export function defineTool<Input, Output>(
  definition: Omit<Tool<Input, Output>, 'validateInput' | 'inputError' | 'normalizeInput'> & {
    readonly pathKeys?: readonly string[];
    readonly extraCheck?: (input: Input) => string | undefined;
  },
): Tool<Input, Output> {
  const pathKeys = definition.pathKeys ?? ['path'];
  const check = (value: unknown): string | undefined =>
    argumentError(value, definition.parameters, pathKeys) ??
    definition.extraCheck?.(value as Input);
  return {
    id: definition.id,
    effect: definition.effect,
    description: definition.description,
    parameters: definition.parameters,
    normalizeInput: value => normalizeArguments(value, definition.parameters),
    validateInput: (value): value is Input => check(value) === undefined,
    inputError: value => check(value),
    validateOutput: definition.validateOutput,
    run: definition.run,
  };
}

export const PATH_PROPERTY = {
  type: 'string',
  description: 'Absolute path, e.g. /Users/name/Projects/app/src/index.ts',
  maxLength: 4096,
} as const;

export const BINARY_CONTROL_CHARACTERS = /[\u0000\u0007-\u0008\u000B\u000C\u000E-\u001F\u007F]/u;
