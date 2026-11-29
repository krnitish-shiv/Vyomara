# main/windows

Window code for the main process.

- `renderer.ts`: `loadRenderer` (dev server or built files) and `pauseAnimations` (no GPU time for windows nobody sees).
- `pip-window.ts`: `PipWindow`, the Mini Vyom window (position, on/off, show/hide rules).

Step R6 moves the main window here too (`main-window.ts`).
