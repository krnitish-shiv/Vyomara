/** The main window's refs: DOM nodes, voice objects, and handlers that listeners registered once at mount call. */
import { useRef } from 'react';
import type { DesktopActionProposal, DesktopFileOperationProposal, DesktopPipCommand } from '../../../desktop/contracts.ts';
import { DEFAULT_PERSONA, type PersonaId } from '../../../core/persona.ts';
import { VoiceSession } from '../../../voice/shared/wake.ts';
import { TurnCollector, turnPauseMs } from '../../../voice/shared/turn-taking.ts';
import { VoiceCapture } from '../features/voice/voice-capture.ts';
import { SpeechPlayer } from '../features/voice/speech-player.ts';

/**
 * Talking over the twin to interrupt (ADR-0031) stays off until the echo
 * canceller is proven on real speakers: in the owner's test the twin heard
 * itself. The microphone is muted while the twin speaks; the orb interrupts.
 */
const ALLOW_BARGE_IN = false;

export function useAppRefs() {
  const imageInput = useRef<HTMLInputElement>(null);
  const queuedVoiceCommands = useRef<string[]>([]);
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
  // The current twin for handlers registered once (voice commands).
  const personaRef = useRef<PersonaId>(DEFAULT_PERSONA);
  const personaPicker = useRef<HTMLDivElement>(null);
  const personaTrigger = useRef<HTMLButtonElement>(null);
  const greeted = useRef(false);
  /** Bumped when speech is interrupted, so a greeting in progress stops. */
  const greetingRun = useRef(0);
  const greetOnLaunch = useRef<((id: PersonaId) => void) | undefined>(undefined);
  const speakingRef = useRef(false);
  const speechPlayer = useRef(new SpeechPlayer(playing => {
    // While the reply plays here and hands-free listening is on, a user who
    // talks over it interrupts it instead of being ignored.
    if (ALLOW_BARGE_IN && playing && speakingRef.current && voiceListeningRef.current) {
      voiceCapture.current.setBargeIn(() => interruptSpeakingRef.current());
    }
  }));
  const interruptSpeakingRef = useRef<() => void>(() => undefined);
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
  const currentRequestPending = useRef(false);
  const activeChatRequestId = useRef<string | undefined>(undefined);
  const submitVoicePrompt = useRef<((value: string, speakResponse?: boolean) => Promise<void>) | undefined>(undefined);
  const messageList = useRef<HTMLDivElement>(null);
  /** False while the user has scrolled up to read; new text then does not pull the view down. */
  const followLatest = useRef(true);
  const promptInput = useRef<HTMLTextAreaElement>(null);
  const conversation = useRef<HTMLElement>(null);
  const shouldRestoreComposerFocus = useRef(false);
  const historyTrigger = useRef<HTMLButtonElement>(null);
  const activityHeading = useRef<HTMLHeadingElement>(null);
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
  return {
    imageInput, queuedVoiceCommands, voiceSession, lastVoiceQuestion, voiceListeningRef,
    pendingFileProposals, pendingActionProposals, handleVoiceCommand, askByVoice, handlePipCommand,
    voiceCapture, handleHeard, startCapture, releaseCapture, personaRef, personaPicker, personaTrigger,
    greeted, greetingRun, greetOnLaunch, speakingRef, speechPlayer, interruptSpeakingRef, speechDone,
    handleTurn, turn, dictationRef, pendingTranscriptions, currentVoiceRequest, currentRequestPending,
    activeChatRequestId, submitVoicePrompt, messageList, followLatest, promptInput, conversation,
    shouldRestoreComposerFocus, historyTrigger, activityHeading, historyHeading, fileOperationReview,
    actionReview, modelsTrigger, modelsHeading, permissionsTrigger, memoriesTrigger, memoriesHeading,
    identityTrigger, saltanatTrigger, saltanatHeading, identityHeading, permissionsHeading,
  };
}

export type AppRefs = ReturnType<typeof useAppRefs>;
