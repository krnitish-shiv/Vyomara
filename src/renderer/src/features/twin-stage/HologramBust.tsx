/**
 * A twin as an ethereal hologram (the sculpted cloud from hologram-geometry.ts)
 * drawn with WebGL in three additive passes: a soft volumetric haze of wide
 * Gaussian points, fine points that catch a key light from the front right
 * (cheek, brow, nose, shoulder line) with a rim light at the silhouette, and
 * glowing hair strands as lines; faint dust drifts around it. It sways slowly
 * and brightens and stirs while the twin speaks. Frames are capped (about 15 a
 * second dimmed, 25 active, 30 speaking) so the model keeps the GPU; reduced
 * motion draws one still frame.
 */
import { useEffect, useRef } from 'react';
import type { PersonaId } from '../../../../core/persona.ts';
import { cloudFor, STRIDE, type BustCloud } from './hologram-geometry.ts';
import './hologram.css';

export type BustState = 'idle' | 'active' | 'speaking' | 'dim';

/** Shadow colour and lit colour per twin. */
const PALETTE: Readonly<Record<PersonaId, { readonly dark: readonly [number, number, number]; readonly lit: readonly [number, number, number] }>> = {
  vyom: { dark: [0.1, 0.28, 0.55], lit: [0.78, 0.93, 1] },
  vyomara: { dark: [0.3, 0.16, 0.56], lit: [0.98, 0.84, 1] },
};

const VERTEX = `
attribute vec3 aPos; attribute vec3 aNormal; attribute float aKind; attribute float aRand;
uniform float uYaw; uniform float uTime; uniform float uVoice; uniform float uBright; uniform float uPx; uniform float uMode; uniform float uGain;
uniform vec3 uDark; uniform vec3 uLit;
varying vec3 vColor; varying float vAlpha;
void main() {
  vec3 p = aPos - vec3(0.0, 0.42, 0.0);
  float stir = 0.0018 + uVoice * 0.006;
  if (aKind > 2.5) stir = 0.02;
  p += stir * vec3(sin(uTime * 0.9 + aRand * 40.0), sin(uTime * 0.7 + aRand * 31.0), sin(uTime * 0.8 + aRand * 17.0));
  if (aKind > 0.5 && aKind < 1.5) p.x += sin(uTime * 0.8 + aPos.y * 9.0) * 0.004 * (0.75 - aPos.y);
  float c = cos(uYaw); float s = sin(uYaw);
  vec3 r = vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
  vec3 n = normalize(vec3(c * aNormal.x + s * aNormal.z, aNormal.y, -s * aNormal.x + c * aNormal.z));
  float w = 2.4 - r.z;
  gl_Position = vec4(r.x * 4.0 / w, r.y * 4.0 / w - 0.04, 0.0, 1.0);

  vec3 key = normalize(vec3(0.62, 0.32, 0.72));
  float diffuse = max(dot(n, key), 0.0);
  float rim = pow(1.0 - abs(n.z), 2.5);
  float light = 0.04 + 0.95 * pow(diffuse, 2.4) + 0.45 * rim;
  if (aKind > 0.5 && aKind < 1.5) light = 0.18 + 0.7 * pow(diffuse, 1.6) + 0.4 * rim;
  float focus = abs(r.z - 0.1);

  float alpha;
  float size;
  if (uMode < 0.5) {
    // Haze: wide, faint, soft.
    size = uPx * 10.0;
    alpha = (0.012 + 0.05 * light) * (aKind > 2.5 ? 0.0 : 1.0);
  } else if (uMode < 1.5) {
    // Detail: fine points that only show where light falls.
    size = uPx * (1.0 + focus * 3.0);
    alpha = 0.55 * light * light / (1.0 + focus * 4.0);
    if (aKind > 2.5) { size = uPx * 1.3; alpha = 0.25 * (0.5 + 0.5 * sin(uTime * 2.3 + aRand * 30.0)); }
  } else {
    // Strands.
    size = 1.0;
    alpha = (0.05 + 0.3 * light) * (0.6 + 0.4 * aRand);
  }
  gl_PointSize = size;
  // The figure dissolves towards the bottom instead of ending at a hard edge; the chest stays quieter than the face.
  float fade = aKind > 2.5 ? 1.0 : smoothstep(-0.02, 0.3, aPos.y) * (aPos.y < 0.33 ? 0.7 : 1.0);
  vAlpha = alpha * uBright * fade * uGain;
  vColor = mix(uDark, uLit, clamp(light, 0.0, 1.0));
}`;

const FRAGMENT = `
precision highp float;
uniform float uMode;
varying vec3 vColor; varying float vAlpha;
void main() {
  float a = vAlpha;
  if (uMode < 1.5) {
    vec2 d = gl_PointCoord - 0.5;
    float r = dot(d, d) * 4.0;
    if (r > 1.0) discard;
    a *= uMode < 0.5 ? exp(-r * 3.5) : (1.0 - r) * (1.0 - r);
  }
  gl_FragColor = vec4(vColor * a, a);
}`;

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | undefined {
  const shader = gl.createShader(type);
  if (!shader) return undefined;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  console.error('Hologram shader did not compile:', gl.getShaderInfoLog(shader));
  return undefined;
}

