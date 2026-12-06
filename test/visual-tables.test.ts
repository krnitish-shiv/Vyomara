/** Visual hub (code-organisation §5.3): Markdown tables parse, and a numeric column gets bars. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { barColumn, isTableStart, numberIn, readTable } from '../src/renderer/src/features/visual/tables.ts';

const REPLY = 'Is mahine ka budget:\n\n| Category | Amount | Note |\n|---|---:|---|\n| Rent | ₹20,000 | fixed |\n| Khana | ₹8,500 | |\n| Bachat | 12.5k | SIP |\n\nBas itna.';

test('a Markdown table is found and read, row cells aligned to the header', () => {
  const lines = REPLY.split('\n');
  const start = lines.findIndex((_, index) => isTableStart(lines, index));
  assert.equal(start, 2);
  const { table, next } = readTable(lines, start);
  assert.deepEqual(table.header, ['Category', 'Amount', 'Note']);
  assert.deepEqual(table.rows[1], ['Khana', '₹8,500', '']);
  assert.equal(lines[next], '', 'reading stops at the blank line after the table');
});

test('numbers in Indian formats, and which column gets bars', () => {
  assert.equal(numberIn('₹20,000'), 20_000);
  assert.equal(numberIn('12.5k'), 12_500);
  assert.equal(numberIn('1.2 L'), 120_000);
  assert.equal(numberIn('40%'), 40);
  assert.equal(numberIn('fixed'), undefined);
  const lines = REPLY.split('\n');
  const start = lines.findIndex((_, index) => isTableStart(lines, index));
  assert.equal(barColumn(readTable(lines, start).table), 1);
  assert.equal(barColumn({ header: ['A', 'B'], rows: [['x', 'yes'], ['y', 'no']] }), undefined, 'no numeric column, no bars');
  assert.equal(isTableStart(['a | b', 'not a rule'], 0), false);
});
