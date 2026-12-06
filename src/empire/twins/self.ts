/**
 * The evolving self (spec §3.2): a short note per twin (about 300 tokens at
 * most) on how they have grown lately, read every turn in the per-turn
 * context. It changes only through the explicit paths below, each with a
 * changelog entry (who, what, when) the owner can see and revert:
 *
 * - `ownerEdit`: the owner rewrites it in the Pehchaan panel.
 * - `propose`: the nightly reflection job (scheduler) may propose a change.
 *   Off unless the app turns proposals on (VYOM_SELF_PROPOSALS=1); then at
 *   most one applied proposal a week.
 * - `revert`: the owner undoes a change.
 *
 * The model never rewrites its own self in a turn; there is no tool for it.
 */
import selfDefaults from '../../../data/twins/self.json' with { type: 'json' };
import type { TwinId } from '../../storage/memory-items.ts';
import { looksSecret } from '../../storage/memory-store.ts';
import type { SelfChangeRow, TwinStateStore } from '../../storage/twin-state.ts';
import { findPressure } from '../governance/no-pressure.ts';

/** About 300 tokens of Roman Hinglish. */
export const MAX_SELF_CHARS = 1_200;
/** Applied proposals are at least this far apart (spec §3.2: one change a week at most). */
export const PROPOSAL_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SUMMARY_CHARS = 160;

const DEFAULTS: Readonly<Record<TwinId, string>> = selfDefaults as Record<TwinId, string>;

export function defaultSelf(twin: TwinId): string {
  return DEFAULTS[twin];
}

/** Whether the nightly job may propose changes (off by default). */
export function selfProposalsEnabled(environment: Readonly<Record<string, string | undefined>>): boolean {
  return environment.VYOM_SELF_PROPOSALS === '1';
}

export class SelfChangeError extends Error {
  readonly code: 'invalid-text' | 'not-found' | 'already-reverted';

  constructor(message: string, code: SelfChangeError['code']) {
    super(message);
    this.name = 'SelfChangeError';
    this.code = code;
  }
}

const clean = (text: string): string => text.replace(/[ \t]+/gu, ' ').replace(/\n{3,}/gu, '\n\n').trim();

/** Why a self text cannot be used, or undefined when it can. Messages are safe to show. */
export function selfProblem(text: string): string | undefined {
  const value = clean(text);
  if (value === '') return 'The self note cannot be empty. Use Revert or Reset to go back.';
  if (value.length > MAX_SELF_CHARS) return `Keep the self note under ${MAX_SELF_CHARS} characters (about 300 tokens).`;
  if (/[ऀ-ॿ]/u.test(value)) return 'Write the self note in Roman Hindi or English, not Devanagari.';
  if (looksSecret(value)) return 'Passwords, keys, and tokens never go in the self note.';
  if (findPressure(value).length > 0) return 'The self note cannot pressure or guilt the owner.';
  return undefined;
}

export interface SelfView {
  readonly twin: TwinId;
  readonly text: string;
  /** True until the first change: the shipped default is in use. */
  readonly isDefault: boolean;
  /** Newest first. */
  readonly changes: readonly SelfChangeRow[];
}

export type ProposalResult =
  | { readonly applied: true; readonly change: SelfChangeRow }
  | { readonly applied: false; readonly reason: 'disabled' | 'too-soon' | 'invalid' | 'unchanged' };

export class EvolvingSelf {
  readonly #store: TwinStateStore;
  readonly #now: () => Date;
  readonly #proposals: boolean;

  constructor(store: TwinStateStore, options: { readonly now?: () => Date; readonly proposals?: boolean } = {}) {
    this.#store = store;
    this.#now = options.now ?? (() => new Date());
    this.#proposals = options.proposals === true;
  }

  text(twin: TwinId): string {
    return this.#store.selfText(twin) ?? defaultSelf(twin);
  }

  view(twin: TwinId, limit = 50): SelfView {
    const stored = this.#store.selfText(twin);
    return { twin, text: stored ?? defaultSelf(twin), isDefault: stored === undefined, changes: this.#store.selfChanges(twin, limit) };
  }

  /** The owner rewrites the note; not limited by the weekly cap (the owner is in charge). */
  ownerEdit(twin: TwinId, text: string, summary?: string): SelfChangeRow {
    const problem = selfProblem(text);
    if (problem) throw new SelfChangeError(problem, 'invalid-text');
    return this.#write(twin, 'owner', clean(text), summary?.trim() || 'You edited the self note.');
  }

  /** A proposed change from the nightly reflection; applied only when on, valid, new, and a week after the last one. */
  propose(twin: TwinId, text: string, summary: string): ProposalResult {
    if (!this.#proposals) return { applied: false, reason: 'disabled' };
    if (selfProblem(text) !== undefined || summary.trim() === '') return { applied: false, reason: 'invalid' };
    const value = clean(text);
    if (value === this.text(twin)) return { applied: false, reason: 'unchanged' };
    const last = this.#store.selfChanges(twin, 200).find(change => change.by === 'reflection');
    if (last && this.#now().getTime() - Date.parse(last.at) < PROPOSAL_INTERVAL_MS) return { applied: false, reason: 'too-soon' };
    return { applied: true, change: this.#write(twin, 'reflection', value, summary.trim()) };
  }

  /** Puts back the text from before `changeId`; the revert is itself a changelog entry. */
  revert(twin: TwinId, changeId: string): SelfChangeRow {
    const change = this.#store.selfChange(twin, changeId);
    if (!change) throw new SelfChangeError('That change is no longer in the changelog.', 'not-found');
    if (change.revertedBy) throw new SelfChangeError('That change was already reverted.', 'already-reverted');
    return this.#write(twin, 'revert', change.before, `Reverted: ${change.summary}`, change.id);
  }

  #write(twin: TwinId, by: SelfChangeRow['by'], text: string, summary: string, reverts?: string): SelfChangeRow {
    return this.#store.changeSelf({
      twin,
      at: this.#now().toISOString(),
      by,
      summary: summary.replace(/\s+/gu, ' ').slice(0, MAX_SUMMARY_CHARS),
      before: this.text(twin),
      after: text,
    }, reverts);
  }
}

/** The self note as per-turn context (spec §3.3, right after the identity card). */
export function renderSelf(text: string): string {
  return `How you have been growing lately (your evolving self; the owner can see and change it):\n${text.trim()}`;
}
