/** Public API of the desks (spec §6): desk cards from data/desks, the delegate roster, skills on demand, and the desk runner. */
export {
  checkDeskCard,
  DESK_ROSTER,
  deskCatalog,
  deskFor,
  deskHelper,
  deskIds,
  deskName,
  DESKS,
  isDeskId,
  loadSkill,
  skillSummary,
  type DeskCard,
} from './registry.ts';
export { runDesk, type DeskRunOptions } from './run.ts';
