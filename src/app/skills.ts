/** The skill tools' port for one request (ADR-0040): taught skills in the data folder, built-in desk skills read-only. */
import type { PersonaId } from '../core/persona.ts';
import { deskFor, loadSkill } from '../empire/desks/index.ts';
import {
  checkTaughtSkill,
  renderSkill,
  SKILL_DESK_IDS,
  skillOwnerLabel,
  skillSlug,
  TaughtSkillStore,
  type TaughtSkill,
} from '../empire/desks/taught-skills.ts';
import type { SkillsPort, SkillView } from '../tools/agent/skills.ts';

const MAX_BUILT_IN_CHARS = 4_000;

/** `twin` is the twin answering this request: "twin" (or no desk) means that twin. */
export function createSkillsPort(dataDirectory: string, twin: PersonaId): SkillsPort {
  const store = new TaughtSkillStore(dataDirectory);
  const view = (skill: TaughtSkill): SkillView => ({ ...skill, ownerLabel: skillOwnerLabel(skill.owner) });
  return {
    prepare(draft) {
      const desk = draft.desk?.trim().toLowerCase();
      const owner = desk === undefined || desk === '' || desk === 'twin' || desk === twin ? twin : desk;
      if (owner !== twin && !SKILL_DESK_IDS.includes(owner)) {
        return { error: `desk must be one of ${SKILL_DESK_IDS.join(', ')}, or "twin" for yourself.` };
      }
      const checked = checkTaughtSkill({ owner, name: draft.name, when: draft.when, steps: draft.steps });
      if ('error' in checked) return checked;
      return { skill: view(checked.skill), replaces: store.get(owner, checked.skill.name) !== undefined };
    },
    save(skill) {
      store.save({ owner: skill.owner, name: skill.name, when: skill.when, steps: skill.steps });
    },
    open(name, desk) {
      const slug = skillSlug(name);
      if (slug === '') return undefined;
      const taught = (owner: string) => {
        const skill = store.get(owner, slug);
        return skill ? { owner: skill.owner, name: skill.name, taught: true, text: renderSkill(skill) } : undefined;
      };
      if (desk === undefined || desk === 'twin' || desk === twin) {
        return taught(twin) ?? SKILL_DESK_IDS.map(taught).find(found => found !== undefined);
      }
      if (!SKILL_DESK_IDS.includes(desk)) return undefined;
      const own = taught(desk);
      if (own) return own;
      if (!deskFor(desk)?.skills.includes(slug)) return undefined;
      try {
        return { owner: desk, name: slug, taught: false, text: loadSkill(desk, slug).slice(0, MAX_BUILT_IN_CHARS) };
      } catch {
        return undefined;
      }
    },
  };
}
