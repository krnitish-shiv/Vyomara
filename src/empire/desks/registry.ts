/**
 * The desks (spec §6): each desk is data in data/desks/<id>/desk.json plus
 * skills/<skill>/SKILL.md. The cards are static imports, checked once when
 * this module loads, so the roster (and the delegate tool text built from it)
 * is identical for every request of the process, and the model's cached
 * prompt prefix stays valid.
 *
 * Skills load on demand (level 2): the catalog carries only the first line of
 * each SKILL.md; `loadSkill` reads the body when a desk picks the skill.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vishwaCard from '../../../data/desks/vishwa/desk.json' with { type: 'json' };
import khojCard from '../../../data/desks/khoj/desk.json' with { type: 'json' };
import yatraCard from '../../../data/desks/yatra/desk.json' with { type: 'json' };
import kavachCard from '../../../data/desks/kavach/desk.json' with { type: 'json' };
import sandeshCard from '../../../data/desks/sandesh/desk.json' with { type: 'json' };
import samayCard from '../../../data/desks/samay/desk.json' with { type: 'json' };
import grihaCard from '../../../data/desks/griha/desk.json' with { type: 'json' };
import koshCard from '../../../data/desks/kosh/desk.json' with { type: 'json' };
import guruCard from '../../../data/desks/guru/desk.json' with { type: 'json' };
import kalaCard from '../../../data/desks/kala/desk.json' with { type: 'json' };
import badalCard from '../../../data/desks/badal/desk.json' with { type: 'json' };
import type { DeskRosterEntry } from '../../tools/agent/delegate.ts';

export interface DeskCard {
  readonly id: string;
  /**
   * The desk's number in spec §6.2 (1 Engineering … 10 Devices & Security).
   * Engine-backed desks (Badal) are not one of the ten and have none.
   */
  readonly number?: number;
  /**
   * `cloud`: the desk runs on the opt-in cloud helper (ADR-0035), not the local
   * worker; it is on the roster only when the cloud helper is on, and `tools`
   * are what its local fallback may use (the cloud call itself gets none).
   */
  readonly engine?: 'cloud';
  readonly name: string;
  readonly domain: string;
  /** How the desk names its specialty to itself ("Yatra, the travel specialist"). */
  readonly role: string;
  /** Grammatical gender for Hinglish lines ("Yatra … dekh rahi hai"). */
  readonly gender: 'male' | 'female';
  /** Whether the twin may hand work here with delegate today. */
  readonly delegable: boolean;
  /**
   * After a run that changed files, the clean-context verifier checks the
   * change (spec §10.3; Engineering today). On fail the desk is resumed once.
   */
  readonly verify?: boolean;
  /** Spec §6.1 `budgets`: tool calls per run (default 15, spec §7.3; the config's limit still caps it). */
  readonly budgets?: { readonly toolCalls?: number };
  /** Old member ids that now mean this desk (e.g. "lipi" → sandesh). */
  readonly formerly?: readonly string[];
  /** One line for the catalog and the twin: when to hand work here. */
  readonly when: string;
  /** The desk's static brief, sent as the first message of its own run. */
  readonly brief: string;
  /** Tools this desk may run. Effects still need the owner's approval. */
  readonly tools: readonly string[];
  readonly skills: readonly string[];
}

const NAME = /^[a-z][a-z-]{1,31}$/u;
const TOOL_ID = /^[a-z][a-z0-9_]{1,63}$/u;
/** About 250 tokens. */
const MAX_BRIEF_CHARS = 1_200;

const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim() !== '' && value.length <= max;
const isNameList = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string' && NAME.test(item));

/** Throws with the reason when a shipped desk card is malformed: a broken card must never reach a request. */
export function checkDeskCard(value: unknown): DeskCard {
  const card = value as Record<string, unknown>;
  const fail = (what: string): never => { throw new Error(`Desk card ${String(card?.id)}: ${what}`); };
  if (typeof value !== 'object' || value === null) fail('not an object');
  if (typeof card.id !== 'string' || !NAME.test(card.id)) fail('bad id');
  if (card.engine !== undefined && card.engine !== 'cloud') fail('engine must be cloud when set');
  if (card.engine === 'cloud') {
    if (card.number !== undefined) fail('an engine-backed desk is not one of the ten and has no number');
  } else if (!Number.isInteger(card.number) || (card.number as number) < 1 || (card.number as number) > 10) {
    fail('number must be 1–10');
  }
  if (!isText(card.name, 40) || !isText(card.domain, 40) || !isText(card.role, 40)) fail('name, domain and role are required');
  if (card.gender !== 'male' && card.gender !== 'female') fail('gender must be male or female');
  if (typeof card.delegable !== 'boolean') fail('delegable must be true or false');
  if (card.verify !== undefined && typeof card.verify !== 'boolean') fail('verify must be true or false when set');
  if (card.budgets !== undefined) {
    const budgets = card.budgets as Record<string, unknown> | null;
    const calls = budgets?.toolCalls;
    if (typeof budgets !== 'object' || budgets === null || (calls !== undefined && (!Number.isInteger(calls) || (calls as number) < 1 || (calls as number) > 80))) {
      fail('budgets.toolCalls must be 1–80 when set');
    }
  }
  if (card.formerly !== undefined && !isNameList(card.formerly)) fail('formerly must list ids');
  if (!isText(card.when, 200) || card.when.includes('\n')) fail('when must be one line');
  if (!isText(card.brief, MAX_BRIEF_CHARS)) fail(`brief must be 1–${MAX_BRIEF_CHARS} characters`);
  if (!Array.isArray(card.tools) || card.tools.length === 0 || !card.tools.every(tool => typeof tool === 'string' && TOOL_ID.test(tool))) fail('tools must list tool ids');
  if ((card.tools as string[]).includes('delegate')) fail('a desk cannot delegate further');
  if (!isNameList(card.skills)) fail('skills must list skill names');
  return card as unknown as DeskCard;
}

