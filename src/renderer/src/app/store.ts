/**
 * The main window's state in one reducer store. Each field keeps a
 * `useState`-style setter (a value or an updater), so handlers read the same
 * as before the split.
 */
import { type Dispatch, type SetStateAction, useMemo, useReducer } from 'react';
import type {
  DesktopActionProposal,
  DesktopFileOperationProposal,
  DesktopPlan,
  DesktopProviderStatus,
  DesktopQueuedFarmaan,
  DesktopSessionSummary,
  DesktopSpeechSetupStatus,
  DesktopToolActivity,
  DesktopUndoStatus,
} from '../../../desktop/contracts.ts';
import { DEFAULT_PERSONA, type PersonaId } from '../../../core/persona.ts';
import type { ChatMessage } from '../features/chat/ChatMessage.tsx';
import type { Attachment } from '../features/composer/attachments.ts';

export interface AppState {
  readonly provider: DesktopProviderStatus | undefined;
  readonly providerError: string | undefined;
  readonly messages: ChatMessage[];
  readonly attachments: Attachment[];
  readonly planMode: boolean;
  /** Incognito: this conversation writes no memory. Per conversation, so a new or opened one starts off. */
  readonly incognito: boolean;
  /** The newest request's file changes that can still be undone. */
  readonly undoStatus: DesktopUndoStatus;
  readonly undoing: boolean;
  readonly fileOperationProposals: DesktopFileOperationProposal[];
  readonly actionProposals: DesktopActionProposal[];
  readonly toolActivities: DesktopToolActivity[];
  readonly plan: DesktopPlan['steps'];
  readonly modelsOpen: boolean;
  readonly permissionsOpen: boolean;
  readonly memoriesOpen: boolean;
  readonly identityOpen: boolean;
  readonly saltanatOpen: boolean;
  /** The work mode's label for the header ("Voice + work" / "Deep work"); refreshed when Saltanat or Models closes. */
  readonly workModeLabel: string | undefined;
  /** Whether the mini window (PiP) may appear over other apps. */
  readonly pipEnabled: boolean;
  readonly fileOperationConfirmations: Record<string, string>;
  readonly fileOperationActionPending: string | undefined;
  readonly actionPendingId: string | undefined;
  readonly activity: string[];
  readonly sessionId: string | undefined;
  readonly historyOpen: boolean;
  readonly sessions: readonly DesktopSessionSummary[];
  readonly historyLoading: boolean;
  readonly historyError: string | undefined;
  /** A notice after deleting conversations. */
  readonly historyNotice: string | undefined;
  readonly prompt: string;
  readonly composerFocusRequest: number;
  readonly requestPending: boolean;
  /** The text of the request in flight: the twin it calls by name stays lit until the reply (door feedback). */
  readonly sentPrompt: string | undefined;
  /** The request in flight or the last one, for the Bahi-khata's farmaan card. */
  readonly farmaan: { readonly text: string; readonly startedAt: number; readonly endedAt?: number } | undefined;
  /** Farmaans waiting behind the running one (ADR-0040), next first; mirrored from main. */
  readonly farmaanLine: readonly DesktopQueuedFarmaan[];
  readonly requestError: string | undefined;
  readonly speechSetup: DesktopSpeechSetupStatus | undefined;
  readonly voiceListening: boolean;
  /** Where tap-to-dictate text goes: the main message box or the mini window's box. */
  readonly dictation: 'main' | 'pip' | undefined;
  readonly pipDraft: { text: string; seq: number };
  readonly voiceStarting: boolean;
  readonly voiceDownloading: boolean;
  readonly voiceDownloadProgress: number | undefined;
  readonly voiceTranscript: string;
  readonly voiceError: string | undefined;
  readonly speechError: string | undefined;
  readonly voiceHearing: boolean;
  /** Vyom is speaking a reply aloud. */
  readonly vyomSpeaking: boolean;
  /** Which assistant answers: Vyom (male voice) or Vyomara (female voice). */
  readonly persona: PersonaId;
  readonly personaSaving: boolean;
  readonly personaMenuOpen: boolean;
  /** Words of the spoken turn in progress, shown live in the message box. */
  readonly liveTurn: string;
  readonly showJumpToLatest: boolean;
  /** Narrow windows show the activity panel as a drawer. */
  readonly activityOpen: boolean;
  readonly paletteOpen: boolean;
  /** The first-run introduction: shown until finished or skipped once (onboarding.json in user data). */
  readonly onboardingOpen: boolean | undefined;
}

