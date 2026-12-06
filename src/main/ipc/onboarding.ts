/** IPC for the first-run introduction: has it been done, and mark it done. Only the main window may ask. */
import { ipcMain } from 'electron';
import type { MainContext } from '../context.ts';
import type { OnboardingStore } from '../services/onboarding.ts';

export function registerOnboardingIpc(context: MainContext, onboarding: OnboardingStore): void {
  ipcMain.handle('vyomara:onboarding-get', event => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Onboarding request is invalid.');
    return onboarding.done();
  });
  ipcMain.handle('vyomara:onboarding-finish', event => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Onboarding request is invalid.');
    return onboarding.finish();
  });
}
