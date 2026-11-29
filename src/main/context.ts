/**
 * What IPC handlers may read from the main process. Step R6 grows this into
 * one typed AppState (main/state.ts) instead of module-level globals.
 */
import type { BrowserWindow } from 'electron';
import type { AppConfig } from '../config/config.ts';

export interface MainContext {
  readonly config: () => AppConfig | undefined;
  /** Replaces the live configuration (model switch, model settings). */
  readonly setConfig: (config: AppConfig) => void;
  /** True while a chat request runs (exports and deletes wait for it). */
  readonly busy: () => boolean;
  readonly mainWindow: () => BrowserWindow | undefined;
}

export function requireConfig(context: MainContext): AppConfig {
  const config = context.config();
  if (!config) throw new Error('Application configuration is unavailable.');
  return config;
}
