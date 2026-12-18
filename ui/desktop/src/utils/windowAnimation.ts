import type { App, BrowserWindow } from 'electron';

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
