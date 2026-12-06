import { useEffect, useRef, useState } from 'react';
import { HEARD_LEVEL, levelOf } from './mic-level.ts';

type MicState = 'idle' | 'asking' | 'listening' | 'heard' | 'denied' | 'unavailable';

/**
 * A real microphone check for the first run: asks for the mic, shows the
 * input level, and says "Suna!" once speech-level sound arrives. Audio is
 * only measured in the window; nothing is recorded or sent anywhere.
 */
export function MicTest() {
  const [state, setState] = useState<MicState>('idle');
  const [level, setLevel] = useState(0);
  const stop = useRef<() => void>(() => {});

  useEffect(() => () => stop.current(), []);

  async function start(): Promise<void> {
    stop.current();
    if (!navigator.mediaDevices?.getUserMedia) {
      setState('unavailable');
      return;
    }
    setState('asking');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const audio = new AudioContext();
      const analyser = audio.createAnalyser();
      analyser.fftSize = 1024;
      audio.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      let frame = 0;
      let heard = false;
      const tick = (): void => {
        analyser.getFloatTimeDomainData(samples);
        const value = levelOf(samples);
        setLevel(value);
        if (!heard && value >= HEARD_LEVEL) {
          heard = true;
          setState('heard');
        }
        frame = requestAnimationFrame(tick);
      };
      stop.current = () => {
        cancelAnimationFrame(frame);
        stream.getTracks().forEach(track => track.stop());
        void audio.close().catch(() => undefined);
      };
      setState('listening');
      tick();
    } catch (error) {
      setState(error instanceof DOMException && error.name === 'NotAllowedError' ? 'denied' : 'unavailable');
    }
  }

  const message: Record<MicState, string> = {
    idle: 'Button dabaiye aur kuch boliye.',
    asking: 'Mic ki permission maangi ja rahi hai…',
    listening: 'Sun rahe hain… kuch boliye.',
    heard: 'Suna! Mic theek kaam kar raha hai.',
    denied: 'Mic ki permission nahi mili. System Settings → Privacy & Security → Microphone mein Vyomara ko allow kariye.',
    unavailable: 'Mic nahi mila. Baad mein orb se voice set up kar sakte hain; tab tak type karke baat kariye.',
  };
  return (
    <div className="mic-test">
      <button className="model-use" type="button" onClick={() => void start()} disabled={state === 'asking'}>
        {state === 'listening' || state === 'heard' ? 'Test again' : 'Test the microphone'}
      </button>
      <div className="mic-meter" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={1} aria-valuenow={Number(level.toFixed(2))}>
        <span style={{ width: `${Math.round(Math.min(1, level) * 100)}%` }} />
      </div>
      <p className={`mic-status${state === 'heard' ? ' mic-status-ok' : state === 'denied' || state === 'unavailable' ? ' mic-status-error' : ''}`} role="status">
        {message[state]}
      </p>
    </div>
  );
}