/** The spec's desks, in spec order (by desk number). */
export const DESKS: readonly DeskCard[] = Object.freeze(
  [vishwaCard, khojCard, yatraCard, kavachCard, sandeshCard, samayCard, grihaCard, koshCard, guruCard, kalaCard].map(checkDeskCard).sort((left, right) => (left.number ?? 0) - (right.number ?? 0)),
);

/** Engine-backed desks outside the ten: Badal, the opt-in cloud helper (ADR-0035). */
export const ENGINE_DESKS: readonly DeskCard[] = Object.freeze([badalCard].map(checkDeskCard));

const BY_ID: ReadonlyMap<string, DeskCard> = new Map([...DESKS, ...ENGINE_DESKS].map(desk => [desk.id, desk]));

export const deskIds: readonly string[] = Object.freeze(DESKS.map(desk => desk.id));

/** A known desk id (the ten's desks and engine-backed desks). */
export function isDeskId(value: unknown): value is string {
  return typeof value === 'string' && BY_ID.has(value);
}

export function deskFor(id: string): DeskCard | undefined {
  return BY_ID.get(id);
}

/** Display name for a desk id ("khoj" → "Khoj"), undefined when unknown. */
export function deskName(id: string): string | undefined {
  return BY_ID.get(id)?.name;
}

/** Name and grammatical gender, for spoken lines about a desk at work. */
export function deskHelper(id: string): { readonly name: string; readonly gender: 'male' | 'female' } | undefined {
  const desk = BY_ID.get(id);
  return desk ? { name: desk.name, gender: desk.gender } : undefined;
}

/**
 * The desks the twin may hand work to, in the order the old inner team had
 * (khoj, yatra, kavach, then sandesh in lipi's place), the padaav 2 desks
 * (samay, griha) and padaav 3 desks (kosh, guru, kala), then vishwa for
 * larger coding jobs. Frozen once per process.
 */
const ROSTER_ORDER = ['khoj', 'yatra', 'kavach', 'sandesh', 'samay', 'griha', 'kosh', 'guru', 'kala', 'vishwa'];
export const DESK_ROSTER: readonly DeskRosterEntry[] = Object.freeze(
  DESKS.filter(desk => desk.delegable)
    .sort((left, right) => rosterRank(left.id) - rosterRank(right.id))
    .map(desk => Object.freeze({ id: desk.id, name: desk.name, when: desk.when, ...(desk.formerly ? { formerly: desk.formerly } : {}) })),
);

/** The roster with Badal at the end, for processes where the cloud helper is on. Frozen once. */
const CLOUD_ROSTER: readonly DeskRosterEntry[] = Object.freeze([
  ...DESK_ROSTER,
  ...ENGINE_DESKS.filter(desk => desk.delegable).map(desk => Object.freeze({ id: desk.id, name: desk.name, when: desk.when })),
]);

/**
 * The delegate roster for this process. The cloud helper is set once from the
 * environment, so the roster (and the tool text and system prompt built from
 * it) is byte-identical for every request; with the helper off it is exactly
 * `DESK_ROSTER`.
 */
export function deskRoster(cloudHelper: boolean): readonly DeskRosterEntry[] {
  return cloudHelper ? CLOUD_ROSTER : DESK_ROSTER;
}

function rosterRank(id: string): number {
  const rank = ROSTER_ORDER.indexOf(id);
  return rank === -1 ? ROSTER_ORDER.length : rank;
}

/** One line per desk (level 1 of spec §6.1), the same text every call. */
export function deskCatalog(): readonly string[] {
  return DESKS.map(desk => `${desk.name} (${desk.id}, ${desk.domain}): ${desk.when}. Skills: ${desk.skills.join(', ')}.`);
}

/** A skill's body (level 2), read from data/desks/<desk>/skills/<skill>/SKILL.md when the desk picks it. */
export function loadSkill(deskId: string, skill: string): string {
  const desk = BY_ID.get(deskId);
  if (!desk) throw new Error(`Unknown desk: ${deskId}`);
  if (!desk.skills.includes(skill)) throw new Error(`Desk ${deskId} has no skill ${skill}`);
  // Resolved on use, not at load: the bundled Electron main must load this module even where data/ is not beside it.
  return readFileSync(fileURLToPath(new URL(`../../../data/desks/${deskId}/skills/${skill}/SKILL.md`, import.meta.url)), 'utf8').trim();
}

/** The first line of a skill ("# name — one-line description"), for a desk's own catalog. */
export function skillSummary(deskId: string, skill: string): string {
  return (loadSkill(deskId, skill).split('\n')[0] ?? '').replace(/^#\s*/u, '');
}