const BRIGHTNESS: Readonly<Record<BustState, number>> = { dim: 0.42, idle: 0.8, active: 1, speaking: 1.3 };
const INTERVAL: Readonly<Record<BustState, number>> = { dim: 66, idle: 50, active: 40, speaking: 33 };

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
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    void cloudFor(props.twin).then(cloud => {
      if (!cancelled) cleanup = start(cloud);
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [props.twin, props.size, stillKey]);

  /** Sets up WebGL for the built cloud and runs the frame loop; returns the teardown. */
  function start(cloud: BustCloud): (() => void) | undefined {
    const element = canvas.current;
    if (!element) return undefined;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    element.width = Math.round(props.size * ratio);
    element.height = Math.round(props.size * ratio);
    const gl = element.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true });
    if (!gl) return undefined;
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vertex || !fragment || !program) return undefined;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error('Hologram shaders did not link:', gl.getProgramInfoLog(program));
      return undefined;
    }
    gl.useProgram(program);

    const small = props.size < 120;
    const pointTotal = cloud.points.length / STRIDE;
    // The clouds are shuffled, so a prefix is an even subsample.
    const detailCount = small ? Math.min(pointTotal, 7000) : pointTotal;
    const hazeCount = Math.min(pointTotal, small ? 1500 : 6000);
    const strandCount = cloud.strands.length / STRIDE;
    const pointBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pointBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, cloud.points, gl.STATIC_DRAW);
    const strandBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, strandBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, cloud.strands, gl.STATIC_DRAW);

    const locations = ['aPos', 'aNormal', 'aKind', 'aRand'].map(name => gl.getAttribLocation(program, name));
    const bind = (buffer: WebGLBuffer | null): void => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      const sizes = [3, 3, 1, 1];
      const offsets = [0, 3, 6, 7];
      locations.forEach((location, index) => {
        if (location < 0) return;
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, sizes[index]!, gl.FLOAT, false, STRIDE * 4, offsets[index]! * 4);
      });
    };
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    const uYaw = uniform('uYaw'), uTime = uniform('uTime'), uVoice = uniform('uVoice'), uBright = uniform('uBright'), uMode = uniform('uMode');
    const palette = PALETTE[props.twin];
    gl.uniform3f(uniform('uDark'), palette.dark[0], palette.dark[1], palette.dark[2]);
    gl.uniform3f(uniform('uLit'), palette.lit[0], palette.lit[1], palette.lit[2]);
    gl.uniform1f(uniform('uPx'), Math.max(1, ratio * Math.sqrt(props.size / 190) * (small ? 0.9 : 1.1)));
    // Smaller busts have fewer pixels per feature: lift their light so they read as clearly as large ones.
    gl.uniform1f(uniform('uGain'), Math.min(1.9, Math.max(1, Math.pow(200 / props.size, 0.8))));
    gl.viewport(0, 0, element.width, element.height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.clearColor(0, 0, 0, 0);

    const phase = props.twin === 'vyom' ? 0 : 1.9;
    const still = reducedMotion();
    let frame = 0;
    let last = 0;
    const draw = (time: number): void => {
      const state = stateRef.current;
      const t = time / 1000;
      gl.uniform1f(uYaw, still ? (props.twin === 'vyom' ? 0.3 : -0.3) : -0.15 + Math.sin(t * 0.22 + phase) * 0.45);
      gl.uniform1f(uTime, t);
      gl.uniform1f(uVoice, state === 'speaking' ? 0.5 + 0.5 * Math.abs(Math.sin(t * 9)) : 0);
      gl.uniform1f(uBright, BRIGHTNESS[state]);
      gl.clear(gl.COLOR_BUFFER_BIT);
      bind(pointBuffer);
      gl.uniform1f(uMode, 0);
      gl.drawArrays(gl.POINTS, 0, hazeCount);
      gl.uniform1f(uMode, 1);
      gl.drawArrays(gl.POINTS, 0, detailCount);
      if (strandCount > 0) {
        bind(strandBuffer);
        gl.uniform1f(uMode, 2);
        gl.drawArrays(gl.LINES, 0, strandCount);
      }
    };
    const loop = (time: number): void => {
      frame = window.requestAnimationFrame(loop);
      if (document.hidden || time - last < INTERVAL[stateRef.current]) return;
      last = time;
      draw(time);
    };
    if (still) draw(0);
    else frame = window.requestAnimationFrame(loop);
    element.dataset.drawn = 'true';
    return () => {
      window.cancelAnimationFrame(frame);
      gl.deleteBuffer(pointBuffer);
      gl.deleteBuffer(strandBuffer);
      gl.deleteProgram(program);
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
    };
  }

  return (
    <canvas
      ref={canvas}
      className={`hologram-bust hologram-bust-${props.twin} hologram-bust-${props.state}${props.className ? ` ${props.className}` : ''}`}
      style={{ width: props.size, height: props.size }}
      aria-hidden="true"
    />
  );
}
