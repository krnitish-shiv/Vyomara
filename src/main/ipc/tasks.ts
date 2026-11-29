/**
 * IPC for the task ledger (padaav 0): list tasks an earlier run left
 * unfinished, and close one once the owner continued or dismissed it.
 */
import { ipcMain } from 'electron';
import { closeTask, unfinishedTasks } from '../../app/application.ts';
import type { AppConfig } from '../../config/config.ts';
import type { DesktopUnfinishedTask } from '../../desktop/contracts.ts';
import { parseDesktopSessionId } from '../../desktop/validation.ts';

/** Tasks created before this moment belong to an earlier run; only those are offered for continue. */
const APP_STARTED_AT = new Date().toISOString();
const MAX_OFFERED = 5;

export function registerTaskIpc(
  getConfig: () => AppConfig | undefined,
  publicErrorMessage: (error: unknown) => string,
): void {
  const config = (): AppConfig => {
    const value = getConfig();
    if (!value) throw new Error('Application configuration is unavailable.');
    return value;
  };

  ipcMain.handle('vyomara:tasks-unfinished', (): readonly DesktopUnfinishedTask[] => {
    try {
      return unfinishedTasks(config())
        .filter(task => task.createdAt < APP_STARTED_AT)
        .slice(0, MAX_OFFERED)
        .map(task => ({
          id: task.id,
          request: task.request.slice(0, 300),
          twin: task.twin,
          createdAt: task.createdAt,
          ...(task.sessionId ? { sessionId: task.sessionId } : {}),
        }));
    } catch (error) {
      throw new Error(publicErrorMessage(error));
    }
  });

  ipcMain.handle('vyomara:task-dismiss', (_event, input: unknown) => {
    try {
      closeTask(config(), parseDesktopSessionId(input));
    } catch (error) {
      throw new Error(publicErrorMessage(error));
    }
  });
}
