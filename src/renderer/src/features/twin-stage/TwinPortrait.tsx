/**
 * A twin's portrait (artwork in ui/assets/twins/, on black): black is turned
 * into transparency so the figure floats on the window. Only the hair moves:
 * an SVG turbulence filter, masked to the hair, makes it flow while the face,
 * collar and seal stay still; faint motes of light rise around the figure.
 * While speaking the hair flows faster and the figure glows brighter; a dimmed
 * twin stays quiet.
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

/**
 * Where each twin's hair is, in a 100 × 100 frame (soft-edged ellipses): only
 * these parts flow; the face, collar and seal stay still.
 */
const HAIR: Readonly<Record<PersonaId, readonly (readonly [number, number, number, number])[]>> = {
  vyom: [[50, 15, 28, 14], [33, 29, 8, 10], [67, 29, 8, 10]],
  vyomara: [[52, 14, 26, 13], [22, 36, 22, 27], [69, 28, 8, 14]],
};

/** The hair mask as an SVG image for the filter (white where the hair flows). */
function hairMask(twin: PersonaId): string {
  const shapes = HAIR[twin].map(([cx, cy, rx, ry]) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#g)"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><defs><radialGradient id="g"><stop offset="0.55" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>${shapes}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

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
  return (
    <span
      className={`twin-portrait twin-portrait-${props.twin} twin-portrait-${props.state}`}
      style={{ width: props.size, height: props.size }}
      aria-hidden="true"
    >
      {/* Hair flow: a slowly changing turbulence moves only the hair (masked); the rest of the image is untouched. */}
      <svg className="twin-portrait-defs" width="0" height="0" focusable="false">
        <filter id={filter} x="0" y="0" width={props.size} height={props.size} filterUnits="userSpaceOnUse">
          <feTurbulence type="fractalNoise" baseFrequency="0.014 0.02" numOctaves="2" seed={props.twin === 'vyom' ? 3 : 7} result="noise">
            {!still && <animate attributeName="baseFrequency" dur={speaking ? '4s' : '8s'} values="0.012 0.018;0.020 0.028;0.014 0.022;0.012 0.018" repeatCount="indefinite" />}
          </feTurbulence>
          <feDisplacementMap in="SourceGraphic" in2="noise" scale={Math.max(3, props.size * (speaking ? 0.08 : 0.055))} xChannelSelector="R" yChannelSelector="G" result="moved" />
          <feImage href={hairMask(props.twin)} x="0" y="0" width={props.size} height={props.size} preserveAspectRatio="none" result="hair" />
          <feComposite in="moved" in2="hair" operator="in" result="flowing" />
          <feComposite in="SourceGraphic" in2="hair" operator="out" result="still" />
          <feMerge>
            <feMergeNode in="still" />
            <feMergeNode in="flowing" />
          </feMerge>
        </filter>
      </svg>
      {floating && (
        <span className="twin-portrait-figure">
          <img src={floating} alt="" draggable={false} style={{ filter: `url(#${filter})` }} />
          <span className="twin-portrait-motes" />
        </span>
      )}
    </span>
  );
}
