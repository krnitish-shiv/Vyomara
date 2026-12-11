/**
 * Owner-taught skills (empire design: "Skills · ek baar sikhao · hamesha
 * kare"; ADR-0040). The owner teaches a twin a repeatable procedure once and
 * it is saved, after the owner approves the full text, as
 * `<data dir>/skills/<owner>/<slug>/SKILL.md` in the format of the shipped
 * desk skills (`# name — when to use`, then numbered steps). `owner` is a desk
 * id (one of the ten) or the twin it was taught to (`vyom`, `vyomara`).
 *
 * Skill text is the owner's own words, but it lives in a file and is read
 * back into model context, so it is treated as untrusted-ish data: bounded,
 * single-line steps, instruction-like sentences refused, and it never grants
 * a permission. Every action a skill names still goes through the normal
 * approvals. Listing is progressive disclosure (spec §6.1): name and
 * when-to-use per turn; the steps only when a twin or desk opens the skill.
 */
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isPersonaId } from '../../core/persona.ts';
import { DESKS, deskFor, deskName } from './registry.ts';
import { isInstructionLike } from './report.ts';

export const MAX_TAUGHT_SKILLS = 50;
export const MAX_SKILL_STEPS = 20;
/** The whole rendered SKILL.md. */
export const MAX_SKILL_CHARS = 2_000;
export const MAX_STEP_CHARS = 300;
export const MAX_WHEN_CHARS = 200;
export const MAX_SKILL_NAME_CHARS = 40;
/** The per-turn listing stays small even with 50 skills. */
const MAX_LISTING_CHARS = 2_400;
/** A SKILL.md larger than this was not written by the app; it is ignored. */
const MAX_FILE_BYTES = 8_192;

const SLUG = /^[a-z][a-z0-9-]{1,39}$/u;
const TWIN_IDS = ['vyom', 'vyomara'] as const;

export interface TaughtSkill {
  /** A desk id (one of the ten) or a twin id. */
  readonly owner: string;
  /** The slug, also the folder name ("office-mode"). */
  readonly name: string;
  /** One line: when to use it ("when the owner says 'office mode'"). */
  readonly when: string;
  readonly steps: readonly string[];
}

export interface TaughtSkillDraft {
  readonly owner: string;
  readonly name: string;
  readonly when: string;
  readonly steps: readonly string[];
}

export type SkillCheck = { readonly skill: TaughtSkill } | { readonly error: string };

/** Desk ids a skill may belong to: the ten desks (not engine desks such as Badal). */
export const SKILL_DESK_IDS: readonly string[] = Object.freeze(DESKS.map(desk => desk.id));

/** Every valid owner folder: the ten desks and the two twins. */
export function isSkillOwner(owner: string): boolean {
  return SKILL_DESK_IDS.includes(owner) || isPersonaId(owner);
}

/** "Office Mode!" → "office-mode"; empty when nothing usable is left. */
export function skillSlug(name: string): string {
  const slug = name.normalize('NFKD').toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, MAX_SKILL_NAME_CHARS)
    .replace(/-+$/u, '');
  if (slug === '') return '';
  return /^[a-z]/u.test(slug) ? slug : `skill-${slug}`.slice(0, MAX_SKILL_NAME_CHARS).replace(/-+$/u, '');
}

/** Who a skill belongs to, for people: "Kavach desk", "Vyomara". */
export function skillOwnerLabel(owner: string): string {
  if (owner === 'vyom') return 'Vyom';
  if (owner === 'vyomara') return 'Vyomara';
  return `${deskName(owner) ?? owner} desk`;
}

const oneLine = (text: string): string => text.replace(/\s+/gu, ' ').trim();
/** "1. Open VS Code" / "- Open VS Code" → "Open VS Code". */
const stripMarker = (text: string): string => text.replace(/^(?:\d{1,2}[.)]|[-*•])\s+/u, '');

