/**
 * A twin's portrait (artwork in ui/assets/twins/, on black): black is turned
 * into transparency so the figure floats on the window. It breathes and sways,
 * its hair and mist flow (an SVG turbulence filter), a sheen of light sweeps
 * across it, the empire's orbit seal on the shoulder pulses, and motes of light
 * rise around it; while speaking all of it
 * quickens and glows brighter, and a dimmed twin stays quiet.
 * A twin without artwork renders nothing.
 */
import { useEffect, useState } from 'react';
import type { PersonaId } from '../../../../core/persona.ts';
import './portrait.css';

export type PortraitState = 'active' | 'speaking' | 'dim';

const FILES = import.meta.glob<string>('../../ui/assets/twins/*.{png,webp,jpg}', { eager: true, import: 'default' });

/** The bundled artwork for a twin, if any. */
export function portraitFor(twin: PersonaId): string | undefined {
  const match = Object.entries(FILES).find(([path]) => new RegExp(`/${twin}\\.(png|webp|jpg)$`, 'u').test(path));
  return match?.[1];
}

const keyed = new Map<string, Promise<string>>();

/**
 * The artwork with black turned into transparency (alpha = brightest channel,
 * colour un-premultiplied), so the glowing figure floats on any background.
 * Done once per image and cached.
 */
function withoutBlack(source: string): Promise<string> {
  let result = keyed.get(source);
  if (!result) {
    result = new Promise(resolve => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d');
        if (!context) { resolve(source); return; }
        context.drawImage(image, 0, 0);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
        const data = pixels.data;
        for (let i = 0; i < data.length; i += 4) {
          const alpha = Math.max(data[i]!, data[i + 1]!, data[i + 2]!);
          if (alpha === 0) { data[i + 3] = 0; continue; }
          data[i] = Math.min(255, (data[i]! * 255) / alpha);
          data[i + 1] = Math.min(255, (data[i + 1]! * 255) / alpha);
          data[i + 2] = Math.min(255, (data[i + 2]! * 255) / alpha);
          data[i + 3] = alpha;
        }
        context.putImageData(pixels, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      };
      image.onerror = () => resolve(source);
      image.src = source;
    });
    keyed.set(source, result);
  }
  return result;
}

/** Where the empire's orbit seal sits on each portrait (percent of width, height), for its pulse. */
const SEAL: Readonly<Record<PersonaId, readonly [number, number]>> = { vyom: [75.8, 66.2], vyomara: [76.7, 66.2] };

export function TwinPortrait(props: { readonly twin: PersonaId; readonly size: number; readonly state: PortraitState }) {
  const source = portraitFor(props.twin);
  const [floating, setFloating] = useState<string>();
  useEffect(() => {
    if (!source) return undefined;
    let current = true;
    void withoutBlack(source).then(url => { if (current) setFloating(url); });
    return () => { current = false; };
  }, [source]);
  if (!source) return null;
  const filter = `twin-mist-${props.twin}-${props.size}`;
  const speaking = props.state === 'speaking';
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  const [sealX, sealY] = SEAL[props.twin];
  return (
    <span
      className={`twin-portrait twin-portrait-${props.twin} twin-portrait-${props.state}`}
      style={{ width: props.size, height: props.size }}
      aria-hidden="true"
    >
      {/* Mist drift: a slowly changing turbulence moves the hair and mist a few pixels; the face barely moves. */}
      <svg className="twin-portrait-defs" width="0" height="0" focusable="false">
        <filter id={filter} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.012 0.018" numOctaves="2" seed={props.twin === 'vyom' ? 3 : 7} result="noise">
            {!still && <animate attributeName="baseFrequency" dur={speaking ? '4s' : '9s'} values="0.010 0.016;0.018 0.026;0.013 0.020;0.010 0.016" repeatCount="indefinite" />}
          </feTurbulence>
          <feDisplacementMap in="SourceGraphic" in2="noise" scale={Math.max(3, props.size * (speaking ? 0.06 : 0.04))} xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      {floating && (
        <span className="twin-portrait-figure">
          <img src={floating} alt="" draggable={false} style={{ filter: `url(#${filter})` }} />
          {/* A sheen of light that sweeps across the figure only (masked by the figure itself). */}
          <span className="twin-portrait-sheen" style={{ WebkitMaskImage: `url(${floating})`, maskImage: `url(${floating})` }} />
          <span className="twin-portrait-seal" style={{ left: `${sealX}%`, top: `${sealY}%` }} />
          <span className="twin-portrait-motes" />
        </span>
      )}
    </span>
  );
}
