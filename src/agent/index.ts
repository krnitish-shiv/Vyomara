/** Public API of the agent: run a request, prime the model, helpers for tool labels and reply checks. */
export { describeToolCall, shortPath } from './describe-tool-call.ts';
export { runAgent } from './loop/run.ts';
export { activeProjectFromSession, discoverProjectFolders } from './prompt/system-prompt.ts';
export { primeAgent } from './loop/turn.ts';
export { AgentError, type AgentOptions, type GovernedStep, type GovernorVerdict, type StepGovernor, type ToolActivity } from './loop/types.ts';
export { stripAppFooters } from './loop/verified-actions.ts';
export { forbidsChanges } from './nudges/changes.ts';
export { asksForCodeChange, claimsActionDone } from './nudges/claims.ts';
export { isMostlyDevanagari, isRomanHinglish } from './nudges/language.ts';
export { asksForBrowser, asksForCurrentInfo, claimsNoWebAccess, offersToLookItUp } from './nudges/lookup.ts';
export { announcesNextStep, isUnfinishedPlan } from './nudges/plan.ts';
export { isSmallTalk, missingLookup } from './nudges/small-talk.ts';
export { EXPLORE_TOOLS, runExplorer } from './subagents.ts';
export {
  buildVerifierPrompt,
  collectWork,
  EMPTY_WORK,
  mergeWork,
  parseVerdict,
  runVerifier,
  VERDICTS,
  type CheckRun,
  type FileChange,
  type Verdict,
  type VerdictKind,
  type VerifierInput,
  type VerifierOptions,
  type WorkEvidence,
} from './verifier.ts';
