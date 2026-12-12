/** Public API of the request service shared by the CLI and the desktop. Other modules import only this file. */
export { cancelSubmittedTask, closeTask, continueRequest, submitTask, unfinishedTasks } from './ledger.ts';
export { FarmaanLine, FarmaanLineFullError, MAX_WAITING, type FarmaanLedgerPort, type FarmaanLineEntry } from './farmaan-line.ts';
export { createSkillsPort } from './skills.ts';
export { cancelMemoryWrites, MEMORY_WRITE_TIMEOUT_MS, scheduleMemoryWrite, settleMemoryWrites } from './memory-autowrite.ts';
export { readModelSettings, type SavedModelSettings, saveModelSettings, saveSelectedModel, withSavedModelSettings } from './model-settings.ts';
export { createProvider, createTalkerProvider } from './providers.ts';
export { primeModel, type RequestOptions, type RequestResult, runRequest } from './request.ts';
export { deleteDesktopSession, exportDesktopSession, pinDesktopSession, readDesktopSession, readDesktopSessions, renameDesktopSession } from './sessions.ts';
export { noteTraceLater, readTrace, recentTraces, startTrace } from './tracing.ts';
export { isModeId, MODE_IDS, MODE_MEMORY_GB, modeLabel, modeProfile, modeSwitchError, switchMode, withMode, type ModeId, type ModeSwitchResult } from './modes.ts';
export { backgroundJobs, type BackgroundJobOptions } from './background-jobs.ts';
export { fileKnowledgePort, indexFiles, type FileIndexJobResult } from './knowledge.ts';
