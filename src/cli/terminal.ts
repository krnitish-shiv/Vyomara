/** Terminal input shared by the whole process, and output colours. */
import { createInterface } from 'node:readline';

/**
 * One shared line reader for the whole process, so answers piped on stdin
 * (or typed at a TTY) are never lost between prompts.
 */
class TerminalInput {
  #lines: string[] = [];
  #waiters: ((line: string | undefined) => void)[] = [];
  #closed = false;
  #reader: ReturnType<typeof createInterface> | undefined;

  #ensure(): void {
    if (this.#reader) return;
    this.#reader = createInterface({ input: process.stdin, terminal: false });
    this.#reader.on('line', line => {
      const waiter = this.#waiters.shift();
      if (waiter) waiter(line);
      else this.#lines.push(line);
    });
    this.#reader.on('close', () => {
      this.#closed = true;
      for (const waiter of this.#waiters.splice(0)) waiter(undefined);
    });
  }

  async ask(question: string): Promise<string | undefined> {
    this.#ensure();
    process.stderr.write(question);
    // Piped answers are not echoed by a terminal; show them so the transcript reads correctly.
    const echo = (line: string | undefined): string | undefined => {
      if (!process.stdin.isTTY) process.stderr.write(`${line ?? ''}\n`);
      return line;
    };
    const buffered = this.#lines.shift();
    if (buffered !== undefined) return echo(buffered);
    if (this.#closed) return echo(undefined);
    return new Promise(resolve => this.#waiters.push(line => resolve(echo(line))));
  }

  close(): void {
    this.#reader?.close();
  }
}

export const terminal = new TerminalInput();

const color = (code: number) => (text: string): string =>
  process.stderr.isTTY ? `\u001B[${code}m${text}\u001B[0m` : text;
export const dim = color(2);
export const bold = color(1);
export const green = color(32);
export const red = color(31);
export const cyan = color(36);
