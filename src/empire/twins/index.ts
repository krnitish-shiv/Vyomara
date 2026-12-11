/** Public API of the twins (spec §3, §5): identity cards, the identity reminder, the evolving self and mood, daily life (routine + fiction) and drift probes; twin_ask follows. */
export { defaultIdentity, isIdentityCard, loadIdentity, renderIdentity, type IdentityCard } from './identity.ts';
export { identityReminderFor, needsIdentityReminder, REMINDER_EVERY, renderIdentityReminder } from './style.ts';
export {
  applyMoodEvents,
  arrivalEvents,
  BASELINES,
  baselineMood,
  decayMood,
  energyAt,
  EVENT_EFFECTS,
  EVENT_LABELS,
  isMoodEvent,
  MOOD_EVENTS,
  renderMood,
  viewMood,
  type MoodEvent,
  type MoodStep,
  type MoodView,
} from './mood.ts';
export { TwinMood, type MoodHistoryEntry, type MoodPanelView } from './dil.ts';
export {
  defaultSelf,
  EvolvingSelf,
  MAX_SELF_CHARS,
  PROPOSAL_INTERVAL_MS,
  renderSelf,
  SelfChangeError,
  selfProblem,
  selfProposalsEnabled,
  type ProposalResult,
  type SelfView,
} from './self.ts';
export {
  addFiction, chunksFor, currentChunk, dailyFiction, fictionLeft, fictionProblem, isRoutine, isRoutineDay, MAX_FICTION_PER_DAY,
  pickMoments, renderPlanChunk, routineFor,
  type FictionWriter, type Routine, type RoutineChunk,
} from './routine.ts';
export {
  checkTellApart, checkTwin, DRIFT_PROBES, ownWriting, runDriftProbes, writeDriftReport,
  type DriftCheck, type DriftOptions, type DriftProber, type DriftReport, type DriftTwinReport,
} from './drift.ts';
