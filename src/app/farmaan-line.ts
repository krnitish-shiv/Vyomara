/**
 * The farmaan line (empire design "Task manager · kai kaam · queue";
 * ADR-0040). One request runs at a time (one GPU, one model); a farmaan sent
 * while it runs waits here, first in first out, instead of being refused.
 * Each waiting farmaan has a ledger row in state `submitted` (spec §7.1); it
 * becomes `working` when it starts (`openLedger` with its task id).
 *
 * The running request is never in the line, so taking a farmaan out of line
 * cannot touch it. Bounded: at most MAX_WAITING wait; the next is refused
 * with a message the owner can act on.
 */
import { randomUUID } from 'node:crypto';

export const MAX_WAITING = 5;

export interface FarmaanLineEntry<T> {
  /** The ledger task id (a fresh UUID when the ledger could not be written). */
  readonly id: string;
  readonly prompt: string;
  readonly submittedAt: string;
  /** What the caller needs to run it later (voice, plan only, incognito, …). */
  readonly options: T;
}

/** The ledger side of the line; failures there never block the line. */
export interface FarmaanLedgerPort {
  /** Creates the `submitted` row; returns its id. */
  submit(prompt: string): string | undefined;
  /** Marks a waiting row canceled (never a running one). */
  cancel(id: string): void;
}

export class FarmaanLineFullError extends Error {
  readonly code = 'queue-full';

  constructor(max: number) {
    super(`${max} farmaan pehle se line mein hain. Ek ko hata dijiye, ya chal raha kaam khatam hone dijiye.`);
    this.name = 'FarmaanLineFullError';
  }
}

export class FarmaanLine<T> {
  readonly #ledger: FarmaanLedgerPort;
  readonly #max: number;
  readonly #now: () => Date;
  #waiting: readonly FarmaanLineEntry<T>[] = [];
  readonly #listeners = new Set<(line: readonly FarmaanLineEntry<T>[]) => void>();

  constructor(ledger: FarmaanLedgerPort, options: { readonly max?: number; readonly now?: () => Date } = {}) {
    this.#ledger = ledger;
    this.#max = Math.max(1, Math.min(options.max ?? MAX_WAITING, MAX_WAITING));
    this.#now = options.now ?? (() => new Date());
  }

  get size(): number {
    return this.#waiting.length;
  }

  /** Waiting farmaans, next first. */
  list(): readonly FarmaanLineEntry<T>[] {
    return this.#waiting;
  }

  /** Joins the end of the line; throws FarmaanLineFullError when MAX_WAITING already wait. */
  add(prompt: string, options: T): FarmaanLineEntry<T> {
    if (this.#waiting.length >= this.#max) throw new FarmaanLineFullError(this.#max);
    let id: string | undefined;
    try {
      id = this.#ledger.submit(prompt);
    } catch {
      id = undefined;
    }
    const entry: FarmaanLineEntry<T> = { id: id ?? randomUUID(), prompt, submittedAt: this.#now().toISOString(), options };
    this.#set([...this.#waiting, entry]);
    return entry;
  }

  /** Takes the head out to run it. Only the head may start (first in, first out); anything else is undefined. */
  takeHead(id: string): FarmaanLineEntry<T> | undefined {
    const head = this.#waiting[0];
    if (!head || head.id !== id) return undefined;
    this.#set(this.#waiting.slice(1));
    return head;
  }

  /** Takes a waiting farmaan out of line and cancels its ledger row; false when it is not waiting. */
  cancel(id: string): boolean {
    if (!this.#waiting.some(entry => entry.id === id)) return false;
    this.#set(this.#waiting.filter(entry => entry.id !== id));
    try { this.#ledger.cancel(id); } catch { /* the ledger is a record, not a gate */ }
    return true;
  }

  /** Cancels everything waiting (window closed, app quitting). */
  clear(): void {
    const waiting = this.#waiting;
    if (waiting.length === 0) return;
    this.#set([]);
    for (const entry of waiting) {
      try { this.#ledger.cancel(entry.id); } catch { /* the ledger is a record, not a gate */ }
    }
  }

  onChange(listener: (line: readonly FarmaanLineEntry<T>[]) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #set(next: readonly FarmaanLineEntry<T>[]): void {
    this.#waiting = Object.freeze(next);
    for (const listener of this.#listeners) {
      try { listener(this.#waiting); } catch { /* a listener never breaks the line */ }
    }
  }
}
