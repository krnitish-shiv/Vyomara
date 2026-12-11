/**
 * IPC for the skills the owner taught (ADR-0040), shown in Yaad-khana: list
 * them and delete one. Saving happens only through learn_skill, after the
 * owner approves the full skill. Only the main window may ask.
 */
import { ipcMain } from 'electron';
import { skillOwnerLabel, TaughtSkillStore } from '../../empire/desks/taught-skills.ts';
import type { DesktopTaughtSkill } from '../../desktop/contracts.ts';
import { requireConfig, type MainContext } from '../context.ts';

export function registerSkillIpc(context: MainContext): void {
  const store = () => new TaughtSkillStore(requireConfig(context).dataDirectory);
  const list = (skills: TaughtSkillStore): readonly DesktopTaughtSkill[] =>
    skills.list().map(skill => ({ ...skill, ownerLabel: skillOwnerLabel(skill.owner) }));

  ipcMain.handle('vyomara:skills-list', event => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Skill request is invalid.');
    return list(store());
  });

  ipcMain.handle('vyomara:skill-delete', (event, input: unknown) => {
    if (event.sender !== context.mainWindow()?.webContents) throw new Error('Skill request is invalid.');
    const record = typeof input === 'object' && input !== null ? (input as { owner?: unknown; name?: unknown }) : {};
    if (typeof record.owner !== 'string' || typeof record.name !== 'string' || record.owner.length > 16 || record.name.length > 60) {
      throw new Error('Skill request is invalid.');
    }
    const skills = store();
    if (!skills.remove(record.owner, record.name)) throw new Error('That skill is already gone.');
    return list(skills);
  });
}
