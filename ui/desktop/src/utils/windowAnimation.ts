import type { App, BrowserWindow, Rectangle } from 'electron';

// In Windows Sandbox without vGPU, D3D11 can fail while React still reports
// ready. Electron must select software rendering before its ready event.
export function configureWindowRendering(
  app: Pick<App, 'disableHardwareAcceleration'>,
  platform: typeof process.platform,
  username: string | undefined
) {
  if (platform !== 'win32' || username?.toLowerCase() !== 'wdagutilityaccount') return 'default';
  app.disableHardwareAcceleration();
  return 'windows-sandbox-software';
}

// Focus is not visibility: the control overlay never focuses, and the chat can
// remain visible while another app receives input. Keep those frames updating,
// but let Chromium throttle hidden/minimized windows again.
export function maintainVisibleWindowFrames(window: BrowserWindow) {
  const sync = () => {
    if (window.isDestroyed()) return;
    window.webContents.setBackgroundThrottling(!window.isVisible() || window.isMinimized());
  };
  window.on('show', sync);
  window.on('hide', sync);
  window.on('minimize', sync);
  window.on('restore', sync);
  sync();
}

// At fractional Windows display scales the constructor can enlarge saved
// outer bounds. Reapply them before state tracking starts, then compensate
// for the final physical-to-logical pixel rounding once, never on user resize.
export function restoreSavedWindowSize(
  window: Pick<BrowserWindow, 'getBounds' | 'setBounds'>,
  { x, y, width, height }: Rectangle
) {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return;
  const initial = window.getBounds();
  if (initial.width === width && initial.height === height) return;

  window.setBounds({ width, height });
  const restored = window.getBounds();
  const dx = restored.width - width;
  const dy = restored.height - height;
  if ((dx || dy) && Math.abs(dx) <= 1 && Math.abs(dy) <= 1) {
    window.setBounds({ width: width - dx, height: height - dy });
  }
}

// For packaged file: pages Chromium can select a different zoom when the hash
// changes. The renderer may only show that change on its next resize.
export function maintainWindowZoom(window: BrowserWindow, readPercent: () => number) {
  const contents = window.webContents;
  const sync = () => {
    if (contents.isDestroyed()) return;
    const factor = readPercent() / 100;
    if (Math.abs(contents.getZoomFactor() - factor) > 0.00001) {
      contents.setZoomFactor(factor);
    }
  };
  // Reload restores the zoom from window creation. A route change before
  // load finishes can mask that stale scale in getZoomFactor().
  contents.on('dom-ready', sync);
  contents.on('did-finish-load', sync);
  contents.on('did-navigate-in-page', (_event, _url, isMainFrame) => {
    if (isMainFrame) sync();
  });
}