export const initialAppState: AppState = {
  provider: undefined,
  providerError: undefined,
  messages: [],
  attachments: [],
  planMode: false,
  incognito: false,
  undoStatus: { available: false, paths: [] },
  undoing: false,
  fileOperationProposals: [],
  actionProposals: [],
  toolActivities: [],
  plan: [],
  modelsOpen: false,
  permissionsOpen: false,
  memoriesOpen: false,
  identityOpen: false,
  saltanatOpen: false,
  workModeLabel: undefined,
  pipEnabled: false,
  fileOperationConfirmations: {},
  fileOperationActionPending: undefined,
  actionPendingId: undefined,
  activity: [],
  sessionId: undefined,
  historyOpen: false,
  sessions: [],
  historyLoading: false,
  historyError: undefined,
  historyNotice: undefined,
  prompt: '',
  composerFocusRequest: 0,
  requestPending: false,
  sentPrompt: undefined,
  farmaan: undefined,
  farmaanLine: [],
  requestError: undefined,
  speechSetup: undefined,
  voiceListening: false,
  dictation: undefined,
  pipDraft: { text: '', seq: 0 },
  voiceStarting: false,
  voiceDownloading: false,
  voiceDownloadProgress: undefined,
  voiceTranscript: '',
  voiceError: undefined,
  speechError: undefined,
  voiceHearing: false,
  vyomSpeaking: false,
  persona: DEFAULT_PERSONA,
  personaSaving: false,
  personaMenuOpen: false,
  liveTurn: '',
  showJumpToLatest: false,
  activityOpen: false,
  paletteOpen: false,
  onboardingOpen: undefined,
};

type SetAction = { [K in keyof AppState]: { readonly key: K; readonly value: SetStateAction<AppState[K]> } }[keyof AppState];

export function appReducer(state: AppState, action: SetAction): AppState {
  const previous = state[action.key];
  const next = typeof action.value === 'function'
    ? (action.value as (current: typeof previous) => typeof previous)(previous)
    : action.value;
  return Object.is(previous, next) ? state : { ...state, [action.key]: next };
}

