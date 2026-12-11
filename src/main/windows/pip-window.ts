/**
 * Mini Vyom: the small always-on-top window shown over other apps while the
 * main window is not in front (if the owner turned it on). Remembers its
 * position (`pip.json`) and the on/off choice (`pip-settings.json`).
 */
import { BrowserWindow, screen } from 'electron';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRenderer, pauseAnimations, pausedAnimations } from './renderer.ts';

export const PIP_SIZE = { width: 384, height: 136 };

export interface PipDeps {
  readonly dataFolder: string;
  readonly mainWindow: () => BrowserWindow | undefined;
  readonly quitting: () => boolean;
  /** The window title: the active twin's name. */
  readonly title: () => string;
}

export class PipWindow {
  window: BrowserWindow | undefined;
  /** The owner's choice in the sidebar: show the mini window over other apps, or never. */
  enabled = false;
  /** The last state the main window sent, replayed when the mini window loads. */
  lastState: unknown;
  readonly #deps: PipDeps;
  readonly #positionPath: string;
  readonly #settingsPath: string;

  constructor(deps: PipDeps) {
    this.#deps = deps;
    this.#positionPath = join(deps.dataFolder, 'pip.json');
    this.#settingsPath = join(deps.dataFolder, 'pip-settings.json');
  }

  get alive(): boolean {
    return this.window !== undefined && !this.window.isDestroyed();
  }

  async loadEnabled(): Promise<void> {
    try {
      const value: unknown = JSON.parse(await readFile(this.#settingsPath, 'utf8'));
      this.enabled = typeof value === 'object' && value !== null && (value as { enabled?: unknown }).enabled === true;
    } catch {
      this.enabled = false;
    }
  }

  async setEnabled(enabled: boolean): Promise<void> {
    this.enabled = enabled;
    if (!enabled && this.alive) this.window!.hide();
    await writeFile(this.#settingsPath, JSON.stringify({ enabled }), { encoding: 'utf8', mode: 0o600 }).catch(() => undefined);
  }

  /** Show it, but only while Vyomara itself is not in front. */
  show(): void {
    if (!this.enabled || !this.alive || this.#deps.quitting()) return;
    const main = this.#deps.mainWindow();
    if (main && !main.isDestroyed() && main.isVisible() && !main.isMinimized() && main.isFocused()) return;
    if (!this.window!.isVisible()) this.window!.showInactive();
  }

  hideIfMainActive(): void {
    if (!this.alive) return;
    const main = this.#deps.mainWindow();
    if (main && main.isVisible() && !main.isMinimized()) this.window!.hide();
  }

  setTitle(title: string): void {
    if (this.alive) this.window!.setTitle(title);
  }

  /** Forwards the main window's state (listening, speaking, caption…) to the mini window. */
  sendState(state: unknown): void {
    this.lastState = state;
    if (this.alive) this.window!.webContents.send('vyomara:pip-state', state);
  }

  destroy(): void {
    this.window?.destroy();
  }

  async create(): Promise<void> {
    const area = screen.getPrimaryDisplay().workArea;
    const position = await this.#readPosition() ??
      { x: area.x + area.width - PIP_SIZE.width - 24, y: area.y + area.height - PIP_SIZE.height - 24 };
    const window = new BrowserWindow({
      ...PIP_SIZE,
      ...position,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      fullscreenable: false,
      minimizable: false,
      maximizable: false,
      skipTaskbar: true,
      hasShadow: true,
      alwaysOnTop: true,
      // Not a macOS "panel": panels hide whenever Vyomara is not the active app,
      // which is exactly when the mini window is needed. It is shown inactive instead.
      title: this.#deps.title(),
      // Native frosted glass behind the card on macOS.
      ...(process.platform === 'darwin' ? { vibrancy: 'hud' as const, visualEffectState: 'active' as const } : {}),
      roundedCorners: true,
      webPreferences: {
        preload: fileURLToPath(new URL('../preload/index.cjs', import.meta.url)),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    });
    window.setAlwaysOnTop(true, 'floating');
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.on('did-finish-load', () => {
      if (this.lastState !== undefined) window.webContents.send('vyomara:pip-state', this.lastState);
    });
    window.on('moved', () => {
      const [x, y] = window.getPosition();
      void writeFile(this.#positionPath, JSON.stringify({ x, y }), { encoding: 'utf8', mode: 0o600 }).catch(() => undefined);
    });
    window.on('closed', () => {
      if (this.window === window) this.window = undefined;
    });
    // A hidden mini window would otherwise keep animating and take GPU time from the model.
    window.on('show', () => pauseAnimations(window, false));
    window.on('hide', () => pauseAnimations(window, true));
    window.webContents.on('did-finish-load', () => { pausedAnimations.delete(window); pauseAnimations(window, !window.isVisible()); });
    await loadRenderer(window, 'pip');
    this.window = window;
  }

  async #readPosition(): Promise<{ x: number; y: number } | undefined> {
    try {
      const value: unknown = JSON.parse(await readFile(this.#positionPath, 'utf8'));
      if (typeof value === 'object' && value !== null && 'x' in value && 'y' in value &&
          Number.isSafeInteger(value.x) && Number.isSafeInteger(value.y)) {
        const position = { x: value.x as number, y: value.y as number };
        // Ignore positions on a display that is no longer connected.
        const visible = screen.getAllDisplays().some(display =>
          position.x >= display.workArea.x && position.y >= display.workArea.y &&
          position.x + PIP_SIZE.width <= display.workArea.x + display.workArea.width &&
          position.y + PIP_SIZE.height <= display.workArea.y + display.workArea.height);
        return visible ? position : undefined;
      }
    } catch {
      // No saved position yet.
    }
    return undefined;
  }
}
