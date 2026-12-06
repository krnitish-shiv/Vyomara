import { useEffect, useRef, useState } from 'react';
import type { PersonaId } from '../../../../core/persona.ts';
import { ONBOARDING_STEPS } from './steps.ts';
import { MicTest } from './MicTest.tsx';
import './onboarding.css';

/** Pause before a step is spoken. */
const SPEAK_AFTER_MS = 800;

/**
 * The first run (code-organisation §5.3): both twins introduce themselves in
 * their own voices, say plainly that they are AI, explain where data stays,
 * and test the microphone. Shown once; Skip and Finish both mark it done.
 * Voice is best effort: if speech is not set up, the text alone carries it.
 */
export function Onboarding({ onFinish }: { readonly onFinish: () => void }) {
  const [step, setStep] = useState(0);
  const [muted, setMuted] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const current = ONBOARDING_STEPS[step]!;
  const last = step === ONBOARDING_STEPS.length - 1;

  useEffect(() => {
    heading.current?.focus();
    if (muted) return;
    let cancelled = false;
    // A short pause first: the owner can read the step (or turn the voice off) before it is spoken.
    const timer = setTimeout(() => {
      void (async () => {
        for (const line of current.lines) {
          if (cancelled) return;
          await window.vyomara.speakText(line.spoken ?? line.text, line.twin).catch(() => undefined);
        }
      })();
    }, SPEAK_AFTER_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      void window.vyomara.stopSpeaking().catch(() => undefined);
    };
  }, [step, muted]);

  function finish(): void {
    void window.vyomara.stopSpeaking().catch(() => undefined);
    onFinish();
  }

  const twinClass = (twin: PersonaId) => `onboarding-line onboarding-line-${twin}`;
  return (
    <div className="onboarding-backdrop">
      <div className="onboarding" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
        <div className="onboarding-top">
          <p className="eyebrow">{`STEP ${step + 1} OF ${ONBOARDING_STEPS.length}`}</p>
          <button className="history-close" type="button" onClick={() => setMuted(on => !on)} aria-pressed={muted}>
            {muted ? 'Voice off' : 'Voice on'}
          </button>
        </div>
        <h2 id="onboarding-title" ref={heading} tabIndex={-1}>{current.title}</h2>
        <div className="onboarding-lines">
          {current.lines.map(line => (
            <p key={line.text} className={twinClass(line.twin)}>
              <span className="onboarding-speaker">{line.twin === 'vyom' ? 'Vyom' : 'Vyomara'}</span>
              {line.text}
            </p>
          ))}
        </div>
        {current.points && (
          <ul className="onboarding-points">
            {current.points.map(point => <li key={point}>{point}</li>)}
          </ul>
        )}
        {current.micTest && <MicTest />}
        <div className="onboarding-actions">
          {!last && <button className="file-operation-reject" type="button" onClick={finish}>Skip</button>}
          <span className="onboarding-spacer" />
          {step > 0 && <button className="history-close" type="button" onClick={() => setStep(index => index - 1)}>Back</button>}
          <button className="model-use" type="button" onClick={() => (last ? finish() : setStep(index => index + 1))}>
            {last ? 'Shuru karein' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}