export interface AppSetters {
  readonly setProvider: Dispatch<SetStateAction<AppState['provider']>>;
  readonly setProviderError: Dispatch<SetStateAction<AppState['providerError']>>;
  readonly setMessages: Dispatch<SetStateAction<AppState['messages']>>;
  readonly setAttachments: Dispatch<SetStateAction<AppState['attachments']>>;
  readonly setPlanMode: Dispatch<SetStateAction<AppState['planMode']>>;
  readonly setIncognito: Dispatch<SetStateAction<AppState['incognito']>>;
  readonly setUndoStatus: Dispatch<SetStateAction<AppState['undoStatus']>>;
  readonly setUndoing: Dispatch<SetStateAction<AppState['undoing']>>;
  readonly setFileOperationProposals: Dispatch<SetStateAction<AppState['fileOperationProposals']>>;
  readonly setActionProposals: Dispatch<SetStateAction<AppState['actionProposals']>>;
  readonly setToolActivities: Dispatch<SetStateAction<AppState['toolActivities']>>;
  readonly setPlan: Dispatch<SetStateAction<AppState['plan']>>;
  readonly setModelsOpen: Dispatch<SetStateAction<AppState['modelsOpen']>>;
  readonly setPermissionsOpen: Dispatch<SetStateAction<AppState['permissionsOpen']>>;
  readonly setMemoriesOpen: Dispatch<SetStateAction<AppState['memoriesOpen']>>;
  readonly setIdentityOpen: Dispatch<SetStateAction<AppState['identityOpen']>>;
  readonly setSaltanatOpen: Dispatch<SetStateAction<AppState['saltanatOpen']>>;
  readonly setWorkModeLabel: Dispatch<SetStateAction<AppState['workModeLabel']>>;
  readonly setPipEnabledState: Dispatch<SetStateAction<AppState['pipEnabled']>>;
  readonly setFileOperationConfirmations: Dispatch<SetStateAction<AppState['fileOperationConfirmations']>>;
  readonly setFileOperationActionPending: Dispatch<SetStateAction<AppState['fileOperationActionPending']>>;
  readonly setActionPendingId: Dispatch<SetStateAction<AppState['actionPendingId']>>;
  readonly setActivity: Dispatch<SetStateAction<AppState['activity']>>;
  readonly setSessionId: Dispatch<SetStateAction<AppState['sessionId']>>;
  readonly setHistoryOpen: Dispatch<SetStateAction<AppState['historyOpen']>>;
  readonly setSessions: Dispatch<SetStateAction<AppState['sessions']>>;
  readonly setHistoryLoading: Dispatch<SetStateAction<AppState['historyLoading']>>;
  readonly setHistoryError: Dispatch<SetStateAction<AppState['historyError']>>;
  readonly setHistoryNotice: Dispatch<SetStateAction<AppState['historyNotice']>>;
  readonly setPrompt: Dispatch<SetStateAction<AppState['prompt']>>;
  readonly setComposerFocusRequest: Dispatch<SetStateAction<AppState['composerFocusRequest']>>;
  readonly setRequestPending: Dispatch<SetStateAction<AppState['requestPending']>>;
  readonly setSentPrompt: Dispatch<SetStateAction<AppState['sentPrompt']>>;
  readonly setFarmaan: Dispatch<SetStateAction<AppState['farmaan']>>;
  readonly setFarmaanLine: Dispatch<SetStateAction<AppState['farmaanLine']>>;
  readonly setRequestError: Dispatch<SetStateAction<AppState['requestError']>>;
  readonly setSpeechSetup: Dispatch<SetStateAction<AppState['speechSetup']>>;
  readonly setVoiceListening: Dispatch<SetStateAction<AppState['voiceListening']>>;
  readonly setDictation: Dispatch<SetStateAction<AppState['dictation']>>;
  readonly setPipDraft: Dispatch<SetStateAction<AppState['pipDraft']>>;
  readonly setVoiceStarting: Dispatch<SetStateAction<AppState['voiceStarting']>>;
  readonly setVoiceDownloading: Dispatch<SetStateAction<AppState['voiceDownloading']>>;
  readonly setVoiceDownloadProgress: Dispatch<SetStateAction<AppState['voiceDownloadProgress']>>;
  readonly setVoiceTranscript: Dispatch<SetStateAction<AppState['voiceTranscript']>>;
  readonly setVoiceError: Dispatch<SetStateAction<AppState['voiceError']>>;
  readonly setSpeechError: Dispatch<SetStateAction<AppState['speechError']>>;
  readonly setVoiceHearing: Dispatch<SetStateAction<AppState['voiceHearing']>>;
  readonly setVyomSpeaking: Dispatch<SetStateAction<AppState['vyomSpeaking']>>;
  readonly setPersonaState: Dispatch<SetStateAction<AppState['persona']>>;
  readonly setPersonaSaving: Dispatch<SetStateAction<AppState['personaSaving']>>;
  readonly setPersonaMenuOpen: Dispatch<SetStateAction<AppState['personaMenuOpen']>>;
  readonly setLiveTurn: Dispatch<SetStateAction<AppState['liveTurn']>>;
  readonly setShowJumpToLatest: Dispatch<SetStateAction<AppState['showJumpToLatest']>>;
  readonly setActivityOpen: Dispatch<SetStateAction<AppState['activityOpen']>>;
  readonly setPaletteOpen: Dispatch<SetStateAction<AppState['paletteOpen']>>;
  readonly setOnboardingOpen: Dispatch<SetStateAction<AppState['onboardingOpen']>>;
}

function setter<K extends keyof AppState>(dispatch: Dispatch<SetAction>, key: K): Dispatch<SetStateAction<AppState[K]>> {
  return value => dispatch({ key, value } as SetAction);
}

