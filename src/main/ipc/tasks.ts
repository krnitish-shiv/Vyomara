/**
 * IPC for the task ledger (padaav 0): list tasks an earlier run left
 * unfinished, and close one once the owner continued or dismissed it.
 */
import { ipcMain } from 'electron';
import { closeTask, continueRequest, unfinishedTasks } from '../../app/application.ts';
import type { DesktopUnfinishedTask } from '../../desktop/contracts.ts';
import { parseDesktopSessionId } from '../../desktop/validation.ts';
import { requireConfig, type MainContext } from '../context.ts';
import { publicErrorMessage } from '../errors.ts';

/** Tasks created before this moment belong to an earlier run; only those are offered for continue. */
const APP_STARTED_AT = new Date().toISOString();
const MAX_OFFERED = 5;

export function registerTaskIpc(context: MainContext): void {
  const config = () => requireConfig(context);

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
          continueText: continueRequest(config(), task.id, task.request.slice(0, 300)),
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
