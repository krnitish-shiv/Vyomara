/** Loading the renderer into a window, and pausing its animations while nobody looks at it. */
import type { BrowserWindow } from 'electron';
import { fileURLToPath } from 'node:url';

export function loadRenderer(window: BrowserWindow, hash?: string): Promise<void> {
  const rendererUrl = process.env.ELECTRON_RENDERER_URL;
  return rendererUrl
    ? window.loadURL(hash ? `${rendererUrl}#${hash}` : rendererUrl)
    : window.loadFile(fileURLToPath(new URL('../renderer/index.html', import.meta.url)), hash ? { hash } : {});
}

/**
 * Pause CSS animations in a window nobody is looking at. Every animated
 * frame redraws the window on the GPU, and measured on an M4 Pro that made
 * the local model ~8% slower to read and ~10% slower to write.
 */
export const pausedAnimations = new WeakMap<BrowserWindow, Promise<string>>();
const PAUSE_ALL = '*, *::before, *::after { animation-play-state: paused !important; }';
const PAUSE_DECORATION = '*:not(.thinking-mark, .thinking-mark *), *::before, *::after { animation-play-state: paused !important; }';

/** The UI smoke test checks motion while another app may hold focus; it turns pausing off. */
const KEEP_ANIMATIONS = process.env.VYOMARA_KEEP_ANIMATIONS === '1';

export function pauseAnimations(window: BrowserWindow, paused: boolean, keepThinking = false): void {
  if (window.isDestroyed() || KEEP_ANIMATIONS) return;
  const key = pausedAnimations.get(window);
  if (paused && key === undefined) {
    pausedAnimations.set(window, window.webContents.insertCSS(keepThinking ? PAUSE_DECORATION : PAUSE_ALL));
  } else if (!paused && key !== undefined) {
    pausedAnimations.delete(window);
    void key.then(css => window.isDestroyed() ? undefined : window.webContents.removeInsertedCSS(css)).catch(() => undefined);
  }
}
