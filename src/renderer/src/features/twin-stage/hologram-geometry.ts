/**
 * The twins' hologram busts as point clouds (in the spirit of Stonic AI's
 * point-cloud avatars): a signed-distance sculpt of head (cranium, face, jaw,
 * chin, cheekbones, brow, eye sockets and eyes, nose, lips, ears), neck,
 * trapezius, shoulders and chest; short hair for Vyom, falling strands for
 * Vyomara. Points are projected onto the surface and carry their normal, so
 * the renderer can light the rims. Pure and deterministic; built once per twin.
 *
 * Units: y up (about -0.04 at the base to 0.85 at the crown), z towards the
 * viewer, x to the bust's left.
 */
import type { PersonaId } from '../../../../core/persona.ts';

/** Floats per point: x, y, z, nx, ny, nz, kind (0 body, 1 hair, 3 dust), random. Hair strands use the same layout, as line segments. */
export const STRIDE = 8;

interface Sculpt { readonly female: boolean }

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

function ellipsoid(px: number, py: number, pz: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): number {
  const x = (px - cx) / rx;
  const y = (py - cy) / ry;
  const z = (pz - cz) / rz;
  const k0 = Math.sqrt(x * x + y * y + z * z);
  const k1 = Math.sqrt((x * x) / (rx * rx) + (y * y) / (ry * ry) + (z * z) / (rz * rz));
  return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}

function sphere(px: number, py: number, pz: number, cx: number, cy: number, cz: number, r: number): number {
  return Math.hypot(px - cx, py - cy, pz - cz) - r;
}

function capsule(px: number, py: number, pz: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number): number {
  const pax = px - ax, pay = py - ay, paz = pz - az;
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const h = Math.min(1, Math.max(0, (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz)));
  return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - r;
}

function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

const smax = (a: number, b: number, k: number): number => -smin(-a, -b, k);

/** Distance to the sculpted bust (negative inside). */
export function bustDistance(s: Sculpt, x: number, y: number, z: number): number {
  const f = s.female;
  let d = ellipsoid(x, y, z, 0, 0.63, -0.02, 0.158, 0.185, 0.195);
  d = smin(d, ellipsoid(x, y, z, 0, 0.535, 0.045, f ? 0.122 : 0.13, 0.165, 0.15), 0.05);
  d = smin(d, ellipsoid(x, y, z, 0, 0.445, 0.04, f ? 0.094 : 0.108, 0.085, 0.115), 0.05);
  d = smin(d, ellipsoid(x, y, z, 0, 0.405, 0.1, f ? 0.04 : 0.048, 0.038, 0.045), 0.03);
  d = smin(d, ellipsoid(x, y, z, 0, 0.605, 0.135, 0.105, 0.022, 0.035), 0.03);
  for (const side of [-1, 1]) {
    d = smin(d, ellipsoid(x, y, z, side * 0.082, 0.525, 0.105, 0.042, 0.03, 0.04), 0.03);
    d = smin(d, ellipsoid(x, y, z, side * 0.152, 0.545, 0, 0.018, 0.042, 0.028), 0.015);
  }
  // Soft, shallow eye sockets: the light models the eyes, no eyeballs.
  for (const side of [-1, 1]) d = smax(d, -sphere(x, y, z, side * 0.048, 0.567, 0.168, 0.024), 0.035);
  d = smin(d, capsule(x, y, z, 0, 0.585, 0.16, 0, 0.505, 0.205, 0.014), 0.025);
  d = smin(d, ellipsoid(x, y, z, 0, 0.5, 0.195, 0.026, 0.018, 0.022), 0.02);
  d = smin(d, ellipsoid(x, y, z, 0, 0.462, 0.168, f ? 0.042 : 0.04, f ? 0.013 : 0.01, 0.02), 0.012);
  d = smin(d, ellipsoid(x, y, z, 0, 0.443, 0.163, f ? 0.038 : 0.034, f ? 0.014 : 0.011, 0.02), 0.012);
  d = smin(d, capsule(x, y, z, 0, 0.43, -0.02, 0, 0.24, -0.01, f ? 0.056 : 0.066), 0.04);
  for (const side of [-1, 1]) {
    d = smin(d, capsule(x, y, z, side * 0.03, 0.3, -0.035, side * (f ? 0.19 : 0.22), 0.215, -0.02, f ? 0.045 : 0.055), 0.06);
    d = smin(d, ellipsoid(x, y, z, side * (f ? 0.215 : 0.245), 0.17, 0, f ? 0.075 : 0.09, 0.08, 0.085), 0.06);
  }
  d = smin(d, ellipsoid(x, y, z, 0, 0.06, 0.015, f ? 0.24 : 0.28, 0.2, f ? 0.12 : 0.13), 0.08);
  return Math.max(d, -0.02 - y);
}

