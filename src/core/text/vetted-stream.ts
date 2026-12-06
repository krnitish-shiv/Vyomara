/**
 * Check before speak: streamed model text is held to clause boundaries, and
 * each clause is forwarded only after a vetter approves the draft so far
 * (spec §4.2, the output leak check). Pure code; the agent loop and the app's
 * talker path use it, the vetter itself comes from the caller.
 *
 * - A clause ends at . ? ! । followed by space, or at a newline; after a few
 *   words a comma, colon or semicolon also ends one, and a long run with no
 *   boundary is cut at a space, so short replies are not held up.
 * - The vetter sees the whole draft up to and including the new clause, so a
 *   secret split across clauses is still caught.
 * - After a veto nothing more is forwarded; a vetter that throws counts as a
 *   veto (fail closed).
 */

/** True when the draft may be shown and spoken. */
export type TextVetter = (draft: string) => boolean | Promise<boolean>;

export interface VettedStreamOptions {
  /** Called once, on the first veto (for example to stop the model early). */
  readonly onVeto?: () => void;
  /** A comma ends a clause only after this many words. */
  readonly minWordsForComma?: number;
  /** Held characters with no boundary before the text is cut at a space. */
  readonly maxHeldChars?: number;
}

const HARD_END = /[.?!।]["')\]]?(?=\s)|\n/u;
const SOFT_END = /[,;:](?=\s)/u;

/** Index just after the first complete clause in `text`, if any. */
export function clauseCut(text: string, minWordsForComma = 6, maxHeldChars = 160): number | undefined {
  const hard = HARD_END.exec(text);
  const soft = SOFT_END.exec(text);
  if (soft && (!hard || soft.index < hard.index)) {
    const words = text.slice(0, soft.index).trim().split(/\s+/u).filter(Boolean).length;
    if (words >= minWordsForComma) return soft.index + 1;
  }
  if (hard) return hard.index + hard[0].length;
  if (text.length > maxHeldChars) {
    const space = text.lastIndexOf(' ', maxHeldChars);
    return space > 0 ? space + 1 : maxHeldChars;
  }
  return undefined;
}

export class VettedStream {
  readonly #forward: (text: string) => void;
  readonly #vet: TextVetter;
  readonly #options: VettedStreamOptions;
  #buffer = '';
  #draft = '';
  #vetoed = false;
  #chain: Promise<void> = Promise.resolve();
  #pending = 0;

  constructor(forward: (text: string) => void, vet: TextVetter, options: VettedStreamOptions = {}) {
    this.#forward = forward;
    this.#vet = vet;
    this.#options = options;
  }

  /** True once a clause was refused: nothing more is forwarded. */
  get vetoed(): boolean {
    return this.#vetoed;
  }

  /** Add streamed text; complete clauses are vetted and forwarded in order. */
  push(text: string): void {
    if (this.#vetoed) return;
    this.#buffer += text;
    for (;;) {
      const cut = clauseCut(this.#buffer, this.#options.minWordsForComma, this.#options.maxHeldChars);
      if (cut === undefined) break;
      const clause = this.#buffer.slice(0, cut);
      this.#buffer = this.#buffer.slice(cut);
      this.#submit(clause);
    }
  }

  /** The response is complete: vet what is left and wait for every check. True when nothing was refused. */
  async flush(): Promise<boolean> {
    if (!this.#vetoed && this.#buffer !== '') {
      const rest = this.#buffer;
      this.#buffer = '';
      this.#submit(rest);
    }
    await this.#chain;
    return !this.#vetoed;
  }

  #submit(clause: string): void {
    this.#draft += clause;
    const draft = this.#draft;
    // Whitespace alone carries nothing: forward it without a check.
    if (!/[\p{L}\p{N}]/u.test(clause)) {
      this.#later(() => this.#forward(clause));
      return;
    }
    if (this.#pending === 0) {
      // A synchronous vetter forwards at once, with no microtask delay.
      let verdict: boolean | Promise<boolean>;
      try {
        verdict = this.#vet(draft);
      } catch {
        verdict = false;
      }
      if (typeof verdict === 'boolean') {
        this.#decide(verdict, clause);
        return;
      }
      this.#queue(verdict, clause);
      return;
    }
    this.#pending += 1;
    this.#chain = this.#chain.then(async () => {
      this.#pending -= 1;
      if (this.#vetoed) return;
      let verdict = false;
      try {
        verdict = await this.#vet(draft);
      } catch {
        verdict = false;
      }
      this.#decide(verdict, clause);
    });
  }

  #queue(verdict: Promise<boolean>, clause: string): void {
    verdict.catch(() => undefined);
    this.#pending += 1;
    this.#chain = this.#chain.then(async () => {
      this.#pending -= 1;
      let ok = false;
      try {
        ok = await verdict;
      } catch {
        ok = false;
      }
      if (!this.#vetoed) this.#decide(ok, clause);
    });
  }

  #later(step: () => void): void {
    if (this.#pending === 0) {
      if (!this.#vetoed) step();
      return;
    }
    this.#pending += 1;
    this.#chain = this.#chain.then(() => {
      this.#pending -= 1;
      if (!this.#vetoed) step();
    });
  }

  #decide(ok: boolean, clause: string): void {
    if (ok) {
      this.#forward(clause);
      return;
    }
    this.#vetoed = true;
    this.#buffer = '';
    this.#options.onVeto?.();
  }
}
