/**
 * Pure ranking for the command palette (code-organisation §5.3): every word
 * typed must appear in a command's label or keywords; label-start and
 * word-start matches rank first, then the command's group order.
 */

export type CommandGroup = 'Twins' | 'Actions' | 'Open' | 'Conversations' | 'Memories';

export interface PaletteCommand {
  readonly id: string;
  readonly group: CommandGroup;
  readonly label: string;
  /** Shown dimmed after the label (a date, a twin, a shortcut). */
  readonly hint?: string;
  /** Extra words that find it (English and Hinglish names). */
  readonly keywords?: string;
  readonly run: () => void;
}

const GROUP_ORDER: readonly CommandGroup[] = ['Twins', 'Actions', 'Open', 'Conversations', 'Memories'];

/** Most results shown at once. */
export const MAX_RESULTS = 40;

const fold = (text: string): string => text.toLocaleLowerCase().normalize('NFKD').replace(/[̀-ͯ]/gu, '');

function score(command: PaletteCommand, words: readonly string[]): number | undefined {
  const label = fold(command.label);
  const haystack = `${label} ${fold(command.keywords ?? '')} ${fold(command.hint ?? '')}`;
  let total = 0;
  for (const word of words) {
    const at = haystack.indexOf(word);
    if (at < 0) return undefined;
    if (label.startsWith(word)) total += 3;
    else if (at === 0 || /\s|[-/(]/u.test(haystack[at - 1] ?? '')) total += 2;
    else total += 1;
  }
  return total;
}

/** Commands matching `query`, best first; with no query, every command in group order. */
export function rankCommands(query: string, commands: readonly PaletteCommand[]): PaletteCommand[] {
  const words = fold(query).split(/\s+/u).filter(Boolean);
  const groupIndex = (command: PaletteCommand) => GROUP_ORDER.indexOf(command.group);
  if (words.length === 0) {
    return commands
      .map((command, index) => ({ command, index }))
      .sort((a, b) => groupIndex(a.command) - groupIndex(b.command) || a.index - b.index)
      .map(entry => entry.command)
      .slice(0, MAX_RESULTS);
  }
  return commands
    .map((command, index) => ({ command, index, score: score(command, words) }))
    .filter((entry): entry is { command: PaletteCommand; index: number; score: number } => entry.score !== undefined)
    .sort((a, b) => b.score - a.score || groupIndex(a.command) - groupIndex(b.command) || a.index - b.index)
    .map(entry => entry.command)
    .slice(0, MAX_RESULTS);
}
