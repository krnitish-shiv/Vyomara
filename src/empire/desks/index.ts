/** Public API of the desks (spec §6): desk cards from data/desks, the delegate roster, skills on demand, and the desk runner. */
export {
  checkDeskCard,
  DESK_ROSTER,
  deskCatalog,
  deskFor,
  deskHelper,
  deskIds,
  deskName,
  deskRoster,
  DESKS,
  ENGINE_DESKS,
  isDeskId,
  loadSkill,
  skillSummary,
  type DeskCard,
} from './registry.ts';
export { runDesk, runDeskWork, type DeskRunKind, type DeskRunOptions, type DeskRunResult } from './run.ts';
export {
  DESK_FINAL_REPORT_BRIEF,
  DESK_REPORT_BRIEF,
  MAX_SUMMARY_WORDS,
  parseDeskReport,
  stripInstructions,
  type DeskReport,
  type DeskReportStatus,
} from './report.ts';
export { MAX_HELP_REQUESTS_PER_TASK, resolveDeskHint, runWithHelp, type DeskOutcome, type HelpDeps, type HelpRecord } from './help-requests.ts';
export { CLOUD_SYSTEM_PROMPT, cloudModelLabel, runCloudDesk, type CloudDeskDeps, type CloudEngine } from './cloud.ts';
