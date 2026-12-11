/**
 * A twin as a point-cloud hologram bust (head, neck, shoulders; long hair for
 * Vyomara, short for Vyom) drawn on a 2D canvas: a slow sway, a scan band,
 * and brighter, livelier points while the twin speaks. Idle frames are capped
 * so the model keeps the GPU; with reduced motion it draws one still frame.
 */
import { useEffect, useRef } from 'react';
import type { PersonaId } from '../../../../core/persona.ts';
import './hologram.css';

export type BustState = 'idle' | 'active' | 'speaking' | 'dim';

interface Point { readonly x: number; readonly y: number; readonly z: number; readonly hair: boolean }

const COLORS: Readonly<Record<PersonaId, readonly [number, number, number]>> = {
  vyom: [92, 160, 255],
  vyomara: [184, 128, 255],
};

/** A small seeded random source, so a twin always looks the same. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A point on an ellipsoid's surface, uniform enough for a bust. */
function onEllipsoid(random: () => number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): [number, number, number] {
  const u = random() * 2 - 1;
  const theta = random() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  return [cx + rx * s * Math.cos(theta), cy + ry * u, cz + rz * s * Math.sin(theta)];
}

const smooth = (from: number, to: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** The bust's surface points: y up, z towards the viewer, about -1.3..1.3. */
export function bustPoints(twin: PersonaId, count: number): readonly Point[] {
  const random = seeded(twin === 'vyom' ? 7 : 11);
  const female = twin === 'vyomara';
  const points: Point[] = [];
  const add = (x: number, y: number, z: number, hair = false): void => { points.push({ x, y, z, hair }); };
  const headY = 0.58;
  const head = { rx: female ? 0.4 : 0.43, ry: 0.56, rz: 0.47 };
  for (let guard = 0; points.length < count && guard < count * 8; guard += 1) {
    const pick = random();
    if (pick < 0.44) {
      // Head: an ellipsoid whose lower half narrows to a jaw and chin.
      let [x, y, z] = onEllipsoid(random, 0, headY, 0, head.rx, head.ry, head.rz);
      const below = smooth(headY, headY - head.ry, y);
      x *= 1 - below * (female ? 0.38 : 0.3);
      z *= 1 - below * 0.15;
      // Eyes and mouth stay darker: fewer points there on the front of the face.
      const front = z > 0.22;
      const eye = front && Math.abs(Math.abs(x) - 0.15) < 0.075 && Math.abs(y - (headY + 0.06)) < 0.045;
      const mouth = front && Math.abs(x) < 0.12 && Math.abs(y - (headY - 0.3)) < 0.025;
      if ((eye || mouth) && random() < 0.9) continue;
      add(x, y, z);
    } else if (pick < 0.46) {
      // A soft nose ridge.
      const t = random();
      add((random() - 0.5) * 0.08, headY - t * 0.2, head.rz * 0.92 + t * 0.06);
    } else if (pick < 0.52) {
      // The neck.
      const angle = random() * Math.PI * 2;
      const r = female ? 0.13 : 0.16;
      add(r * Math.cos(angle), headY - head.ry + 0.05 - random() * 0.32, r * 0.9 * Math.sin(angle));
    } else if (pick < 0.8) {
      // Shoulders and chest: elliptical slices that widen from the neck down a sloping shoulder line.
      const y = -0.18 - random() * 1.1;
      const widen = smooth(-0.18, -0.62, y);
      const half = (female ? 0.16 : 0.19) + widen * (female ? 0.76 : 0.92);
      const depth = 0.15 + widen * 0.24;
      const angle = random() * Math.PI * 2;
      add(half * Math.cos(angle), y, depth * Math.sin(angle));
    } else if (female) {
      // Vyomara's hair: a fuller shell over the head that falls behind the shoulders.
      const [x, y, z] = onEllipsoid(random, 0, headY - 0.2, -0.05, head.rx + 0.09, head.ry + 0.36, head.rz + 0.07);
      if (z > 0.15 && y < headY + 0.3) continue;
      if (y < -0.45) continue;
      add(x, y, z, true);
    } else {
      // Vyom's hair: a short cap.
      const [x, y, z] = onEllipsoid(random, 0, headY + 0.04, -0.02, head.rx + 0.04, head.ry + 0.04, head.rz + 0.04);
      if (y < headY + 0.24 && !(z < -0.12 && y > headY - 0.12)) continue;
      add(x, y, z, true);
    }
  }
  return points;
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

export function HologramBust(props: {
  readonly twin: PersonaId;
  /** Drawn size in CSS pixels (square). */
  readonly size: number;
  readonly state: BustState;
  readonly className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(props.state);
  stateRef.current = props.state;
  // With reduced motion only one frame is drawn, so a state change must redraw it.
  const stillKey = reducedMotion() ? props.state : '';

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const size = props.size;
    element.width = Math.round(size * ratio);
    element.height = Math.round(size * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const points = bustPoints(props.twin, size > 120 ? 4200 : 1500);
    const [r, g, b] = COLORS[props.twin];
    const phase = props.twin === 'vyom' ? 0 : 1.7;
    const still = reducedMotion();
    let frame = 0;
    let last = 0;

    const draw = (time: number): void => {
      const state = stateRef.current;
      const speaking = state === 'speaking';
      const t = time / 1000;
      const yaw = still ? -0.25 : Math.sin(t * 0.35 + phase) * 0.5;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const scale = size * 0.36;
      const centerX = size / 2;
      const centerY = size * 0.47;
      const base = state === 'dim' ? 0.32 : state === 'idle' ? 0.7 : 1;
      const pulse = speaking ? 0.75 + 0.25 * Math.sin(t * 12) : 1;
      const jitter = speaking ? 0.012 : 0.003;
      const scanY = ((t * 0.45) % 1.6) - 0.6;
      context.clearRect(0, 0, size, size);
      context.globalCompositeOperation = 'lighter';
      for (const point of points) {
        const wobble = still ? 0 : Math.sin(t * 3 + point.y * 9 + point.x * 5) * jitter;
        const x = point.x * cos + point.z * sin + wobble;
        const z = -point.x * sin + point.z * cos;
        const perspective = 1 / (1.9 - z * 0.45);
        const px = centerX + x * scale * perspective * 1.9;
        const py = centerY - (point.y + wobble) * scale * perspective * 1.9;
        const depth = (z + 1.2) / 2.4;
        const scan = Math.abs(point.y - scanY) < 0.05 ? 0.6 : 0;
        const alpha = Math.min(1, (0.18 + depth * 0.62 + scan) * base * pulse * (point.hair ? 0.85 : 1));
        const dot = (0.55 + depth * 0.9) * (size > 120 ? 1 : 0.8);
        context.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
        context.fillRect(px - dot / 2, py - dot / 2, dot, dot);
      }
      context.globalCompositeOperation = 'source-over';
    };

    const loop = (time: number): void => {
      frame = window.requestAnimationFrame(loop);
      const state = stateRef.current;
      // Idle twins move slowly at a low frame rate; a speaking twin gets smooth frames.
      const interval = state === 'speaking' ? 33 : 66;
      if (document.hidden || time - last < interval) return;
      last = time;
      draw(time);
    };

    if (still) draw(0);
    else frame = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(frame);
  }, [props.twin, props.size, stillKey]);

  return (
    <canvas
      ref={canvas}
      className={`hologram-bust hologram-bust-${props.twin} hologram-bust-${props.state}${props.className ? ` ${props.className}` : ''}`}
      style={{ width: props.size, height: props.size }}
      aria-hidden="true"
    />
  );
}
