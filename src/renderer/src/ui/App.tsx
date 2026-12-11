import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  DesktopActionProposal,
  DesktopProviderStatus,
  DesktopUndoStatus,
  DesktopFileOperationProposal,
  DesktopSpeechSetupStatus,
  DesktopSessionSummary,
  DesktopPipCommand,
  DesktopPipState,
  DesktopPlan,
  DesktopQueuedFarmaan,
  DesktopToolActivity,
  DesktopUnfinishedTask,
} from '../../../desktop/contracts.ts';
import { continuePrompt, UnfinishedTasks } from '../features/ledger/UnfinishedTasks.tsx';
import { useFarmaanLine } from '../features/ledger/useFarmaanLine.ts';
import { HistoryPanel } from '../features/history/HistoryPanel.tsx';
import { ActivityPanel } from '../features/activity/ActivityPanel.tsx';
import { SideNav } from '../features/navigation/SideNav.tsx';
import { Composer } from '../features/composer/Composer.tsx';
import { ChatMessageView, type ChatMessage } from '../features/chat/ChatMessage.tsx';
import { readImage, MAX_ATTACHMENTS, type Attachment } from '../features/composer/attachments.ts';
import { activityLabel } from '../features/activity/activity.ts';
import { ActionApprovalCard, FileOperationCard } from '../features/approvals/ApprovalCards.tsx';
import { BrandMark, ThinkingMark, VoiceOrb } from './brand.tsx';
import { YaadKhanaPanel } from '../features/memory/YaadKhanaPanel.tsx';
import { TwinStage } from '../features/twin-stage/TwinStage.tsx';
import { CommandPalette } from '../features/palette/CommandPalette.tsx';
import { Onboarding } from '../features/onboarding/Onboarding.tsx';
import { SaltanatPanel } from '../features/saltanat/SaltanatPanel.tsx';
import type { PaletteCommand } from '../features/palette/palette.ts';
import { activityOf, litTwin } from '../features/twin-stage/stage-state.ts';
import { IdentityPanel } from '../features/identity/IdentityPanel.tsx';
import { MoodLine } from '../features/mood/MoodLine.tsx';
import { ModelsPanel } from '../features/panels/ModelsPanel.tsx';
import { PermissionsPanel } from '../features/panels/PermissionsPanel.tsx';
import { appendVoiceDraft } from '../features/voice/voice-dictation.ts';
import { approvalQuestion, isGoodbye, isLikelyNoise, isUndoRequest, speechText, VoiceSession } from '../../../voice/shared/wake.ts';
import { TurnCollector, turnPauseMs } from '../../../voice/shared/turn-taking.ts';
import { DEFAULT_PERSONA, PERSONAS, type PersonaId } from '../../../core/persona.ts';
import { playEarcon } from './earcon.ts';
import { VoiceCapture } from '../features/voice/voice-capture.ts';
import { SpeechPlayer } from '../features/voice/speech-player.ts';
import { joinWavs } from '../../../voice/shared/phrase-detector.ts';

/** The speech server accepts up to 16 s of audio per request (MAX_UTTERANCE_BYTES). */
const MAX_TURN_WAV_BYTES = 44 + 16_000 * 2 * 16;
/**
 * Talking over the twin to interrupt (ADR-0031) stays off until the echo
 * canceller is proven on real speakers: in the owner's test the twin heard
 * itself. The microphone is muted while the twin speaks; the orb interrupts.
 */
const ALLOW_BARGE_IN = false;
/** The microphone stays muted this long after the twin stops, so the room's echo is not heard. */
const SPEECH_TAIL_MS = 600;
import vyomaraWordmark from './assets/vyomara-wordmark.png';