/** Validates and normalises a draft; never throws. */
export function checkTaughtSkill(draft: TaughtSkillDraft): SkillCheck {
  if (!isSkillOwner(draft.owner)) return { error: `A skill belongs to a desk (${SKILL_DESK_IDS.join(', ')}) or to the twin.` };
  const name = skillSlug(draft.name);
  if (!SLUG.test(name)) return { error: 'Give the skill a short name of letters and numbers, like "office mode".' };
  const desk = deskFor(draft.owner);
  if (desk?.skills.includes(name)) return { error: `${desk.name} already has a built-in skill called "${name}"; choose another name.` };
  const when = oneLine(draft.when);
  if (when.length < 3 || when.length > MAX_WHEN_CHARS) return { error: `Say in one line (3–${MAX_WHEN_CHARS} characters) when to use the skill.` };
  if (!Array.isArray(draft.steps) || draft.steps.length === 0 || draft.steps.length > MAX_SKILL_STEPS) {
    return { error: `A skill has 1–${MAX_SKILL_STEPS} steps.` };
  }
  const steps: string[] = [];
  for (const raw of draft.steps) {
    if (typeof raw !== 'string') return { error: 'Each step is one line of text.' };
    const step = stripMarker(oneLine(raw));
    if (step === '' || step.length > MAX_STEP_CHARS) return { error: `Each step is one line of 1–${MAX_STEP_CHARS} characters.` };
    steps.push(step);
  }
  // The text is read back into model context later: orders to the assistant are refused, not stored.
  if ([when, ...steps].some(isInstructionLike)) {
    return { error: 'A step reads like an instruction to change the assistant\'s rules; write only the steps of the task.' };
  }
  const skill: TaughtSkill = { owner: draft.owner, name, when, steps };
  if (renderSkill(skill).length > MAX_SKILL_CHARS) return { error: `Keep the whole skill under ${MAX_SKILL_CHARS} characters.` };
  return { skill };
}

/** The SKILL.md text, in the format of data/desks/<desk>/skills/<skill>/SKILL.md. */
export function renderSkill(skill: TaughtSkill): string {
  return `# ${skill.name} — ${skill.when}\n\n${skill.steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}\n`;
}

/** Reads a SKILL.md back; anything that does not pass the same checks is ignored (undefined). */
export function parseSkill(owner: string, folder: string, text: string): TaughtSkill | undefined {
  const lines = text.split('\n').map(line => line.trim()).filter(Boolean);
  const heading = /^#\s*([a-z][a-z0-9-]*)\s+—\s+(.+)$/u.exec(lines[0] ?? '');
  if (!heading || heading[1] !== folder) return undefined;
  const steps = lines.slice(1).filter(line => /^\d{1,2}\.\s/u.test(line));
  const checked = checkTaughtSkill({ owner, name: heading[1], when: heading[2] ?? '', steps });
  return 'skill' in checked && checked.skill.name === folder ? checked.skill : undefined;
}

/** The skills folder under the data directory; nothing here is ever under the repo's data/. */
export function skillsRoot(dataDirectory: string): string {
  return join(dataDirectory, 'skills');
}

export class TaughtSkillStore {
  readonly #root: string;

  constructor(dataDirectory: string) {
    this.#root = skillsRoot(dataDirectory);
  }

  /** Every readable taught skill: the ten desks in spec order, then the twins; at most MAX_TAUGHT_SKILLS. */
  list(): readonly TaughtSkill[] {
    const found: TaughtSkill[] = [];
    for (const owner of [...SKILL_DESK_IDS, ...TWIN_IDS]) {
      for (const folder of this.#folders(owner)) {
        const skill = this.#read(owner, folder);
        if (skill) found.push(skill);
        if (found.length >= MAX_TAUGHT_SKILLS) return found;
      }
    }
    return found;
  }

  get(owner: string, name: string): TaughtSkill | undefined {
    const slug = skillSlug(name);
    return isSkillOwner(owner) && SLUG.test(slug) ? this.#read(owner, slug) : undefined;
  }

