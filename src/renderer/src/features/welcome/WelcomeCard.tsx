/** The welcome card shown before the first message: the twins as holograms at the top, the intro copy, the big voice orb, and the voice status for screen readers. */
import type { ComponentProps } from 'react';
import type { PersonaId } from '../../../../core/persona.ts';
import { VoiceOrb } from '../../ui/brand.tsx';
import { TwinsHero } from '../twin-stage/TwinsHero.tsx';

export function WelcomeCard(props: {
  readonly assistantName: string;
  readonly orb: Omit<ComponentProps<typeof VoiceOrb>, 'compact' | 'mini'>;
  readonly voiceError: string | undefined;
  readonly voiceDownloading: boolean;
  readonly voiceDownloadProgress: number | undefined;
  readonly voiceStarting: boolean;
  readonly voiceListening: boolean;
  readonly speaking: boolean;
  readonly voiceTranscript: string;
  readonly speechRuntimeAvailable: boolean | undefined;
  readonly persona: PersonaId;
  readonly choosing: boolean;
  readonly onChoose: (twin: PersonaId) => void;
}) {
  const { assistantName, voiceError, voiceDownloading, voiceDownloadProgress, voiceStarting, voiceListening, voiceTranscript } = props;
  return (
              <div className="welcome-card" aria-label="Vyomara voice orb">
                <TwinsHero active={props.persona} speaking={props.speaking} disabled={props.choosing} onChoose={props.onChoose} />
                <div className="welcome-intro">
                  <p className="welcome-kicker">YOUR PERSONAL AI ASSISTANT</p>
                  <h2>Tell {assistantName} what you need.</h2>
                  <p className="welcome-copy">
                    Ask a question, plan your next move, or get help with a task—by voice or text. {assistantName} keeps you in control and shows its work.
                  </p>
                  <p className="welcome-brand-line">AI Twins. One Orbit. Your Control.</p>
                </div>
                <VoiceOrb {...props.orb} />
                {/* Voice state is shown in the message box; this stays for screen readers. */}
                <p className="visually-hidden voice-orbit-status" role="status" aria-live="polite">
                  {voiceError
                    ? voiceError
                    : voiceDownloading
                      ? `Preparing offline voice… ${voiceDownloadProgress ?? 0}%`
                      : voiceStarting
                        ? 'Starting local microphone…'
                        : voiceListening
                          ? props.speaking
                            ? `${assistantName} is speaking · tap the orb to interrupt`
                            : voiceTranscript || 'Listening… speak whenever you’re ready'
                          : props.speechRuntimeAvailable === false
                            ? 'Offline voice unavailable—type below.'
                            : ''}
                </p>
              </div>
  );
}