/** The store and its setters; the setters keep their identity across renders, like `useState`'s. */
export function useAppStore(): readonly [AppState, AppSetters] {
  const [state, dispatch] = useReducer(appReducer, initialAppState);
  const setters = useMemo<AppSetters>(() => ({
    setProvider: setter(dispatch, 'provider'),
    setProviderError: setter(dispatch, 'providerError'),
    setMessages: setter(dispatch, 'messages'),
    setAttachments: setter(dispatch, 'attachments'),
    setPlanMode: setter(dispatch, 'planMode'),
    setIncognito: setter(dispatch, 'incognito'),
    setUndoStatus: setter(dispatch, 'undoStatus'),
    setUndoing: setter(dispatch, 'undoing'),
    setFileOperationProposals: setter(dispatch, 'fileOperationProposals'),
    setActionProposals: setter(dispatch, 'actionProposals'),
    setToolActivities: setter(dispatch, 'toolActivities'),
    setPlan: setter(dispatch, 'plan'),
    setModelsOpen: setter(dispatch, 'modelsOpen'),
    setPermissionsOpen: setter(dispatch, 'permissionsOpen'),
    setMemoriesOpen: setter(dispatch, 'memoriesOpen'),
    setIdentityOpen: setter(dispatch, 'identityOpen'),
    setSaltanatOpen: setter(dispatch, 'saltanatOpen'),
    setWorkModeLabel: setter(dispatch, 'workModeLabel'),
    setPipEnabledState: setter(dispatch, 'pipEnabled'),
    setFileOperationConfirmations: setter(dispatch, 'fileOperationConfirmations'),
    setFileOperationActionPending: setter(dispatch, 'fileOperationActionPending'),
    setActionPendingId: setter(dispatch, 'actionPendingId'),
    setActivity: setter(dispatch, 'activity'),
    setSessionId: setter(dispatch, 'sessionId'),
    setHistoryOpen: setter(dispatch, 'historyOpen'),
    setSessions: setter(dispatch, 'sessions'),
    setHistoryLoading: setter(dispatch, 'historyLoading'),
    setHistoryError: setter(dispatch, 'historyError'),
    setHistoryNotice: setter(dispatch, 'historyNotice'),
    setPrompt: setter(dispatch, 'prompt'),
    setComposerFocusRequest: setter(dispatch, 'composerFocusRequest'),
    setRequestPending: setter(dispatch, 'requestPending'),
    setSentPrompt: setter(dispatch, 'sentPrompt'),
    setFarmaan: setter(dispatch, 'farmaan'),
    setFarmaanLine: setter(dispatch, 'farmaanLine'),
    setRequestError: setter(dispatch, 'requestError'),
    setSpeechSetup: setter(dispatch, 'speechSetup'),
    setVoiceListening: setter(dispatch, 'voiceListening'),
    setDictation: setter(dispatch, 'dictation'),
    setPipDraft: setter(dispatch, 'pipDraft'),
    setVoiceStarting: setter(dispatch, 'voiceStarting'),
    setVoiceDownloading: setter(dispatch, 'voiceDownloading'),
    setVoiceDownloadProgress: setter(dispatch, 'voiceDownloadProgress'),
    setVoiceTranscript: setter(dispatch, 'voiceTranscript'),
    setVoiceError: setter(dispatch, 'voiceError'),
    setSpeechError: setter(dispatch, 'speechError'),
    setVoiceHearing: setter(dispatch, 'voiceHearing'),
    setVyomSpeaking: setter(dispatch, 'vyomSpeaking'),
    setPersonaState: setter(dispatch, 'persona'),
    setPersonaSaving: setter(dispatch, 'personaSaving'),
    setPersonaMenuOpen: setter(dispatch, 'personaMenuOpen'),
    setLiveTurn: setter(dispatch, 'liveTurn'),
    setShowJumpToLatest: setter(dispatch, 'showJumpToLatest'),
    setActivityOpen: setter(dispatch, 'activityOpen'),
    setPaletteOpen: setter(dispatch, 'paletteOpen'),
    setOnboardingOpen: setter(dispatch, 'onboardingOpen'),
  }), []);
  return [state, setters];
}
