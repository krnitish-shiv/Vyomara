/** Choosing the twin: quietly when called by name, with a greeting when chosen, and the launch greeting. */
import { useEffect } from 'react';
import { PERSONAS, type PersonaId } from '../../../../core/persona.ts';
import { playEarcon } from '../../ui/earcon.ts';
import type { AppActions, AppCore } from '../../app/types.ts';

export function usePersona(app: AppCore) {
  const { messages, requestPending, persona, personaSaving, personaMenuOpen, onboardingOpen } = app.state;
  const { setRequestError, setPersonaState, setPersonaSaving, setPersonaMenuOpen } = app.set;
  const {
    voiceCapture, personaRef, personaPicker, personaTrigger, greeted, greetingRun, greetOnLaunch, speakingRef,
    speechDone, currentRequestPending,
  } = app.refs;
  const speak: AppActions['speak'] = (...args) => app.actions.speak(...args);
  const interruptSpeaking: AppActions['interruptSpeaking'] = (...args) => app.actions.interruptSpeaking(...args);

  // The current twin for handlers registered once (voice commands).
  personaRef.current = persona;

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

  Object.assign(app.actions, { switchTwinQuietly, choosePersona, speakGreeting });
}
