/** IPC for choosing the twin who answers and editing each twin's character. Only the main window may ask. */
import { ipcMain } from 'electron';
import { isPersonaId, type PersonaId } from '../../core/persona.ts';
import type { MainContext } from '../context.ts';
import { MAX_CHARACTER_CHARS, sanitizeCharacter, type AssistantState } from '../services/assistant-state.ts';

export function registerAssistantIpc(
  context: MainContext,
  assistant: AssistantState,
  onPersonaChange: (persona: PersonaId) => void,
): void {
  ipcMain.handle('vyomara:persona-get', (event) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Assistant request is invalid.');
    return assistant.persona;
  });

  ipcMain.handle('vyomara:persona-set', async (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Assistant request is invalid.');
    if (!isPersonaId(input)) throw new Error('Choose one of the Vyomara assistants.');
    if (context.busy()) throw new Error('Wait for the current task to finish before switching assistants.');
    assistant.persona = input;
    onPersonaChange(input);
    await assistant.save();
    // Both twins share one cached system prompt (who speaks is in each turn's context): no re-priming.
    return assistant.persona;
  });

  ipcMain.handle('vyomara:characters-get', (event) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Assistant request is invalid.');
    return { ...assistant.characters };
  });

  ipcMain.handle('vyomara:character-set', async (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Assistant request is invalid.');
    const record = typeof input === 'object' && input !== null ? (input as { persona?: unknown; character?: unknown }) : {};
    if (!isPersonaId(record.persona)) throw new Error('Choose one of the Vyomara assistants.');
    if (record.character !== undefined && typeof record.character !== 'string') throw new Error('The character must be text.');
    if (typeof record.character === 'string' && record.character.length > MAX_CHARACTER_CHARS) {
      throw new Error(`Keep the character under ${MAX_CHARACTER_CHARS} characters.`);
    }
    if (context.busy()) throw new Error('Wait for the current task to finish before changing a character.');
    const clean = sanitizeCharacter(record.character);
    if (clean === undefined) delete assistant.characters[record.persona];
    else assistant.characters[record.persona] = clean;
    await assistant.save();
    // The character travels in each turn's context, so the cached system prompt stays valid.
    return { ...assistant.characters };
  });
}
