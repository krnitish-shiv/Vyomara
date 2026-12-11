/**
 * A twin's portrait (artwork in ui/assets/twins/, on black): black is turned
 * into transparency so the figure floats on the window. Only the hair moves:
 * a copy of the artwork masked to the hair sways gently over a still copy with
 * the hair masked out, using transforms only so it runs on the compositor and
 * never repaints; faint motes of light rise around the figure.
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
 * Where each twin's hair is, in percent of the portrait (soft-edged ellipses:
 * centre x, centre y, radius x, radius y): only these parts move.
 */
const HAIR: Readonly<Record<PersonaId, readonly (readonly [number, number, number, number])[]>> = {
  vyom: [[50, 15, 28, 14], [33, 29, 8, 10], [67, 29, 8, 10]],
  vyomara: [[52, 14, 26, 13], [22, 36, 22, 27], [69, 28, 8, 14]],
};

/** The hair as CSS mask layers. */
function hairLayers(twin: PersonaId): string {
  return HAIR[twin].map(([cx, cy, rx, ry]) => `radial-gradient(ellipse ${rx}% ${ry}% at ${cx}% ${cy}%, #000 55%, transparent 100%)`).join(', ');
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
  const hair = hairLayers(props.twin);
  // Everything but the hair: the whole frame with the hair ellipses cut out.
  const stillMask = `linear-gradient(#000, #000), ${hair}`;
  return (
    <span
      className={`twin-portrait twin-portrait-${props.twin} twin-portrait-${props.state}`}
      style={{ width: props.size, height: props.size }}
      aria-hidden="true"
    >
      {floating && (
        <span className="twin-portrait-figure">
          <span className="twin-portrait-layer" style={{ WebkitMaskImage: stillMask, maskImage: stillMask, WebkitMaskComposite: 'xor', maskComposite: 'exclude' }}>
            <img src={floating} alt="" draggable={false} />
          </span>
          <span className="twin-portrait-layer twin-portrait-hair" style={{ WebkitMaskImage: hair, maskImage: hair }}>
            <img src={floating} alt="" draggable={false} />
          </span>
          <span className="twin-portrait-motes"><span className="twin-portrait-motes-layer" /></span>
        </span>
      )}
    </span>
  );
}
