/**
 * Finds a JSON object in a model's reply, tolerantly: fenced blocks first
 * (last first), then bare `{…}` objects (last first). Used for the desk report
 * and the verifier's verdict. No Node.js APIs.
 */

const MAX_BARE_ATTEMPTS = 24;

/** The JSON candidates in a reply, best first. Bounded: at most 24 bare objects are tried. */
export function jsonCandidates(text: string): string[] {
  const fenced = [...text.matchAll(/```(?:json)?\s*\n?([\s\S]*?)```/giu)].map(match => match[1] ?? '').reverse();
  const bare: string[] = [];
  let attempts = 0;
  for (let end = text.lastIndexOf('}'); end > 0 && attempts < MAX_BARE_ATTEMPTS; end = text.lastIndexOf('}', end - 1)) {
    attempts += 1;
    const start = matchingOpen(text, end);
    if (start !== undefined) {
      bare.push(text.slice(start, end + 1));
      end = start; // skip the inner braces of this object
    }
  }
  return [...fenced, ...bare];
}

/** The first candidate that parses to a plain object `accept` takes, with its raw text. */
export function findJsonObject(
  text: string,
  accept: (value: Readonly<Record<string, unknown>>) => boolean,
): { readonly value: Record<string, unknown>; readonly raw: string } | undefined {
  for (const candidate of jsonCandidates(text)) {
    try {
      const value: unknown = JSON.parse(candidate.trim());
      if (typeof value === 'object' && value !== null && !Array.isArray(value) && accept(value as Record<string, unknown>)) {
        return { value: value as Record<string, unknown>, raw: candidate };
      }
    } catch { /* not JSON; try the next candidate */ }
  }
  return undefined;
}

/** The `{` that opens the object closing at `end`, honouring JSON strings; undefined when unbalanced. */
function matchingOpen(text: string, end: number): number | undefined {
  let depth = 0;
  let inString = false;
  for (let index = end; index >= 0; index -= 1) {
    const char = text[index];
    if (char === '"' && !escaped(text, index)) inString = !inString;
    if (inString) continue;
    if (char === '}') depth += 1;
    if (char === '{') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return undefined;
}

function escaped(text: string, index: number): boolean {
  let slashes = 0;
  for (let at = index - 1; at >= 0 && text[at] === '\\'; at -= 1) slashes += 1;
  return slashes % 2 === 1;
}