/** The outward normal at a point (central differences). */
function normalAt(s: Sculpt, x: number, y: number, z: number): [number, number, number] {
  const e = 0.0015;
  const nx = bustDistance(s, x + e, y, z) - bustDistance(s, x - e, y, z);
  const ny = bustDistance(s, x, y + e, z) - bustDistance(s, x, y - e, z);
  const nz = bustDistance(s, x, y, z + e) - bustDistance(s, x, y, z - e);
  const length = Math.hypot(nx, ny, nz) || 1;
  return [nx / length, ny / length, nz / length];
}

function onEllipsoid(random: () => number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): [number, number, number] {
  const u = random() * 2 - 1;
  const theta = random() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  return [cx + rx * s * Math.cos(theta), cy + ry * u, cz + rz * s * Math.sin(theta)];
}

/**
 * The bust as packed points (STRIDE floats each), shuffled so any prefix is
 * an even subsample. A generator that yields between slices of work, so the
 * renderer can build it without holding up the window.
 */
export interface BustCloud {
  /** Points (STRIDE floats each), shuffled so any prefix is an even subsample. */
  readonly points: Float32Array;
  /** Hair strands as line segments (pairs of STRIDE-float vertices). */
  readonly strands: Float32Array;
}

function* cloudSteps(twin: PersonaId, bodyPoints: number): Generator<void, BustCloud> {
  const sculpt: Sculpt = { female: twin === 'vyomara' };
  const random = seeded(twin === 'vyom' ? 7 : 11);
  const out: number[] = [];
  const push = (x: number, y: number, z: number, n: readonly [number, number, number], kind: number): void => {
    out.push(x, y, z, n[0], n[1], n[2], kind, random());
  };
  const lines: number[] = [];
  /** A strand segment from (a) to (b), lit like the hair around it. */
  const segment = (a: readonly number[], b: readonly number[], n: readonly [number, number, number]): void => {
    const shade = random();
    lines.push(a[0]!, a[1]!, a[2]!, n[0], n[1], n[2], 1, shade, b[0]!, b[1]!, b[2]!, n[0], n[1], n[2], 1, shade);
  };

  // Body and face: random points pulled onto the surface along the gradient.
  for (let accepted = 0, guard = 0; accepted < bodyPoints && guard < bodyPoints * 4; guard += 1) {
    let x = (random() - 0.5) * 0.72;
    let y = -0.02 + random() * 0.86;
    let z = (random() - 0.5) * 0.48;
    let d = bustDistance(sculpt, x, y, z);
    for (let step = 0; step < 5 && Math.abs(d) > 0.0015; step += 1) {
      const n = normalAt(sculpt, x, y, z);
      x -= n[0] * d;
      y -= n[1] * d;
      z -= n[2] * d;
      d = bustDistance(sculpt, x, y, z);
    }
    if (Math.abs(d) > 0.003 || y < -0.02) continue;
    // The face carries the likeness: keep it dense, thin out the back and chest.
    const face = y > 0.38 && z > 0;
    if (!face && random() < 0.35) continue;
    push(x, y, z, normalAt(sculpt, x, y, z), 0);
    accepted += 1;
    if (accepted % 300 === 0) yield;
  }

  if (sculpt.female) {
    // A scalp layer with a centre parting, then strands that fall past the shoulders around the face.
    for (let i = 0; i < 2400; i += 1) {
      const [x, y, z] = onEllipsoid(random, 0, 0.64, -0.025, 0.172, 0.198, 0.208);
      const hairline = 0.66 + (z > 0 ? 0.22 * z : 0.65 * z);
      if (y < hairline || (z > 0.1 && y < 0.72) || Math.abs(x) < 0.006) continue;
      push(x, y, z, [x / 0.172, (y - 0.64) / 0.198, (z + 0.025) / 0.208], 1);
    }
    for (let root = 0; root < 330; root += 1) {
      let [x, y, z] = onEllipsoid(random, 0, 0.64, -0.025, 0.176, 0.2, 0.212);
      if (y < 0.6 || z > 0.12) { root -= 1; continue; }
      if (root % 12 === 0) yield;
      let dx = x * 0.5, dy = 0.1, dz = z * 0.5;
      let previous: readonly number[] = [x, y, z];
      const length = 0.02 + random() * 0.006;
      for (let step = 0; step < 34 && y > 0.1; step += 1) {
        dx = dx * 0.78; dy = dy * 0.78 - 0.22; dz = dz * 0.78 + (z < 0 ? -0.02 : 0);
        const norm = Math.hypot(dx, dy, dz) || 1;
        x += (dx / norm) * length; y += (dy / norm) * length; z += (dz / norm) * length;
        const d = bustDistance(sculpt, x, y, z);
        if (d < 0.014) {
          const n = normalAt(sculpt, x, y, z);
          x += n[0] * (0.014 - d); y += n[1] * (0.014 - d); z += n[2] * (0.014 - d);
        }
        // Keep the face clear: strands part around it and sweep back over the shoulders.
        if (z > -0.04 && Math.abs(x) < 0.17 && y < 0.68) { x += Math.sign(x || 1) * 0.03; z -= 0.012; }
        // A gentle wave along each strand.
        x += Math.sin(step * 0.45 + root * 1.7) * 0.0035;
        z += Math.cos(step * 0.4 + root * 2.3) * 0.0025;
        const n = normalAt(sculpt, x, y, z);
        if (step > 0) segment(previous, [x, y, z], n);
        previous = [x, y, z];
        for (let k = 0; k < 2; k += 1) {
          push(x + (random() - 0.5) * 0.006, y + (random() - 0.5) * 0.006, z + (random() - 0.5) * 0.006, n, 1);
        }
      }
    }
  } else {
    // Short hair: a shell over the crown, lower at the back than at the forehead.
    for (let i = 0; i < 4200; i += 1) {
      const [x, y, z] = onEllipsoid(random, 0, 0.645, -0.025, 0.17, 0.198, 0.21);
      const hairline = 0.66 + (z > 0 ? 0.25 * z : 0.65 * z);
      if (y < hairline || (z > 0.12 && y < 0.71)) continue;
      const lift = 1 + random() * 0.04;
      push(x * lift, 0.645 + (y - 0.645) * lift, -0.025 + (z + 0.025) * lift, [x / 0.17, (y - 0.645) / 0.198, (z + 0.025) / 0.21], 1);
    }
    // Short swept strands: from the hairline up and back over the crown.
    for (let i = 0; i < 260; i += 1) {
      const [x, y, z] = onEllipsoid(random, 0, 0.645, -0.025, 0.176, 0.204, 0.216);
      if (y < 0.66 + (z > 0 ? 0.25 * z : 0.65 * z)) { i -= 1; continue; }
      let point: readonly number[] = [x, y, z];
      for (let step = 0; step < 5; step += 1) {
        const [px, py, pz] = point as [number, number, number];
        const next = [px * 1.004, py + 0.01 * (1 - step / 6), pz - 0.016];
        const scale = Math.hypot(next[0]! / 0.176, (next[1]! - 0.645) / 0.204, (next[2]! + 0.025) / 0.216);
        const onShell = [next[0]! / scale, 0.645 + (next[1]! - 0.645) / scale, -0.025 + (next[2]! + 0.025) / scale];
        segment(point, onShell, [onShell[0]! / 0.176, (onShell[1]! - 0.645) / 0.204, (onShell[2]! + 0.025) / 0.216]);
        point = onShell;
      }
    }
  }

  // Dust: faint motes drifting around the figure.
  for (let i = 0; i < 700; i += 1) {
    const [x, y, z] = onEllipsoid(random, 0, 0.42, 0, 0.42 + random() * 0.08, 0.46 + random() * 0.06, 0.3);
    push(x, y, z, [0, 0, 1], 3);
  }

  // Shuffle whole points, so drawing the first N gives an even subsample.
  const count = out.length / STRIDE;
  const packed = new Float32Array(out);
  for (let i = count - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    for (let k = 0; k < STRIDE; k += 1) {
      const a = packed[i * STRIDE + k]!;
      packed[i * STRIDE + k] = packed[j * STRIDE + k]!;
      packed[j * STRIDE + k] = a;
    }
  }
  return { points: packed, strands: new Float32Array(lines) };
}

/** The whole cloud at once (tests and tools). */
export function bustCloud(twin: PersonaId, bodyPoints = 15000): BustCloud {
  const steps = cloudSteps(twin, bodyPoints);
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}

const cache = new Map<PersonaId, Promise<BustCloud>>();

/** The twin's cloud, built once in slices of about 6 ms so the window stays responsive. */
export function cloudFor(twin: PersonaId): Promise<BustCloud> {
  let cloud = cache.get(twin);
  if (!cloud) {
    cloud = new Promise(resolve => {
      const steps = cloudSteps(twin, 15000);
      const slice = (): void => {
        const until = performance.now() + 6;
        for (;;) {
          const next = steps.next();
          if (next.done) { resolve(next.value); return; }
          if (performance.now() >= until) break;
        }
        setTimeout(slice, 0);
      };
      setTimeout(slice, 0);
    });
    cache.set(twin, cloud);
  }
  return cloud;
}
