/**
 * The visual hub's first piece (code-organisation §5.3): Markdown tables in a
 * reply become real tables, and a table with labels and one numeric column
 * (a budget, expenses, a comparison) also gets inline bars. Pure helpers.
 */

export interface TableData {
  readonly header: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

const cells = (line: string): string[] =>
  line.trim().replace(/^\|/u, '').replace(/\|$/u, '').split('|').map(cell => cell.trim());

/** `| a | b |` followed by `|---|---|`: the start of a table at `lines[index]`. */
export function isTableStart(lines: readonly string[], index: number): boolean {
  const head = lines[index] ?? '';
  const rule = lines[index + 1] ?? '';
  return head.includes('|') && /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/u.test(rule) && cells(head).length === cells(rule).length;
}

/** Reads the table starting at `index`; returns it and the index after its last row. */
export function readTable(lines: readonly string[], index: number): { readonly table: TableData; readonly next: number } {
  const header = cells(lines[index] ?? '');
  const rows: string[][] = [];
  let next = index + 2;
  while (next < lines.length && (lines[next] ?? '').includes('|') && (lines[next] ?? '').trim() !== '') {
    const row = cells(lines[next] ?? '');
    rows.push(header.map((_, column) => row[column] ?? ''));
    next += 1;
  }
  return { table: { header, rows }, next };
}

/** "₹12,500", "12.5k", "40%", "1.2 L" → a number; undefined when the cell is not a number. */
export function numberIn(cell: string): number | undefined {
  const text = cell.replace(/[₹$€£,\s]|rs\.?|inr/giu, '').toLowerCase();
  const match = /^(-?\d+(?:\.\d+)?)(k|l|lakh|cr|crore|%)?$/u.exec(text);
  if (!match) return undefined;
  const value = Number(match[1]);
  const scale = match[2] === 'k' ? 1e3 : match[2] === 'l' || match[2] === 'lakh' ? 1e5 : match[2] === 'cr' || match[2] === 'crore' ? 1e7 : 1;
  return value * scale;
}

/**
 * The column worth drawing as bars: the first one (after the label column)
 * where every row is a non-negative number, with 2–12 rows. Undefined otherwise.
 */
export function barColumn(table: TableData): number | undefined {
  if (table.rows.length < 2 || table.rows.length > 12 || table.header.length < 2) return undefined;
  for (let column = 1; column < table.header.length; column += 1) {
    const values = table.rows.map(row => numberIn(row[column] ?? ''));
    if (values.every(value => value !== undefined && value >= 0) && values.some(value => (value ?? 0) > 0)) return column;
  }
  return undefined;
}
