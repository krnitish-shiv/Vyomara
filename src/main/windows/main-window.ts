/**
 * The main Vyomara window: secure renderer settings, hide-on-close (voice and
 * Mini Vyom keep working), Mini Vyom show/hide rules, paused animations while
 * unseen, and interface zoom for the window's size and screen.
 */
import { BrowserWindow, dialog, screen } from 'electron';
import { fileURLToPath } from 'node:url';
import { uiZoomFor } from '../../desktop/ui-scale.ts';
import type { PipWindow } from './pip-window.ts';
import { loadRenderer, pauseAnimations, pausedAnimations } from './renderer.ts';

export interface MainWindowDeps {
  readonly quitting: () => boolean;
  readonly pip: PipWindow;
  /** The window was closed for good (not hidden). */
  readonly onClosed: (window: BrowserWindow) => void;
}

export function createMainWindow(deps: MainWindowDeps): BrowserWindow {
  const window = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 760,
    minHeight: 600,
    title: 'Vyomara',
    backgroundColor: '#0d1117',
    webPreferences: {
      preload: fileURLToPath(new URL('../preload/index.cjs', import.meta.url)),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      // The conversation keeps running (voice, approvals) while the window is hidden.
      backgroundThrottling: false,
    },
  });
  // Closing hides the window so voice and the mini window keep working; Cmd+Q quits.
  window.on('close', event => {
    if (deps.quitting() || process.platform !== 'darwin') return;
    event.preventDefault();
    window.hide();
  });
  window.on('hide', () => deps.pip.show());
  window.on('minimize', () => deps.pip.show());
  window.on('blur', () => deps.pip.show());
  window.on('show', () => deps.pip.hideIfMainActive());
  window.on('restore', () => deps.pip.hideIfMainActive());
  window.on('focus', () => deps.pip.hideIfMainActive());
  // While the user is in another app, only the thinking mark keeps moving.
  const decorate = (): void => pauseAnimations(window, !window.isFocused() || !window.isVisible() || window.isMinimized(), true);
  for (const name of ['hide', 'minimize', 'blur', 'show', 'restore', 'focus'] as const) window.on(name as 'hide', decorate);
  // A reload drops inserted CSS.
  window.webContents.on('did-finish-load', () => { pausedAnimations.delete(window); decorate(); });
  window.webContents.on('preload-error', () => {
    console.error(JSON.stringify({ event: 'desktop.preload-failed', code: 'secure-bridge-unavailable' }));
    dialog.showErrorBox(
      'Vyomara could not start',
      'The secure desktop bridge failed to load. Restart Vyomara after updating the application.',
    );
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  // Scale the interface for the window's size and its screen: maximized on an
  // external monitor everything grows; back on the laptop it returns to 1x.
  let scaleTimer: ReturnType<typeof setTimeout> | undefined;
  const rescale = (): void => {
    if (window.isDestroyed()) return;
    const [width = 0, height = 0] = window.getContentSize();
    const zoom = uiZoomFor({ width, height }, screen.getDisplayMatching(window.getBounds()).workAreaSize);
    if (Math.abs(window.webContents.getZoomFactor() - zoom) > 0.001) window.webContents.setZoomFactor(zoom);
  };
  const scheduleRescale = (): void => {
    if (scaleTimer) clearTimeout(scaleTimer);
    scaleTimer = setTimeout(rescale, 120);
  };
  for (const name of ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen'] as const) window.on(name as 'resize', scheduleRescale);
  window.webContents.on('did-finish-load', rescale);
  screen.on('display-metrics-changed', scheduleRescale);
  screen.on('display-added', scheduleRescale);
  screen.on('display-removed', scheduleRescale);
  window.once('closed', () => {
    screen.removeListener('display-metrics-changed', scheduleRescale);
    screen.removeListener('display-added', scheduleRescale);
    screen.removeListener('display-removed', scheduleRescale);
  });
  window.on('closed', () => deps.onClosed(window));

  void loadRenderer(window).catch(() => {
    dialog.showErrorBox(
      'Vyomara could not start',
      'The desktop interface could not be loaded. Restart Vyomara after updating the application.',
    );
  });
  return window;
}