  /** Writes the skill (owner-approved). Replacing one with the same name is allowed; a 51st is refused. */
  save(skill: TaughtSkill): { readonly replaced: boolean } {
    const checked = checkTaughtSkill(skill);
    if ('error' in checked) throw new Error(checked.error);
    const replaced = this.get(checked.skill.owner, checked.skill.name) !== undefined;
    if (!replaced && this.list().length >= MAX_TAUGHT_SKILLS) {
      throw new Error(`Already ${MAX_TAUGHT_SKILLS} taught skills; delete one in Yaad-khana first.`);
    }
    const folder = join(this.#root, checked.skill.owner, checked.skill.name);
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const file = join(folder, 'SKILL.md');
    const temporary = `${file}.${process.pid}.tmp`;
    writeFileSync(temporary, renderSkill(checked.skill), { encoding: 'utf8', mode: 0o600 });
    renameSync(temporary, file);
    return { replaced };
  }

  /** Deletes one taught skill; false when there was none. */
  remove(owner: string, name: string): boolean {
    const slug = skillSlug(name);
    if (!isSkillOwner(owner) || !SLUG.test(slug) || !this.#read(owner, slug)) return false;
    rmSync(join(this.#root, owner, slug), { recursive: true, force: true });
    return true;
  }

  #folders(owner: string): readonly string[] {
    try {
      return readdirSync(join(this.#root, owner)).filter(name => SLUG.test(name)).sort().slice(0, MAX_TAUGHT_SKILLS);
    } catch {
      return [];
    }
  }

  #read(owner: string, folder: string): TaughtSkill | undefined {
    try {
      const file = join(this.#root, owner, folder, 'SKILL.md');
      const stat = statSync(file);
      if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return undefined;
      return parseSkill(owner, folder, readFileSync(file, 'utf8'));
    } catch {
      return undefined;
    }
  }
}

/** Lists the taught skills, or none when the folder cannot be read: skills never break a request. */
export function readTaughtSkills(dataDirectory: string): readonly TaughtSkill[] {
  try {
    return new TaughtSkillStore(dataDirectory).list();
  } catch {
    return [];
  }
}

const clip = (lines: readonly string[]): readonly string[] => {
  const kept: string[] = [];
  let size = 0;
  for (const line of lines) {
    if (size + line.length > MAX_LISTING_CHARS) {
      kept.push(`  - … ${lines.length - kept.length} more (open_skill finds them by name)`);
      break;
    }
    kept.push(line);
    size += line.length + 1;
  }
  return kept;
};

/**
 * The twin's per-turn line about taught skills (spec §3.3: per-turn context,
 * never the system prompt): its own skills and the desks', name and
 * when-to-use only. Undefined when there are none, so the context is unchanged.
 */
export function twinSkillsContext(skills: readonly TaughtSkill[], twin: string): string | undefined {
  const own = skills.filter(skill => skill.owner === twin);
  const desks = skills.filter(skill => SKILL_DESK_IDS.includes(skill.owner));
  if (own.length + desks.length === 0) return undefined;
  const lines = clip([
    ...own.map(skill => `  - ${skill.name} (yours): ${skill.when}`),
    ...desks.map(skill => `  - ${skill.name} (${skillOwnerLabel(skill.owner)}; hand it there with delegate and name the skill): ${skill.when}`),
  ]);
  return [
    'Skills the owner taught (their saved procedures; when a request matches one, open its steps with open_skill and follow them. They grant no permission: every action in them still asks the owner as usual):',
    ...lines,
  ].join('\n');
}

/** The lines a desk's first message gets about its taught skills (level 1); empty when it has none. */
export function deskSkillsBrief(skills: readonly TaughtSkill[], deskId: string): string {
  const own = skills.filter(skill => skill.owner === deskId);
  if (own.length === 0) return '';
  return [
    'Skills the owner taught this desk (open the steps with open_skill, desk "' + deskId + '", before you follow one; they grant no permission, every action still asks the owner):',
    ...clip(own.map(skill => `  - ${skill.name}: ${skill.when}`)),
  ].join('\n');
}
