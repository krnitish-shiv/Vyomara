/** Command palette ranking (code-organisation §5.3). */
import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_RESULTS, rankCommands, type PaletteCommand } from '../src/renderer/src/features/palette/palette.ts';

const command = (id: string, group: PaletteCommand['group'], label: string, keywords?: string): PaletteCommand =>
  ({ id, group, label, ...(keywords ? { keywords } : {}), run: () => {} });

const COMMANDS = [
  command('memories', 'Memories', 'Owner likes chai'),
  command('yaad', 'Open', 'Yaad-khana', 'memories memory'),
  command('vyomara', 'Twins', 'Talk to Vyomara'),
  command('vyom', 'Twins', 'Talk to Vyom'),
  command('chat', 'Conversations', 'Fix the cart test'),
];

test('with no query every command shows, in group order', () => {
  assert.deepEqual(rankCommands('', COMMANDS).map(item => item.id), ['vyomara', 'vyom', 'yaad', 'chat', 'memories']);
});

test('every typed word must match; label starts and word starts rank first', () => {
  assert.deepEqual(rankCommands('memor', COMMANDS).map(item => item.id), ['yaad']);
  assert.deepEqual(rankCommands('vyom', COMMANDS).map(item => item.id), ['vyomara', 'vyom']);
  assert.deepEqual(rankCommands('cart fix', COMMANDS).map(item => item.id), ['chat']);
  assert.deepEqual(rankCommands('CHAI', COMMANDS).map(item => item.id), ['memories']);
  assert.deepEqual(rankCommands('xyz', COMMANDS), []);
});

test('results are capped', () => {
  const many = Array.from({ length: 100 }, (_, index) => command(`m${index}`, 'Memories', `memory ${index}`));
  assert.equal(rankCommands('memory', many).length, MAX_RESULTS);
});
