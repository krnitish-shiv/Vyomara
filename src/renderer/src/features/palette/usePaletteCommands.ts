/** What the command palette offers right now, and the conversations and memories it loads when it opens. */
import { PERSONAS } from '../../../../core/persona.ts';
import type { PaletteCommand } from './palette.ts';
import type { AppActions, AppCore } from '../../app/types.ts';

export function usePaletteCommands(app: AppCore): { readonly paletteCommands: PaletteCommand[]; readonly loadPaletteItems: () => Promise<PaletteCommand[]> } {
  const {
    incognito, modelsOpen, permissionsOpen, memoriesOpen, identityOpen, saltanatOpen, historyOpen,
    requestPending, speechSetup, voiceListening, persona,
  } = app.state;
  const { setIncognito, setActivityOpen, setOnboardingOpen } = app.set;
  const startNewChat: AppActions['startNewChat'] = (...args) => app.actions.startNewChat(...args);
  const downloadVoiceModel: AppActions['downloadVoiceModel'] = (...args) => app.actions.downloadVoiceModel(...args);
  const toggleVoiceListening: AppActions['toggleVoiceListening'] = (...args) => app.actions.toggleVoiceListening(...args);
  const choosePersona: AppActions['choosePersona'] = (...args) => app.actions.choosePersona(...args);
  const toggleModels: AppActions['toggleModels'] = (...args) => app.actions.toggleModels(...args);
  const togglePermissions: AppActions['togglePermissions'] = (...args) => app.actions.togglePermissions(...args);
  const toggleMemories: AppActions['toggleMemories'] = (...args) => app.actions.toggleMemories(...args);
  const toggleIdentity: AppActions['toggleIdentity'] = (...args) => app.actions.toggleIdentity(...args);
  const toggleSaltanat: AppActions['toggleSaltanat'] = (...args) => app.actions.toggleSaltanat(...args);
  const toggleHistory: AppActions['toggleHistory'] = (...args) => app.actions.toggleHistory(...args);
  const openSession: AppActions['openSession'] = (...args) => app.actions.openSession(...args);

  const voiceOrbAction = speechSetup?.modelReady ? toggleVoiceListening : downloadVoiceModel;

  /** What the command palette offers right now; conversations and memories load when it opens. */
  const paletteCommands: PaletteCommand[] = [
    ...(['vyom', 'vyomara'] as const).map(id => ({
      id: `twin-${id}`, group: 'Twins' as const, label: `Talk to ${PERSONAS[id].name}`,
      ...(id === persona ? { hint: 'active' } : {}), keywords: 'twin switch baat',
      run: () => void choosePersona(id),
    })),
    { id: 'new-chat', group: 'Actions', label: 'New conversation', keywords: 'naya chat start', run: startNewChat },
    { id: 'incognito', group: 'Actions', label: incognito ? 'Turn Incognito off' : 'Turn Incognito on', keywords: 'private no memory', hint: 'this conversation writes no memory', run: () => setIncognito(on => !on) },
    { id: 'voice', group: 'Actions', label: voiceListening ? 'Stop listening' : 'Start listening', keywords: 'voice mic microphone bolo', hint: '⌥Space', run: () => void voiceOrbAction() },
    { id: 'open-saltanat', group: 'Open', label: 'Settings', keywords: 'saltanat engines settings privacy ollama memory breakers mode', run: () => { if (!saltanatOpen) toggleSaltanat(); } },
    { id: 'open-memory', group: 'Open', label: 'Memory', keywords: 'yaad-khana memories memory yaad remember', run: () => { if (!memoriesOpen) toggleMemories(); } },
    { id: 'open-identity', group: 'Open', label: 'Twins', keywords: 'pehchaan identity cards character', run: () => { if (!identityOpen) toggleIdentity(); } },
    { id: 'open-history', group: 'Open', label: 'History', keywords: 'itihaas conversations sessions', run: () => { if (!historyOpen) void toggleHistory(); } },
    { id: 'open-activity', group: 'Open', label: 'Activity', keywords: 'bahi-khata tasks activity ledger budget desks farmaan', run: () => setActivityOpen(true) },
    { id: 'open-models', group: 'Open', label: 'Models', keywords: 'ollama model engine', run: () => { if (!modelsOpen) void toggleModels(); } },
    { id: 'introduction', group: 'Open', label: 'Introduction', keywords: 'onboarding first run welcome mic test parichay', run: () => setOnboardingOpen(true) },
    { id: 'open-permissions', group: 'Open', label: 'Permissions', keywords: 'full control cloud helper badal access', run: () => { if (!permissionsOpen) togglePermissions(); } },
  ];

  async function loadPaletteItems(): Promise<PaletteCommand[]> {
    const [saved, memories] = await Promise.all([
      window.vyomara.listSessions().catch(() => []),
      window.vyomara.listMemories().catch(() => []),
    ]);
    const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    return [
      ...saved.map(session => ({
        id: `session-${session.id}`, group: 'Conversations' as const, label: session.title ?? 'Untitled conversation',
        hint: day(session.updatedAt), ...(session.preview ? { keywords: session.preview } : {}),
        run: () => { if (!requestPending) void openSession(session.id); },
      })),
      ...memories.map(memory => ({
        id: `memory-${memory.id}`, group: 'Memories' as const, label: memory.text,
        hint: memory.vault ? `${PERSONAS[memory.vault].name}’s vault` : 'shared',
        run: () => { if (!memoriesOpen) toggleMemories(); },
      })),
    ];
  }

  return { paletteCommands, loadPaletteItems };
}
