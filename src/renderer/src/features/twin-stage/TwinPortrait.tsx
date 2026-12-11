/**
 * A twin's portrait (artwork in ui/assets/twins/, on black): black is turned
 * into transparency so the figure floats on the window, with a slow breathing drift, a soft
 * glow in the twin's colour, and a brighter, livelier glow while speaking.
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
  return (
    <span className={`twin-portrait twin-portrait-${props.twin} twin-portrait-${props.state}`} style={{ width: props.size, height: props.size }} aria-hidden="true">
      {floating && <img src={floating} alt="" draggable={false} />}
    </span>
  );
}
