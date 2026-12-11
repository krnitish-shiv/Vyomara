/** IPC for the work mode switch (spec §9.2): read it, and switch Voice + work ⇄ Deep work. */
import { ipcMain } from 'electron';
import { isModeId, modeSwitchError, switchMode, type ModeId } from '../../app/application.ts';
import { requireConfig, type MainContext } from '../context.ts';
import type { WorkModeService } from '../services/work-mode.ts';

export function registerWorkModeIpc(
  context: MainContext,
  modes: WorkModeService,
  twin: () => string,
  onChanged: (mode: ModeId) => void,
): void {
  ipcMain.handle('vyomara:mode-get', () => modes.view(requireConfig(context)));

  ipcMain.handle('vyomara:mode-set', async (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Mode request is invalid.');
    if (!isModeId(input)) throw new Error('Choose Voice + work or Deep work.');
    if (context.busy()) throw new Error('Wait for the current task to finish before switching the mode.');
    const config = requireConfig(context);
    const from = modes.mode;
    if (from === input) return modes.view(config);
    // One load: the old worker (and the talker, for Deep work) leave memory, the new worker loads.
    const result = await switchMode(config, from, input, twin());
    if (!result.ok) throw new Error(modeSwitchError(result));
    await modes.save(input);
    // A different model means a different prompt cache: prime it like a model switch.
    onChanged(input);
    return modes.view(config);
  });
}