export function App() {
  const [provider, setProvider] = useState<DesktopProviderStatus>();
  const [providerError, setProviderError] = useState<string>();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [planMode, setPlanMode] = useState(false);
  // Incognito: this conversation writes no memory. Per conversation, so a new or opened one starts off.
  const [incognito, setIncognito] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  /** The newest request's file changes that can still be undone. */
  const [undoStatus, setUndoStatus] = useState<DesktopUndoStatus>({ available: false, paths: [] });
  const [undoing, setUndoing] = useState(false);
  const [fileOperationProposals, setFileOperationProposals] = useState<DesktopFileOperationProposal[]>([]);
  const [actionProposals, setActionProposals] = useState<DesktopActionProposal[]>([]);
  const [toolActivities, setToolActivities] = useState<DesktopToolActivity[]>([]);
  const [plan, setPlan] = useState<DesktopPlan['steps']>([]);
  const [modelsOpen, setModelsOpen] = useState(false);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [memoriesOpen, setMemoriesOpen] = useState(false);
  const [identityOpen, setIdentityOpen] = useState(false);
  const [saltanatOpen, setSaltanatOpen] = useState(false);
  /** The work mode's label for the header ("Voice + work" / "Deep work"); refreshed when Saltanat or Models closes. */
  const [workModeLabel, setWorkModeLabel] = useState<string>();
  /** Whether the mini window (PiP) may appear over other apps. */
  const [pipEnabled, setPipEnabledState] = useState(false);
  const [fileOperationConfirmations, setFileOperationConfirmations] = useState<Record<string, string>>({});
  const [fileOperationActionPending, setFileOperationActionPending] = useState<string>();
  const [actionPendingId, setActionPendingId] = useState<string>();
  const [activity, setActivity] = useState<string[]>([]);
  const [sessionId, setSessionId] = useState<string>();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [sessions, setSessions] = useState<readonly DesktopSessionSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string>();
  /** A conversation id, or 'all', waiting for the second click that confirms deletion. */
  const [historyNotice, setHistoryNotice] = useState<string>();
  const [prompt, setPrompt] = useState('');
  const [composerFocusRequest, setComposerFocusRequest] = useState(0);
  const [requestPending, setRequestPending] = useState(false);
  /** The text of the request in flight: the twin it calls by name stays lit until the reply (door feedback). */
  const [sentPrompt, setSentPrompt] = useState<string>();
  /** The request in flight or the last one, for the Bahi-khata's farmaan card. */
  const [farmaan, setFarmaan] = useState<{ readonly text: string; readonly startedAt: number; readonly endedAt?: number }>();
  const [requestError, setRequestError] = useState<string>();
  const [speechSetup, setSpeechSetup] = useState<DesktopSpeechSetupStatus>();
  const [voiceListening, setVoiceListening] = useState(false);
  /** Where tap-to-dictate text goes: the main message box or the mini window's box. */
  const [dictation, setDictation] = useState<'main' | 'pip'>();
  const [pipDraft, setPipDraft] = useState({ text: '', seq: 0 });
  const [voiceStarting, setVoiceStarting] = useState(false);
  const [voiceDownloading, setVoiceDownloading] = useState(false);
  const [voiceDownloadProgress, setVoiceDownloadProgress] = useState<number>();
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string>();
  const [speechError, setSpeechError] = useState<string>();
  const [orbRailGeometry, setOrbRailGeometry] = useState<{ readonly width: number; readonly center: number; readonly span: number }>();
  // ADR-0040: farmaans sent while one runs wait in line (main owns it); the head starts once nothing runs.
  const farmaanLine = useFarmaanLine(requestPending, queued => submitPrompt(queued.prompt, queued.voice === true, { queued, ...(queued.planOnly ? { planOnly: true } : {}) }));
  /** Wake phrase, follow-up window, and spoken approvals. */
  const voiceSession = useRef(new VoiceSession());
  const lastVoiceQuestion = useRef('');
  const voiceListeningRef = useRef(false);
  const pendingFileProposals = useRef<DesktopFileOperationProposal[]>([]);
  const pendingActionProposals = useRef<DesktopActionProposal[]>([]);
  const handleVoiceCommand = useRef<((transcript: string) => void) | undefined>(undefined);
  const askByVoice = useRef<((question: string, kind: 'delete' | 'other') => void) | undefined>(undefined);
  const handlePipCommand = useRef<((command: DesktopPipCommand) => void) | undefined>(undefined);
  /** Records phrases from the microphone while listening is on. */
  const voiceCapture = useRef(new VoiceCapture());
  const handleHeard = useRef<((transcript: string) => void) | undefined>(undefined);
  const startCapture = useRef<(() => Promise<void>) | undefined>(undefined);
  const releaseCapture = useRef<(() => void) | undefined>(undefined);
  const [voiceHearing, setVoiceHearing] = useState(false);
  /** Vyom is speaking a reply aloud. */
  const [vyomSpeaking, setVyomSpeaking] = useState(false);
  /** Which assistant answers: Vyom (male voice) or Vyomara (female voice). */
  const [persona, setPersonaState] = useState<PersonaId>(DEFAULT_PERSONA);
  // The current twin for handlers registered once (voice commands).
  const personaRef = useRef<PersonaId>(DEFAULT_PERSONA);
  personaRef.current = persona;
  const [personaSaving, setPersonaSaving] = useState(false);
  const [personaMenuOpen, setPersonaMenuOpen] = useState(false);
  const personaPicker = useRef<HTMLDivElement>(null);
  const personaTrigger = useRef<HTMLButtonElement>(null);
  const greeted = useRef(false);
  /** Bumped when speech is interrupted, so a greeting in progress stops. */
  const greetingRun = useRef(0);
  const greetOnLaunch = useRef<((id: PersonaId) => void) | undefined>(undefined);
  const assistantName = PERSONAS[persona].name;
  /** Words of the spoken turn in progress, shown live in the message box. */
  const [liveTurn, setLiveTurn] = useState('');
  const speakingRef = useRef(false);
  const speechPlayer = useRef(new SpeechPlayer(playing => {
    // While the reply plays here and hands-free listening is on, a user who
    // talks over it interrupts it instead of being ignored.
    if (ALLOW_BARGE_IN && playing && speakingRef.current && voiceListeningRef.current) {
      voiceCapture.current.setBargeIn(() => interruptSpeakingRef.current());
    }
  }));
  const interruptSpeakingRef = useRef<() => void>(() => undefined);
  // Function declarations are hoisted: always call this render's interruptSpeaking.
  interruptSpeakingRef.current = interruptSpeaking;
  /** Settles when the current spoken reply has fully stopped. */
  const speechDone = useRef<Promise<void>>(Promise.resolve());
  const handleTurn = useRef<((text: string, audio: readonly Uint8Array[]) => void) | undefined>(undefined);
  /** Joins the phrases of one spoken request and waits until the speaker has finished. */
  // The turn ends sooner after a finished sentence and later after one that trails off ("aur…").
  const turn = useRef(new TurnCollector((text, audio) => handleTurn.current?.(text, audio), { pauseFor: turnPauseMs }));
  const dictationRef = useRef<'main' | 'pip' | undefined>(undefined);
  const pendingTranscriptions = useRef(new Set<Promise<unknown>>());
  /** Whether the request in progress was spoken (only spoken requests get spoken replies). */
  const currentVoiceRequest = useRef(false);
  const currentRequestPending = useRef(requestPending);
  currentRequestPending.current = requestPending;
  const activeChatRequestId = useRef<string | undefined>(undefined);
  const submitVoicePrompt = useRef<((value: string, speakResponse?: boolean) => Promise<void>) | undefined>(undefined);
  const messageList = useRef<HTMLDivElement>(null);
  /** False while the user has scrolled up to read; new text then does not pull the view down. */
  const followLatest = useRef(true);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const promptInput = useRef<HTMLTextAreaElement>(null);
  const topbar = useRef<HTMLElement>(null);
  const conversation = useRef<HTMLElement>(null);
  const orbitalHeaderRails = useRef<SVGSVGElement>(null);
  const shouldRestoreComposerFocus = useRef(false);
  const historyTrigger = useRef<HTMLButtonElement>(null);
  const activityHeading = useRef<HTMLHeadingElement>(null);
  /** Narrow windows show the activity panel as a drawer. */
  const [activityOpen, setActivityOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  /** The first-run introduction: shown until finished or skipped once (onboarding.json in user data). */
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>();
  useEffect(() => {
    window.vyomara.getOnboardingDone().then(done => setOnboardingOpen(!done)).catch(() => undefined);
  }, []);

  // Spec §11: a twin spoke first (already through the capped proactive gate in main).
  useEffect(() => window.vyomara.onProactive(message => {
    setMessages(current => [...current, { id: `proactive-${Date.now()}`, role: 'assistant', content: `**${message.title}**\n\n${message.text}`, proactive: true }]);
  }), []);

  useEffect(() => {
    if (saltanatOpen || modelsOpen) return;
    window.vyomara.getWorkMode().then(mode => setWorkModeLabel(mode.label)).catch(() => undefined);
  }, [saltanatOpen, modelsOpen]);

  // ⌘K / Ctrl+K opens the command palette from anywhere in the window.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(open => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const historyHeading = useRef<HTMLHeadingElement>(null);
  const fileOperationReview = useRef<HTMLElement>(null);
  const actionReview = useRef<HTMLElement>(null);
  const modelsTrigger = useRef<HTMLButtonElement>(null);
  const modelsHeading = useRef<HTMLHeadingElement>(null);
  const permissionsTrigger = useRef<HTMLButtonElement>(null);
  const memoriesTrigger = useRef<HTMLButtonElement>(null);
  const memoriesHeading = useRef<HTMLHeadingElement>(null);
  const identityTrigger = useRef<HTMLButtonElement>(null);
  const saltanatTrigger = useRef<HTMLButtonElement>(null);
  const saltanatHeading = useRef<HTMLHeadingElement>(null);
  const identityHeading = useRef<HTMLHeadingElement>(null);
  const permissionsHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let mounted = true;
    void window.vyomara.getProviderStatus().then(status => {
      if (mounted) setProvider(status);
    }).catch(() => {
      if (mounted) setProviderError('Assistant configuration could not be loaded.');
    });
    const unsubscribe = window.vyomara.onActivity(event => {
      const label = activityLabel(event);
      if (label) setActivity(current => [...current, label].slice(-12));
    });
    const unsubscribeFileOperations = window.vyomara.onFileOperationProposal(proposal => {
      setFileOperationProposals(current =>
        current.some(item => item.id === proposal.id) ? current : [...current, proposal]);
      requestAnimationFrame(() => fileOperationReview.current?.scrollIntoView({ block: 'nearest' }));
      askByVoice.current?.(
        approvalQuestion({ kind: 'file', operation: proposal.operation, path: proposal.path }),
        proposal.operation === 'delete' ? 'delete' : 'other',
      );
    });
    const unsubscribeActions = window.vyomara.onActionProposal(proposal => {
      setActionProposals(current =>
        current.some(item => item.id === proposal.id) ? current : [...current, proposal]);
      requestAnimationFrame(() => actionReview.current?.scrollIntoView({ block: 'nearest' }));
      askByVoice.current?.(approvalQuestion(proposal), 'other');
    });
    const unsubscribePip = window.vyomara.onPipCommand(command => handlePipCommand.current?.(command));
    const unsubscribePlan = window.vyomara.onPlan(update => {
      if (activeChatRequestId.current === update.requestId) setPlan(update.steps);
    });
    const unsubscribeToolActivity = window.vyomara.onToolActivity(activity => {
      if (activity.toolId === 'update_plan') return;
      if (activeChatRequestId.current !== activity.requestId) return;
      setToolActivities(current => {
        const index = current.findIndex(item => item.id === activity.id);
        if (index === -1) return [...current, activity].slice(-60);
        const next = [...current];
        next[index] = activity;
        return next;
      });
    });
    const unsubscribeSpeech = window.vyomara.onSpeechRecognition(event => {
      if (event.type === 'partial') setVoiceTranscript(event.transcript);
      if (event.type === 'model-progress' && event.total > 0) {
        setVoiceDownloadProgress(Math.min(100, Math.round(event.received / event.total * 100)));
      }
      if (event.type === 'model-ready') {
        setSpeechSetup(current => current ? { ...current, modelReady: true } : current);
        setVoiceDownloading(false);
        setVoiceDownloadProgress(undefined);
      }
      if (event.type === 'listening') {
        setVoiceStarting(false);
        setVoiceListening(true);
        voiceListeningRef.current = true;
        // Pressing the orb opens a conversation: everything said is for Vyom.
        voiceSession.current.setOpen(true);
        turn.current.reset();
        void playEarcon('start').then(() => startCapture.current?.());
      }
      if (event.type === 'stopped' || event.type === 'error') {
        const wasListening = voiceListeningRef.current;
        voiceListeningRef.current = false;
        voiceSession.current.setOpen(false);
        turn.current.reset();
        setVoiceTranscript('');
        setLiveTurn('');
        releaseCapture.current?.();
        if (wasListening) void playEarcon('end');
      }
      if (event.type === 'stopped') {
        setVoiceStarting(false);
        setVoiceListening(false);
      }
      if (event.type === 'error') {
        setVoiceStarting(false);
        setVoiceListening(false);
        setVoiceDownloading(false);
        setVoiceError(event.message);
      }
      if (event.type === 'command') handleHeard.current?.(event.transcript);
    });
    void window.vyomara.getPipEnabled().then(enabled => {
      if (mounted) setPipEnabledState(enabled);
    }).catch(() => undefined);
    void window.vyomara.getPersona().then(id => {
      if (!mounted) return;
      setPersonaState(id);
      // Opening on the welcome screen: the assistant introduces itself once per launch.
      setTimeout(() => greetOnLaunch.current?.(id), 700);
    }).catch(() => undefined);
    void window.vyomara.getSpeechSetupStatus().then(status => {
      if (!mounted) return;
      setSpeechSetup(status);
      if (status.listeningEnabled && status.modelReady && status.runtimeAvailable) {
        setVoiceStarting(true);
        void window.vyomara.setSpeechListening(true).then(setSpeechSetup).catch(error => {
          setVoiceStarting(false);
          setVoiceError(error instanceof Error ? error.message : 'Voice listening could not start.');
        });
      }
    }).catch(error => {
      if (mounted) setVoiceError(error instanceof Error ? error.message : 'Voice setup could not be loaded.');
    });
    return () => {
      mounted = false;
      unsubscribe();
      unsubscribeFileOperations();
      unsubscribeActions();
      unsubscribeToolActivity();
      unsubscribePlan();
      unsubscribePip();
      unsubscribeSpeech();
    };
  }, []);

  useEffect(() => {
    const list = messageList.current;
    if (!list || !followLatest.current) return;
    list.scrollTo({
      top: list.scrollHeight,
      behavior: requestPending || window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  }, [messages, requestPending]);

  // The twin's voice plays in this window, so the echo canceller hears it and
  // the user can interrupt by talking over it (barge-in).
  useEffect(() => {
    const stopPlay = window.vyomara.onAudioPlay(({ id, bytes }) => {
      speechPlayer.current.play(id, bytes, status => window.vyomara.audioDone(id, status));
    });
    const stopStop = window.vyomara.onAudioStop(({ id }) => speechPlayer.current.stop(id));
    return () => {
      stopPlay();
      stopStop();
      speechPlayer.current.stop();
    };
  }, []);

  // The main process reads voice replies aloud clause by clause while they are written.
  useEffect(() => {
    let finishLive: (() => void) | undefined;
    return window.vyomara.onLiveSpeech(({ speaking }) => {
      if (speaking) {
        // Do not record Vyom's own voice as a command.
        voiceCapture.current.setMuted(true);
        turn.current.reset();
        setLiveTurn('');
        setVoiceHearing(false);
        speakingRef.current = true;
        setVyomSpeaking(true);
        speechDone.current = new Promise<void>(resolve => { finishLive = resolve; });
        return;
      }
      if (!speakingRef.current) return;
      speakingRef.current = false;
      setVyomSpeaking(false);
      setVoiceTranscript('');
      void voiceSession.current.extend();
      finishLive?.();
      finishLive = undefined;
      setTimeout(() => {
        if (!speakingRef.current) voiceCapture.current.setMuted(false);
      }, SPEECH_TAIL_MS);
    });
  }, []);

  useEffect(() => window.vyomara.onChatText(({ requestId, text }) => {
    if (activeChatRequestId.current !== requestId) return;
    setMessages(current => {
      const existing = current.some(message => message.id === requestId);
      return existing
        ? current.map(message => message.id === requestId
          ? { ...message, content: message.content + text }
          : message)
        : [...current, { id: requestId, role: 'assistant', content: text }];
    });
  }), []);

  useEffect(() => {
    if (messages.length === 0) {
      setOrbRailGeometry(undefined);
      return;
    }

    const header = topbar.current;
    const conversationSection = conversation.current;
    const rails = orbitalHeaderRails.current;
    if (!header || !conversationSection || !rails) return;

    let frame = 0;
    const updateGeometry = (): void => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const bounds = rails.getBoundingClientRect();
        const conversationBounds = conversationSection.getBoundingClientRect();
        const width = bounds.width;
        const center = conversationBounds.left + conversationBounds.width / 2 - bounds.left;
        const span = Math.min(108, center - 8, width - center - 8);
        if (width <= 0 || span <= 0) return;

        const next = {
          width: Math.round(width * 100) / 100,
          center: Math.round(center * 100) / 100,
          span: Math.round(span * 100) / 100,
        };
        setOrbRailGeometry(current =>
          current?.width === next.width && current.center === next.center && current.span === next.span
            ? current
            : next,
        );
      });
    };

    const observer = new ResizeObserver(updateGeometry);
    observer.observe(header);
    observer.observe(conversationSection);
    window.addEventListener('resize', updateGeometry);
    updateGeometry();
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', updateGeometry);
    };
  }, [messages.length]);

  // An open conversation ends by itself after two quiet minutes, so the
  // microphone is not left hearing everything in the room.
  useEffect(() => {
    if (!voiceListening || voiceHearing || vyomSpeaking || requestPending) return;
    const timer = setTimeout(() => {
      if (voiceListeningRef.current && !speakingRef.current && !turn.current.active) void toggleVoiceListening();
    }, 120_000);
    return () => clearTimeout(timer);
  }, [voiceListening, voiceHearing, vyomSpeaking, requestPending, voiceTranscript]);

  useEffect(() => {
    const input = promptInput.current;
    if (!input) return;
    const maxHeight = Math.round(window.innerHeight * 0.28);
    input.style.height = '36px';
    const contentHeight = input.scrollHeight;
    input.style.height = `${Math.min(Math.max(contentHeight, 36), maxHeight)}px`;
    input.style.overflowY = contentHeight > maxHeight ? 'auto' : 'hidden';
  }, [prompt]);

  useEffect(() => {
    if (requestPending || !shouldRestoreComposerFocus.current) return;
    shouldRestoreComposerFocus.current = false;
    promptInput.current?.focus();
  }, [composerFocusRequest, requestPending]);

  useEffect(() => {
    if (historyOpen) historyHeading.current?.focus();
  }, [historyOpen]);

  useEffect(() => {
    if (modelsOpen) modelsHeading.current?.focus();
  }, [modelsOpen]);

  useEffect(() => {
    if (permissionsOpen) permissionsHeading.current?.focus();
  }, [permissionsOpen]);

  useEffect(() => {
    function handleEscape(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return;
      if (historyOpen) {
        setHistoryOpen(false);
        historyTrigger.current?.focus();
      }
      if (modelsOpen) {
        setModelsOpen(false);
        modelsTrigger.current?.focus();
      }
      if (permissionsOpen) {
        setPermissionsOpen(false);
        permissionsTrigger.current?.focus();
      }
      if (memoriesOpen) {
        setMemoriesOpen(false);
        memoriesTrigger.current?.focus();
      }
      if (identityOpen) {
        setIdentityOpen(false);
        identityTrigger.current?.focus();
      }
    }

    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [historyOpen, modelsOpen, permissionsOpen, memoriesOpen, identityOpen, saltanatOpen]);

  async function addAttachments(files: readonly File[]): Promise<void> {
    const room = MAX_ATTACHMENTS - attachments.length;
    if (room <= 0) {
      setRequestError(`Up to ${MAX_ATTACHMENTS} pictures can be attached to one message.`);
      return;
    }
    try {
      const added = await Promise.all(files.slice(0, room).map(readImage));
      setAttachments(current => [...current, ...added].slice(0, MAX_ATTACHMENTS));
      setRequestError(undefined);
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'The picture could not be attached.');
    }
  }

  async function submitPrompt(value: string, speakResponse = false, options: { readonly planOnly?: boolean; readonly images?: readonly Attachment[]; readonly sessionId?: string; readonly queued?: DesktopQueuedFarmaan } = {}): Promise<void> {
    const sentImages = options.images ?? [];
    const trimmed = value.trim() || (sentImages.length > 0 ? 'Look at the attached picture.' : '');
    if (!trimmed) return;
    // ADR-0040: while a farmaan runs (or others wait), a new one joins the line instead of being dropped.
    if (!options.queued && (requestPending || farmaanLine.waiting.length > 0)) {
      if (sentImages.length > 0 || isUndoRequest(trimmed)) {
        setRequestError('Pehle chal raha kaam khatam hone dijiye; tasveer aur undo line mein nahi lagte.');
        return;
      }
      const error = await farmaanLine.add({
        prompt: trimmed,
        ...(speakResponse ? { voice: true } : {}),
        ...(options.planOnly ? { planOnly: true } : {}),
        ...(incognito ? { incognito: true } : {}),
      });
      if (error) setRequestError(error);
      else {
        setPrompt('');
        setRequestError(undefined);
      }
      return;
    }
    const planOnly = options.planOnly === true;
    const targetSession = options.sessionId ?? sessionId;
    // A farmaan from the line starts on its own: the owner's draft in the box stays.
    if (!options.queued) {
      setPrompt('');
      setAttachments([]);
      if (planOnly) setPlanMode(false);
    }
    setRequestError(undefined);
    // Sending a message returns to the latest reply.
    followLatest.current = true;
    setShowJumpToLatest(false);
    setMessages(current => [...current, {
      id: Date.now(),
      role: 'user',
      content: planOnly ? `${trimmed}\n\n(Plan first)` : trimmed,
      ...(sentImages.length > 0 ? { images: sentImages.map(image => image.dataUrl) } : {}),
    }]);

    // "undo karo": the app puts back the last changes itself; the model is not asked.
    if (isUndoRequest(trimmed)) {
      await undoLastChange(speakResponse);
      return;
    }

    setRequestPending(true);
    setSentPrompt(trimmed);
    setFarmaan({ text: trimmed, startedAt: Date.now() });
    currentVoiceRequest.current = speakResponse;
    setToolActivities([]);
    setPlan([]);
    const requestId = crypto.randomUUID();
    activeChatRequestId.current = requestId;
    try {
      const result = await window.vyomara.sendMessage({
        prompt: trimmed,
        requestId,
        ...(targetSession ? { sessionId: targetSession } : {}),
        ...(speakResponse ? { voice: true } : {}),
        ...(planOnly ? { planOnly: true } : {}),
        ...(incognito ? { incognito: true } : {}),
        ...(sentImages.length > 0 ? { images: sentImages.map(image => image.base64) } : {}),
        ...(options.queued ? { queuedTaskId: options.queued.id } : {}),
      });
      setSessionId(result.sessionId);
      // "Vyomara, …": the twin called by name answered; show them, quietly (main already made them active).
      if (result.answeredBy && result.answeredBy !== personaRef.current) {
        personaRef.current = result.answeredBy;
        setPersonaState(result.answeredBy);
      }
      setMessages(current => current.some(message => message.id === requestId)
        ? current.map(message => message.id === requestId
          ? { ...message, content: result.response, ...(planOnly ? { plan: true } : {}) }
          : message)
        : [...current, {
          id: requestId,
          role: 'assistant',
          content: result.response,
          ...(planOnly ? { plan: true } : {}),
        }]);
      // Voice replies were already read aloud while they were written (live speech).
      if (speakResponse && !result.spokenLive) speak(speechText(result.response));
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : 'Request failed safely. No success is implied.';
      setRequestError(message);
      setMessages(current => current.some(item => item.id === requestId)
        ? current.map(item => item.id === requestId
          ? { ...item, content: message, failed: true }
          : item)
        : [...current, {
          id: requestId,
          role: 'assistant',
          content: message,
          failed: true,
        }]);
      setFileOperationProposals([]);
      setFileOperationConfirmations({});
    } finally {
      if (activeChatRequestId.current === requestId) activeChatRequestId.current = undefined;
      setActionProposals([]);
      setActionPendingId(undefined);
      setRequestPending(false);
      setSentPrompt(undefined);
      setFarmaan(current => (current ? { ...current, endedAt: Date.now() } : current));
      void refreshUndoStatus();
    }

  }

  submitVoicePrompt.current = submitPrompt;

  // Keep refs in sync for listeners registered once at mount.
  voiceListeningRef.current = voiceListening;
  pendingFileProposals.current = fileOperationProposals;
  pendingActionProposals.current = actionProposals;

  handleHeard.current = transcript => {
    setVoiceTranscript(transcript);
    handleVoiceCommand.current?.(transcript);
  };

  /** Send a recorded phrase to the dictation box in use, or treat it as a hands-free command. */
  function routePhrase(wav: Uint8Array): void {
    const target = dictationRef.current;
    // In conversation, phrases are collected into one turn (see handleTurn).
    const fillTurn = target ? undefined : turn.current.addPhrase(wav);
    if (!target && !turn.current.text) setVoiceTranscript('…');
    const job = window.vyomara.transcribeSpeech(wav)
      .then(text => {
        const heard = text && !isLikelyNoise(text) ? text : undefined;
        // "bas" ends the conversation at once, even if room noise follows it.
        if (fillTurn && heard && voiceSession.current.open && !voiceSession.current.awaitingApproval &&
          !currentRequestPending.current && isGoodbye(heard)) {
          turn.current.reset();
          handleHeard.current?.(heard);
          return;
        }
        if (fillTurn) {
          fillTurn(heard);
          setVoiceTranscript(turn.current.text);
          setLiveTurn(turn.current.text);
          return;
        }
        if (!heard) return;
        if (target === 'main') setPrompt(current => appendVoiceDraft(current.trimEnd(), heard));
        else if (target === 'pip') setPipDraft(current => ({ text: appendVoiceDraft(current.text, heard), seq: current.seq + 1 }));
      })
      .catch(error => {
        fillTurn?.(undefined);
        setVoiceError(error instanceof Error ? error.message : 'The phrase could not be transcribed.');
      })
      .finally(() => pendingTranscriptions.current.delete(job));
    pendingTranscriptions.current.add(job);
  }

  /** The speaker finished a turn in conversation: decide what it means. */
  handleTurn.current = (text, audio) => {
    setLiveTurn('');
    setVoiceTranscript(text);
    // A turn spoken in several pieces is transcribed again as one recording:
    // whisper hears the whole sentence, which fixes words cut at the pauses.
    const whole = audio.length > 1 ? joinWavs(audio, 16_000, 200, MAX_TURN_WAV_BYTES) : undefined;
    if (!whole) {
      handleHeard.current?.(text);
      return;
    }
    void window.vyomara.transcribeSpeech(whole)
      .then(full => (full && !isLikelyNoise(full) ? full : text), () => text)
      .then(final => {
        setVoiceTranscript(final);
        handleHeard.current?.(final);
      });
  };

  startCapture.current = () => voiceCapture.current.start({
    onSpeech: speaking => {
      setVoiceHearing(speaking);
      if (dictationRef.current) return;
      if (speaking) turn.current.speechStarted();
      else turn.current.speechEnded();
    },
    onPhrase: routePhrase,
    onError: message => setVoiceError(message),
  });

  releaseCapture.current = () => {
    if (voiceListeningRef.current || dictationRef.current) return;
    voiceCapture.current.stop();
    setVoiceHearing(false);
  };

  /** Tap-to-dictate: record into a message box until tapped again. Never sends by itself. */
  async function startDictation(target: 'main' | 'pip'): Promise<void> {
    if (dictationRef.current) return;
    if (!speechSetup?.modelReady || !speechSetup.runtimeAvailable) {
      setVoiceError('Set up voice first: Models panel → Voice.');
      return;
    }
    setVoiceError(undefined);
    dictationRef.current = target;
    setDictation(target);
    if (target === 'pip') setPipDraft(current => ({ text: '', seq: current.seq + 1 }));
    voiceCapture.current.setMuted(false);
    try {
      await window.vyomara.setDictation(true);
      await startCapture.current?.();
    } catch (error) {
      dictationRef.current = undefined;
      setDictation(undefined);
      releaseCapture.current?.();
      setVoiceError(error instanceof Error ? error.message : 'Dictation could not start.');
    }
  }

  async function stopDictation(): Promise<void> {
    const target = dictationRef.current;
    if (!target) return;
    setDictation(undefined);
    // The last ~0.4 s of speech is still in the microphone pipeline when people
    // tap stop right after speaking; keep recording briefly so it is not cut off.
    await new Promise(resolve => setTimeout(resolve, 450));
    const rest = voiceCapture.current.flush();
    if (rest) routePhrase(rest);
    dictationRef.current = undefined;
    setVoiceHearing(false);
    releaseCapture.current?.();
    await Promise.allSettled([...pendingTranscriptions.current]);
    await window.vyomara.setDictation(false).catch(() => undefined);
    if (!voiceListeningRef.current) promptInput.current?.focus();
  }

  function speak(text: string): Promise<void> {
    if (!text) return Promise.resolve();
    // Do not record Vyom's own voice as a command.
    voiceCapture.current.setMuted(true);
    turn.current.reset();
    setLiveTurn('');
    setVoiceHearing(false);
    speakingRef.current = true;
    setVyomSpeaking(true);
    const done = window.vyomara.speakText(text)
      .then(() => voiceSession.current.extend())
      .catch(error => {
        // Interrupted on purpose (orb pressed) is not an error.
        if (speakingRef.current) setSpeechError(error instanceof Error ? error.message : 'Local speech output failed.');
      })
      .finally(() => {
        speakingRef.current = false;
        setVyomSpeaking(false);
        setVoiceTranscript('');
        setTimeout(() => {
          if (!speakingRef.current) voiceCapture.current.setMuted(false);
        }, SPEECH_TAIL_MS);
      });
    speechDone.current = done;
    return done;
  }

  /** Stop Vyom mid-sentence and listen again (the orb was pressed, or the user talked over it). */
  function interruptSpeaking(): void {
    speechPlayer.current.stop();
    greetingRun.current += 1;
    speakingRef.current = false;
    setVyomSpeaking(false);
    void window.vyomara.stopSpeaking().catch(() => undefined);
    voiceCapture.current.setMuted(false);
  }

  /** A quiet tone; the microphone ignores it so it is not taken as speech. */
  function cue(kind: 'sent'): void {
    voiceCapture.current.setMuted(true);
    void playEarcon(kind).then(() => {
      if (!speakingRef.current) voiceCapture.current.setMuted(false);
    });
  }

  askByVoice.current = (question, kind) => {
    // Typed requests get answers on screen only.
    if (!voiceListeningRef.current || !currentVoiceRequest.current) return;
    lastVoiceQuestion.current = question;
    voiceSession.current.awaitApproval(kind);
    speak(question);
  };

  async function answerByVoice(approve: boolean): Promise<void> {
    voiceSession.current.clearApproval();
    const file = pendingFileProposals.current[0];
    if (file) {
      setFileOperationProposals(current => current.filter(item => item.id !== file.id));
      try {
        if (approve) await window.vyomara.approveFileOperation(file.id, file.operation === 'delete' ? 'DELETE' : undefined);
        else await window.vyomara.rejectFileOperation(file.id);
      } catch (error) {
        setRequestError(error instanceof Error ? error.message : 'The reviewed file operation failed safely.');
      }
      return;
    }
    const action = pendingActionProposals.current[0];
    if (action) await decideAction(action, approve);
  }

  handleVoiceCommand.current = transcript => {
    const decision = voiceSession.current.decide(transcript, currentRequestPending.current);
    switch (decision.type) {
      case 'greet':
        // "Vyomara?" while Vyom is selected: Vyomara answers.
        void switchTwinQuietly(decision.twin).then(() => speak('Haan, boliye.'));
        break;
      case 'submit':
        cue('sent');
        void switchTwinQuietly(decision.twin).then(() => submitPrompt(decision.text, true));
        break;
      case 'queue':
        cue('sent');
        void farmaanLine.add({ prompt: decision.text, voice: true }).then(error => { if (error) setVoiceError(error); });
        break;
      case 'end':
        void speak('Theek hai. Jab zarurat ho, orb dabaiye.').then(() => {
          if (voiceListeningRef.current) void toggleVoiceListening();
        });
        break;
      case 'cancel':
        void cancel();
        speak('Theek hai, rok diya.');
        break;
      case 'answer':
        void answerByVoice(decision.approve);
        break;
      case 'reask':
        speak(`${lastVoiceQuestion.current} Haan ya na boliye.`);
        break;
      default:
        break;
    }
  };

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (dictationRef.current) await stopDictation();
    const trimmed = prompt.trim() || (attachments.length > 0 ? 'picture' : '');
    const restoreFocus = Boolean(trimmed);
    shouldRestoreComposerFocus.current = restoreFocus;
    setComposerFocusRequest(current => current + 1);
    await submitPrompt(prompt, false, { planOnly: planMode, images: attachments });
    if (restoreFocus) {
      shouldRestoreComposerFocus.current = false;
      window.requestAnimationFrame(() => promptInput.current?.focus());
    }
  }

  async function downloadVoiceModel(): Promise<void> {
    if (voiceDownloading || voiceListening) return;
    setVoiceDownloading(true);
    setVoiceDownloadProgress(0);
    setVoiceError(undefined);
    try {
      await window.vyomara.downloadSpeechModel();
      const status = await window.vyomara.getSpeechSetupStatus();
      setSpeechSetup(status);
      setVoiceStarting(true);
      setSpeechSetup(await window.vyomara.setSpeechListening(true));
    } catch (error) {
      setVoiceDownloading(false);
      setVoiceStarting(false);
      setVoiceError(error instanceof Error ? error.message : 'The offline speech model could not be installed.');
    }
  }

  async function toggleVoiceListening(): Promise<void> {
    // While Vyom is talking, the orb means "stop talking, I want to speak".
    if (speakingRef.current) {
      interruptSpeaking();
      // In a conversation the orb only interrupts; otherwise it also starts listening.
      if (voiceListeningRef.current) return;
    }
    if (!speechSetup || voiceStarting) return;
    setVoiceError(undefined);
    setVoiceTranscript('');
    if (!voiceListening && !speechSetup.modelReady) return;
    setVoiceStarting(true);
    try {
      const status = await window.vyomara.setSpeechListening(!voiceListening);
      setSpeechSetup(status);
      if (!status.listeningEnabled) {
        setVoiceStarting(false);
        setVoiceListening(false);
      }
    } catch (error) {
      setVoiceStarting(false);
      setVoiceError(error instanceof Error ? error.message : 'Voice listening could not be changed.');
    }
  }

  function toggleComposerDictation(): void {
    if (dictationRef.current) void stopDictation();
    else void startDictation('main');
  }

  async function changePipEnabled(enabled: boolean): Promise<void> {
    setPipEnabledState(enabled);
    try {
      setPipEnabledState(await window.vyomara.setPipEnabled(enabled));
    } catch {
      setPipEnabledState(!enabled);
    }
  }

  async function refreshUndoStatus(): Promise<void> {
    try {
      setUndoStatus(await window.vyomara.getUndoStatus());
    } catch {
      setUndoStatus({ available: false, paths: [] });
    }
  }

  /** Put back the last request's file changes and say what happened. */
  async function undoLastChange(speakResponse = false): Promise<void> {
    if (undoing || requestPending) return;
    setUndoing(true);
    const name = (path: string): string => path.split('/').at(-1) ?? path;
    let reply: string;
    let spoken: string;
    try {
      const result = await window.vyomara.undoLastChange();
      if (result.restored.length === 0 && result.skipped.length === 0) {
        reply = 'There are no changes to undo.';
        spoken = 'Wapas karne ke liye koi badlaav nahi hai.';
      } else {
        const lines = [
          ...(result.restored.length > 0 ? [`↶ Undid the last changes: ${result.restored.map(path => `\`${name(path)}\``).join(', ')}.`] : []),
          ...(result.movedToTrash.length > 0 ? [`New files ${assistantName} had created are in the Trash: ${result.movedToTrash.map(path => `\`${name(path)}\``).join(', ')}.`] : []),
          ...result.skipped.map(item => `- Left \`${name(item.path)}\` alone: ${item.reason}.`),
        ];
        reply = lines.join('\n\n');
        spoken = result.restored.length > 0
          ? `Theek hai, pichhle badlaav wapas kar diye.${result.skipped.length > 0 ? ' Kuch files nahi badli, screen par dekhiye.' : ''}`
          : 'Ye files baad mein badli gayi thi, isliye wapas nahi ki. Screen par dekhiye.';
      }
    } catch (error) {
      reply = error instanceof Error ? error.message : 'The changes could not be undone.';
      spoken = 'Badlaav wapas nahi ho paaye.';
    } finally {
      setUndoing(false);
    }
    setMessages(current => [...current, { id: `undo-${Date.now()}`, role: 'assistant', content: reply }]);
    if (speakResponse) void speak(spoken);
    void refreshUndoStatus();
  }

  /** Switch between Vyom and Vyomara; the new assistant greets in its own voice. */
  /** The user called the other twin by name: switch to them without the greeting. */
  async function switchTwinQuietly(id: PersonaId | undefined): Promise<void> {
    if (id === undefined || id === personaRef.current || personaSaving || currentRequestPending.current) return;
    try {
      const saved = await window.vyomara.setPersona(id);
      personaRef.current = saved;
      setPersonaState(saved);
    } catch {
      // Keep the current twin; the request still goes through.
    }
  }

  async function choosePersona(id: PersonaId): Promise<void> {
    if (id === persona || personaSaving || requestPending) return;
    setPersonaSaving(true);
    try {
      const saved = await window.vyomara.setPersona(id);
      setPersonaState(saved);
      // Stop the previous assistant's voice fully before the new one speaks.
      if (speakingRef.current) {
        interruptSpeaking();
        await speechDone.current;
      }
      greeted.current = true;
      void speakGreeting(saved);
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'The assistant could not be changed.');
    } finally {
      setPersonaSaving(false);
    }
  }

  greetOnLaunch.current = id => {
    // On the first run the twins introduce themselves in the onboarding instead (and until that is known, stay quiet).
    if (greeted.current || messages.length > 0 || speakingRef.current || onboardingOpen !== false) return;
    greeted.current = true;
    void speakGreeting(id);
  };

  /** The introduction, then the brand chime; pressing the orb (an interruption) skips the chime. */
  async function speakGreeting(id: PersonaId): Promise<void> {
    const run = ++greetingRun.current;
    await speak(PERSONAS[id].greeting);
    if (run !== greetingRun.current) return;
    voiceCapture.current.setMuted(true);
    await playEarcon('brand');
    if (!speakingRef.current) voiceCapture.current.setMuted(false);
  }

  // The assistant menu closes on Escape or a click elsewhere.
  useEffect(() => {
    if (!personaMenuOpen) return;
    const onPointer = (event: MouseEvent): void => {
      if (!personaPicker.current?.contains(event.target as Node)) setPersonaMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setPersonaMenuOpen(false);
      personaTrigger.current?.focus();
    };
    document.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [personaMenuOpen]);

  async function cancel(): Promise<void> {
    await window.vyomara.cancelRequest();
  }

  function closePanel(): void {
    setHistoryOpen(false);
    historyTrigger.current?.focus();
  }

  function startNewChat(): void {
    if (requestPending) return;
    setSessionId(undefined);
    setIncognito(false);
    setMessages([]);
    setPrompt('');
    setActivity([]);
    setRequestError(undefined);
    setFileOperationProposals([]);
    setActionProposals([]);
    setToolActivities([]);
    setPlan([]);
    setFileOperationConfirmations({});
    setActionPendingId(undefined);
    setHistoryOpen(false);
  }

  async function approveFileOperation(proposal: DesktopFileOperationProposal): Promise<void> {
    if (
      fileOperationActionPending ||
      (proposal.operation === 'delete' && fileOperationConfirmations[proposal.id] !== 'DELETE')
    ) return;
    setFileOperationActionPending(proposal.id);
    setRequestError(undefined);
    try {
      await window.vyomara.approveFileOperation(
        proposal.id,
        proposal.operation === 'delete' ? fileOperationConfirmations[proposal.id] : undefined,
      );
      setFileOperationProposals(current => current.filter(item => item.id !== proposal.id));
      setFileOperationConfirmations(current => {
        const next = { ...current };
        delete next[proposal.id];
        return next;
      });
    } catch (error) {
      setFileOperationProposals(current => current.filter(item => item.id !== proposal.id));
      setRequestError(error instanceof Error ? error.message : 'The reviewed file operation failed safely.');
    } finally {
      setFileOperationActionPending(undefined);
    }
  }

  /** Approve this change and the rest of the task's edits (deletions still ask). */
  async function approveAllFileOperations(proposal: DesktopFileOperationProposal): Promise<void> {
    if (fileOperationActionPending || proposal.operation === 'delete') return;
    setFileOperationActionPending(proposal.id);
    setRequestError(undefined);
    try {
      await window.vyomara.approveAllFileOperations(proposal.id);
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'The reviewed file operation failed safely.');
    } finally {
      // Every edit waiting now was applied with it; only deletions keep their cards.
      setFileOperationProposals(current => current.filter(item => item.operation === 'delete'));
      setFileOperationActionPending(undefined);
    }
  }

  async function rejectFileOperation(proposal: DesktopFileOperationProposal): Promise<void> {
    if (fileOperationActionPending) return;
    setFileOperationActionPending(proposal.id);
    try {
      await window.vyomara.rejectFileOperation(proposal.id);
      setFileOperationProposals(current => current.filter(item => item.id !== proposal.id));
      setFileOperationConfirmations(current => {
        const next = { ...current };
        delete next[proposal.id];
        return next;
      });
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'The file review could not be dismissed.');
    } finally {
      setFileOperationActionPending(undefined);
    }
  }

  async function decideAction(proposal: DesktopActionProposal, approve: boolean, always = false): Promise<void> {
    if (actionPendingId) return;
    setActionPendingId(proposal.id);
    setRequestError(undefined);
    try {
      if (approve) await window.vyomara.approveAction(proposal.id, always);
      else await window.vyomara.rejectAction(proposal.id);
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'The approval could not be recorded.');
    } finally {
      setActionProposals(current => current.filter(item => item.id !== proposal.id));
      setActionPendingId(undefined);
    }
  }

  async function toggleModels(): Promise<void> {
    if (modelsOpen) {
      setModelsOpen(false);
      return;
    }
    setHistoryOpen(false);
    setPermissionsOpen(false);
    setMemoriesOpen(false);
    setIdentityOpen(false);
    setSaltanatOpen(false);
    setModelsOpen(true);
  }

  function togglePermissions(): void {
    if (permissionsOpen) {
      setPermissionsOpen(false);
      return;
    }
    setHistoryOpen(false);
    setModelsOpen(false);
    setMemoriesOpen(false);
    setIdentityOpen(false);
    setSaltanatOpen(false);
    setPermissionsOpen(true);
  }

  function toggleMemories(): void {
    if (memoriesOpen) {
      setMemoriesOpen(false);
      return;
    }
    setHistoryOpen(false);
    setModelsOpen(false);
    setPermissionsOpen(false);
    setIdentityOpen(false);
    setSaltanatOpen(false);
    setMemoriesOpen(true);
  }

  function toggleIdentity(): void {
    if (identityOpen) {
      setIdentityOpen(false);
      return;
    }
    setHistoryOpen(false);
    setModelsOpen(false);
    setPermissionsOpen(false);
    setMemoriesOpen(false);
    setSaltanatOpen(false);
    setIdentityOpen(true);
  }

  function toggleSaltanat(): void {
    if (saltanatOpen) {
      setSaltanatOpen(false);
      return;
    }
    setHistoryOpen(false);
    setModelsOpen(false);
    setPermissionsOpen(false);
    setMemoriesOpen(false);
    setIdentityOpen(false);
    setSaltanatOpen(true);
  }

  async function toggleHistory(): Promise<void> {
    if (historyOpen) {
      setHistoryOpen(false);
      return;
    }

    setModelsOpen(false);
    setPermissionsOpen(false);
    setMemoriesOpen(false);
    setIdentityOpen(false);
    setSaltanatOpen(false);
    setHistoryOpen(true);
    setHistoryLoading(true);
    setHistoryError(undefined);
    setHistoryNotice(undefined);
    try {
      setSessions(await window.vyomara.listSessions());
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'Saved sessions could not be loaded.');
    } finally {
      setHistoryLoading(false);
    }
  }

  async function openSession(id: string): Promise<void> {
    setHistoryLoading(true);
    setHistoryError(undefined);
    try {
      const saved = await window.vyomara.loadSession(id);
      setSessionId(saved.sessionId);
      setIncognito(false);
      setMessages(saved.messages.map((message, index) => ({
        id: index,
        role: message.role,
        content: message.content,
      })));
      setActivity([]);
      setRequestError(undefined);
      setHistoryOpen(false);
      // Ready to continue: the next message is added to this same conversation.
      requestAnimationFrame(() => promptInput.current?.focus());
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'The saved session could not be opened.');
    } finally {
      setHistoryLoading(false);
    }
  }

  /** Continue a task an earlier run left unfinished: reopen its conversation and pick it up again. */
  async function continueTask(task: DesktopUnfinishedTask): Promise<void> {
    if (requestPending) return;
    if (task.sessionId) await openSession(task.sessionId);
    await submitPrompt(continuePrompt(task), false, task.sessionId ? { sessionId: task.sessionId } : {});
  }

  /** Delete conversations after the in-place confirmation (two clicks, no typing). */
  async function deleteSessions(ids: readonly string[]): Promise<void> {
    if (ids.length === 0 || historyLoading || requestPending) return;
    setHistoryLoading(true);
    setHistoryError(undefined);
    setHistoryNotice(undefined);
    try {
      for (const id of ids) await window.vyomara.deleteSession(id, 'DELETE');
      setSessions(await window.vyomara.listSessions());
      if (sessionId !== undefined && ids.includes(sessionId)) {
        setSessionId(undefined);
        setIncognito(false);
        setMessages([]);
        setActivity([]);
        setRequestError(undefined);
      }
      setHistoryNotice(ids.length === 1 ? 'Conversation deleted.' : `${ids.length} conversations deleted.`);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'The conversation could not be deleted.');
    } finally {
      setHistoryLoading(false);
    }
  }

  const providerTitle = provider
    ? provider.provider === 'ollama'
      ? `Local Ollama · ${provider.model}`
      : 'Deterministic placeholder'
    : 'Loading provider…';
  // Spec §5.2: the header shows a health dot and the mode; model details are in the tooltip and Saltanat.
  const headerStatus = providerError
    ? 'Engine problem'
    : provider?.provider === 'placeholder'
      ? 'Placeholder · no model'
      : workModeLabel ?? 'Voice + work';
  const taskIsRunning = requestPending;
  const runningActivity = [...toolActivities].reverse().find(item => item.status === 'running');
  const currentTaskState = requestPending
    ? actionProposals.length + fileOperationProposals.length > 0
      ? 'Waiting for your approval'
      : runningActivity?.label ?? 'Thinking…'
    : 'No task running';
  const currentTaskDetail = taskIsRunning
    ? `${toolActivities.length} step${toolActivities.length === 1 ? '' : 's'} so far. Stop cancels the task safely.`
    : 'When a task starts, every step it takes appears here.';
  const pendingApprovals = fileOperationProposals.length + actionProposals.length;
  const voiceOrbAction = speechSetup?.modelReady ? toggleVoiceListening : downloadVoiceModel;
  /** The twin lit on the stage: called by name in the request, voice turn or draft, else the active twin. */
  const stageTwin = litTwin(persona, { ...(sentPrompt ? { sent: sentPrompt } : {}), ...(liveTurn ? { heard: liveTurn } : {}), ...(prompt ? { draft: prompt } : {}) });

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
    { id: 'open-saltanat', group: 'Open', label: 'Saltanat', keywords: 'engines settings privacy ollama memory breakers mode', run: () => { if (!saltanatOpen) toggleSaltanat(); } },
    { id: 'open-memory', group: 'Open', label: 'Yaad-khana', keywords: 'memories memory yaad remember', run: () => { if (!memoriesOpen) toggleMemories(); } },
    { id: 'open-identity', group: 'Open', label: 'Pehchaan', keywords: 'identity cards character', run: () => { if (!identityOpen) toggleIdentity(); } },
    { id: 'open-history', group: 'Open', label: 'History', keywords: 'itihaas conversations sessions', run: () => { if (!historyOpen) void toggleHistory(); } },
    { id: 'open-activity', group: 'Open', label: 'Bahi-khata', keywords: 'tasks activity ledger budget desks farmaan', run: () => setActivityOpen(true) },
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

  // Commands from the mini window (PiP) act exactly like the main window's buttons.
  handlePipCommand.current = command => {
    switch (command.type) {
      case 'toggle-listening':
        if (speechSetup?.modelReady) void toggleVoiceListening();
        break;
      case 'stop':
        void cancel();
        break;
      case 'dictation':
        if (command.recording) void startDictation('pip');
        else if (dictationRef.current === 'pip') void stopDictation();
        break;
      case 'submit':
        if (dictationRef.current === 'pip') void stopDictation();
        void submitPrompt(command.text);
        break;
      case 'approve':
      case 'reject': {
        const approve = command.type === 'approve';
        voiceSession.current.clearApproval();
        const file = fileOperationProposals.find(item => item.id === command.id);
        if (file) {
          if (file.operation === 'delete') return; // needs the typed DELETE in this window
          void (approve ? approveFileOperation(file) : rejectFileOperation(file));
          return;
        }
        const action = actionProposals.find(item => item.id === command.id);
        if (action) void decideAction(action, approve);
        break;
      }
      default:
        break;
    }
  };

  const lastReply = [...messages].reverse().find(message => message.role === 'assistant' && !message.failed)?.content;
  const pipFile = fileOperationProposals[0];
  const pipAction = actionProposals[0];
  const pipState: DesktopPipState = {
    listening: voiceListening,
    voiceReady: speechSetup?.modelReady === true && speechSetup.runtimeAvailable,
    busy: requestPending,
    speaking: vyomSpeaking,
    assistantName,
    status: pipFile || pipAction
      ? 'Waiting for your answer'
      : vyomSpeaking
        ? `${assistantName} is speaking · tap the orb to interrupt`
      : requestPending
        ? runningActivity ? `${runningActivity.label}…` : 'Thinking…'
        : dictation === 'pip'
          ? 'Recording… tap ■ to stop'
        : voiceStarting
          ? 'Starting microphone…'
          : voiceHearing
            ? 'Listening…'
            : voiceListening
            ? 'Listening… speak when ready'
            : speechSetup?.modelReady ? 'Listening off · ⌥Space to talk' : 'Voice not set up',
    dictation: { recording: dictation === 'pip', text: pipDraft.text, seq: pipDraft.seq },
    ...(voiceTranscript && dictation !== 'pip' ? { heard: voiceTranscript } : {}),
    ...(lastReply ? { reply: speechText(lastReply, 160) } : {}),
    ...(plan.length > 0 ? { plan: { done: plan.filter(step => step.status === 'done').length, total: plan.length } } : {}),
    ...(pipFile
      ? { approval: { id: pipFile.id, question: approvalQuestion({ kind: 'file', operation: pipFile.operation, path: pipFile.path }), needsMainWindow: pipFile.operation === 'delete' } }
      : pipAction
        ? { approval: { id: pipAction.id, question: approvalQuestion(pipAction), needsMainWindow: false } }
        : {}),
  };
  const pipStateJson = JSON.stringify(pipState);
  useEffect(() => {
    window.vyomara.publishPipState(JSON.parse(pipStateJson) as DesktopPipState);
  }, [pipStateJson]);
  const voiceOrbLabel = vyomSpeaking && voiceListening
    ? `Interrupt ${assistantName}`
    : voiceListening
    ? 'End the conversation'
    : speechSetup?.modelReady
      ? `Talk to ${assistantName}`
      : 'Download offline voice model and start listening';
  // The message box shows what voice is doing: no separate status lines.
  const inConversation = voiceListening && dictation !== 'main';
  const composerMood = dictation === 'main'
    ? 'recording'
    : inConversation
      ? vyomSpeaking ? 'speaking' : 'listening'
      : undefined;
  const composerPlaceholder = dictation === 'main'
    ? voiceHearing ? 'Recording… tap ■ to stop' : 'Recording… speak, then tap ■ to stop'
    : voiceStarting
      ? 'Starting the microphone…'
      : inConversation
        ? liveTurn || (vyomSpeaking
          ? `${assistantName} is speaking… tap the orb to interrupt`
          : requestPending
            ? 'Working on it… say “stop” to cancel'
            : voiceHearing
              ? 'Listening…'
              : 'Listening… speak whenever you’re ready')
        : requestPending ? 'Agla farmaan likhiye, line mein lagega…' : `Message ${assistantName}…`;
  const voiceOrbDisabled = !speechSetup?.runtimeAvailable || voiceStarting || voiceDownloading;
  const voiceOrbTitle = speechSetup?.runtimeAvailable === false
    ? 'Install whisper.cpp to enable offline voice'
    : voiceOrbLabel;

  return (
    <main className={`app-shell${messages.length > 0 ? ' app-shell-chat-active' : ' app-shell-welcome'}`}>
      <header className="topbar" ref={topbar}>
        <a className="brand topbar-brand" href="#" aria-label="Vyomara home">
          <span className="brand-mark"><BrandMark active={requestPending || voiceListening || vyomSpeaking} /></span>
          <span className="topbar-brand-copy">
            <img className="topbar-wordmark" src={vyomaraWordmark} alt="Vyomara" />
            <small>AI Twins. One Orbit. Your Control.</small>
          </span>
        </a>
        {messages.length > 0 && (
          <svg
            ref={orbitalHeaderRails}
            className={`orbital-header-rails${orbRailGeometry ? '' : ' orbital-header-rails-pending'}`}
            viewBox={`0 0 ${orbRailGeometry?.width ?? 1000} 40`}
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="orbital-header-gradient">
                <stop offset="0%" stopColor="#278bff" stopOpacity=".78" />
                <stop offset="50%" stopColor="#6476ff" stopOpacity=".52" />
                <stop offset="100%" stopColor="#b84aff" stopOpacity=".78" />
              </linearGradient>
            </defs>
            {orbRailGeometry && (
              <path
                className="orbital-header-rail"
                d={`M0 5 H${orbRailGeometry.center - orbRailGeometry.span} C${orbRailGeometry.center - orbRailGeometry.span / 2} 5 ${orbRailGeometry.center - orbRailGeometry.span / 2} 32 ${orbRailGeometry.center} 32 C${orbRailGeometry.center + orbRailGeometry.span / 2} 32 ${orbRailGeometry.center + orbRailGeometry.span / 2} 5 ${orbRailGeometry.center + orbRailGeometry.span} 5 H${orbRailGeometry.width}`}
              />
            )}
          </svg>
        )}
        {messages.length > 0 && (
          <div className="topbar-orbit">
            <VoiceOrb
              listening={voiceListening || vyomSpeaking}
              pressed={voiceListening || voiceStarting}
              disabled={voiceOrbDisabled}
              label={voiceOrbLabel}
              title={voiceOrbTitle}
              compact
              twin={persona}
              onActivate={() => void voiceOrbAction()}
            />
          </div>
        )}
        <button
          ref={modelsTrigger}
          className="provider-status provider-status-button"
          type="button"
          title={`${providerError ?? providerTitle} · open Saltanat for engines and models`}
          onClick={toggleSaltanat}
          aria-expanded={saltanatOpen}
          aria-controls={saltanatOpen ? 'saltanat-panel' : undefined}
        >
          <span className={`status-dot ${providerError ? 'status-dot-error' : ''}`} />
          <span>{headerStatus}</span>
          <span aria-hidden="true">▾</span>
        </button>
      </header>

      <div className={`workspace${activityOpen ? ' activity-drawer-open' : ''}`}>
        <SideNav
          requestPending={requestPending}
          chatActive={!saltanatOpen && !identityOpen && !memoriesOpen && !permissionsOpen && !modelsOpen && !historyOpen}
          onShowChat={() => {
            setHistoryOpen(false);
            setModelsOpen(false);
            setPermissionsOpen(false);
            setMemoriesOpen(false);
            setIdentityOpen(false);
            setSaltanatOpen(false);
            requestAnimationFrame(() => promptInput.current?.focus());
          }}
          activityOpen={activityOpen}
          onToggleActivity={() => {
            // On narrow windows the activity panel is a drawer: this opens and closes it.
            setActivityOpen(open => !open);
            requestAnimationFrame(() => activityHeading.current?.focus());
          }}
          pendingApprovals={pendingApprovals}
          onReviewApprovals={() => {
            const review = fileOperationProposals.length > 0
              ? fileOperationReview.current
              : actionReview.current;
            review?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }}
          saltanatOpen={saltanatOpen}
          saltanatTriggerRef={saltanatTrigger}
          onToggleSaltanat={toggleSaltanat}
          memoriesOpen={memoriesOpen}
          memoriesTriggerRef={memoriesTrigger}
          onToggleMemories={toggleMemories}
          identityOpen={identityOpen}
          identityTriggerRef={identityTrigger}
          onToggleIdentity={toggleIdentity}
          historyOpen={historyOpen}
          historyTriggerRef={historyTrigger}
          onToggleHistory={() => void toggleHistory()}
          onNewChat={startNewChat}
        />

        <section className="conversation" aria-label="Conversation" ref={conversation}>
          <TwinStage
            lit={stageTwin}
            activity={activityOf({ speaking: vyomSpeaking, thinking: requestPending, listening: voiceListening })}
            {...(vyomSpeaking && lastReply ? { caption: speechText(lastReply, 160) } : {})}
            disabled={requestPending || personaSaving}
            onChoose={id => void choosePersona(id)}
            mood={<MoodLine twin={stageTwin} refreshKey={requestPending} />}
          />
          <UnfinishedTasks busy={requestPending} onContinue={continueTask} />
          <div
            className="message-list"
            ref={messageList}
            aria-live="polite"
            onScroll={event => {
              // Follow new text only while the user is at the bottom; scrolling up pauses it.
              const list = event.currentTarget;
              const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
              followLatest.current = atBottom;
              setShowJumpToLatest(!atBottom);
            }}
          >
            <div className="message-list-content">
            {messages.length === 0 ? (
              <div className="welcome-card" aria-label="Vyomara voice orb">
                <div className="welcome-intro">
                  <p className="welcome-kicker">YOUR PERSONAL AI ASSISTANT</p>
                  <h2>Tell {assistantName} what you need.</h2>
                  <p className="welcome-copy">
                    Ask a question, plan your next move, or get help with a task—by voice or text. {assistantName} keeps you in control and shows its work.
                  </p>
                  <p className="welcome-brand-line">AI Twins. One Orbit. Your Control.</p>
                </div>
                <VoiceOrb
                  listening={voiceListening || vyomSpeaking}
                  pressed={voiceListening || voiceStarting}
                  disabled={voiceOrbDisabled}
                  label={voiceOrbLabel}
                  title={voiceOrbTitle}
                  twin={persona}
              onActivate={() => void voiceOrbAction()}
                />
                {/* Voice state is shown in the message box; this stays for screen readers. */}
                <p className="visually-hidden voice-orbit-status" role="status" aria-live="polite">
                  {voiceError
                    ? voiceError
                    : voiceDownloading
                      ? `Preparing offline voice… ${voiceDownloadProgress ?? 0}%`
                      : voiceStarting
                        ? 'Starting local microphone…'
                        : voiceListening
                          ? vyomSpeaking
                            ? `${assistantName} is speaking · tap the orb to interrupt`
                            : voiceTranscript || 'Listening… speak whenever you’re ready'
                          : speechSetup?.runtimeAvailable === false
                            ? 'Offline voice unavailable—type below.'
                            : ''}
                </p>
              </div>
            ) : messages.map((message, index) => (
              <ChatMessageView
                key={message.id}
                message={message}
                isLast={message.id === messages.at(-1)?.id}
                requestPending={requestPending}
                onGoAhead={() => void submitPrompt('Go ahead with the plan.')}
                undo={undoStatus.available && undoStatus.requestId === message.id ? { paths: undoStatus.paths, busy: undoing, onUndo: () => void undoLastChange() } : undefined}
                onRate={(rating, note) => {
                  const asked = messages.slice(0, index).reverse().find(item => item.role === 'user')?.content;
                  return window.vyomara.sendFeedback({
                    rating,
                    // Ids of opened conversations restart at 0, so the conversation id keeps them apart.
                    replyId: `${sessionId ?? 'unsaved'}:${message.id}`,
                    twin: persona,
                    reply: message.content,
                    ...(sessionId ? { sessionId } : {}),
                    ...(note ? { note } : {}),
                    ...(asked ? { prompt: asked } : {}),
                  });
                }}
              />
            ))}
            {requestPending && (
              <div className="pending-state" role="status" aria-live="polite">
                <ThinkingMark />
                <span className="thinking-text">{pendingApprovals > 0
                  ? 'Waiting for your approval…'
                  : runningActivity ? `${runningActivity.label}…` : `${assistantName} is thinking…`}</span>
                <button type="button" onClick={() => void cancel()}>Stop</button>
              </div>
            )}
            {fileOperationProposals.map((proposal, index) => (
              <FileOperationCard
                key={proposal.id}
                proposal={proposal}
                confirmation={fileOperationConfirmations[proposal.id] ?? ''}
                busy={fileOperationActionPending === proposal.id}
                anyBusy={fileOperationActionPending !== undefined}
                cardRef={index === 0 ? fileOperationReview : undefined}
                onConfirmationChange={value => setFileOperationConfirmations(current => ({ ...current, [proposal.id]: value }))}
                onApprove={() => void approveFileOperation(proposal)}
                onReject={() => void rejectFileOperation(proposal)}
                onApproveAll={() => void approveAllFileOperations(proposal)}
                onOpenDiff={() => void window.vyomara.openFileDiff(proposal.id).catch(error => {
                  setRequestError(error instanceof Error ? error.message : 'VS Code could not show the diff.');
                })}
              />
            ))}
            {actionProposals.map((proposal, index) => (
              <ActionApprovalCard
                key={proposal.id}
                assistantName={assistantName}
                proposal={proposal}
                busy={actionPendingId !== undefined}
                cardRef={index === 0 ? actionReview : undefined}
                onDecide={(approve, always) => void decideAction(proposal, approve, always)}
              />
            ))}
            </div>
          </div>
          {showJumpToLatest && (
            <button
              className="jump-to-latest"
              type="button"
              onClick={() => {
                followLatest.current = true;
                setShowJumpToLatest(false);
                messageList.current?.scrollTo({ top: messageList.current.scrollHeight, behavior: 'smooth' });
              }}
            >
              ↓ Latest
            </button>
          )}
          <Composer
            mood={composerMood}
            hearing={Boolean(liveTurn) && !prompt}
            onSubmit={event => void submit(event)}
            onAddFiles={files => void addAttachments(files)}
            assistantName={assistantName}
            promptRef={promptInput}
            prompt={prompt}
            setPrompt={setPrompt}
            placeholder={composerPlaceholder}
            requestPending={requestPending}
            waiting={farmaanLine.waiting.length}
            isDictating={() => Boolean(dictationRef.current)}
            onStopDictation={() => void stopDictation()}
            dictation={dictation}
            onToggleDictation={toggleComposerDictation}
            speechRuntimeAvailable={speechSetup?.runtimeAvailable}
            voiceDownloading={voiceDownloading}
            voiceDownloadProgress={voiceDownloadProgress}
            voiceError={voiceError}
            attachments={attachments}
            setAttachments={setAttachments}
            imageInputRef={imageInput}
            planMode={planMode}
            setPlanMode={setPlanMode}
            incognito={incognito}
            setIncognito={setIncognito}
          />
          <p className={`privacy-note${messages.length === 0 && !requestError && !speechError ? ' visually-hidden' : ''}`} role={requestError || speechError ? 'alert' : 'status'}>
            {requestError
              ? requestError
              : speechError ?? 'Conversations and voice stay on this Mac.'}
          </p>
        </section>

        {saltanatOpen ? (
          <SaltanatPanel
            headingRef={saltanatHeading}
            onClose={() => { setSaltanatOpen(false); saltanatTrigger.current?.focus(); }}
            pipEnabled={pipEnabled}
            onPipEnabled={enabled => void changePipEnabled(enabled)}
            onOpen={target => {
              if (target === 'models') void toggleModels();
              else if (target === 'permissions') togglePermissions();
              else if (target === 'identity') toggleIdentity();
              else if (target === 'memories') toggleMemories();
              else setOnboardingOpen(true);
            }}
          />
        ) : identityOpen ? (
          <IdentityPanel
            initialTwin={persona}
            headingRef={identityHeading}
            onClose={() => { setIdentityOpen(false); identityTrigger.current?.focus(); }}
          />
        ) : memoriesOpen ? (
          <YaadKhanaPanel
            initialTwin={persona}
            headingRef={memoriesHeading}
            onClose={() => { setMemoriesOpen(false); memoriesTrigger.current?.focus(); }}
          />
        ) : permissionsOpen ? (
          <PermissionsPanel
            assistantName={assistantName}
            headingRef={permissionsHeading}
            onClose={() => { setPermissionsOpen(false); permissionsTrigger.current?.focus(); }}
          />
        ) : modelsOpen ? (
          <ModelsPanel
            assistantName={assistantName}
            headingRef={modelsHeading}
            disabled={requestPending}
            onSelected={setProvider}
            onClose={() => { setModelsOpen(false); modelsTrigger.current?.focus(); }}
          />
        ) : historyOpen ? (
        <HistoryPanel
          sessions={sessions}
          currentSessionId={sessionId}
          loading={historyLoading}
          error={historyError}
          notice={historyNotice}
          busy={requestPending}
          headingRef={historyHeading}
          onClose={() => closePanel()}
          onOpen={id => void openSession(id)}
          onDelete={deleteSessions}
        />
        ) : (
        <>
        <ActivityPanel
          headingRef={activityHeading}
          onClose={() => setActivityOpen(false)}
          running={taskIsRunning}
          assistantName={assistantName}
          {...(farmaan ? { farmaan } : {})}
          {...(provider?.budget ? { budget: provider.budget } : {})}
          plan={plan}
          activity={activity}
          toolActivities={toolActivities}
          taskState={currentTaskState}
          taskDetail={currentTaskDetail}
          requestPending={requestPending}
          onCancel={() => void cancel()}
          localModel={provider?.provider === 'ollama'}
          voice={{ starting: voiceStarting, listening: voiceListening, setup: speechSetup, transcript: voiceTranscript }}
        />
        </>
        )}
      </div>
      {onboardingOpen && (
        <Onboarding
          onFinish={() => {
            setOnboardingOpen(false);
            void window.vyomara.finishOnboarding().catch(() => undefined);
            requestAnimationFrame(() => promptInput.current?.focus());
          }}
        />
      )}
      {paletteOpen && <CommandPalette commands={paletteCommands} load={loadPaletteItems} onClose={() => setPaletteOpen(false)} />}
    </main>
  );
}
