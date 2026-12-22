import { Notification, type BrowserWindow } from 'electron';

// The active chat is selected by the hash router. Other routes can retain
// a session in the background, including when the settings screen is open.
export function isChatInForeground(win: BrowserWindow, sessionId: string): boolean {
  if (!win.isFocused() || win.isMinimized() || !win.isVisible()) return false;
  const hash = win.webContents.getURL().split('#')[1];
  if (!hash) return false;
  const [path, search] = hash.split('?');
  return (path === '/pair' || path === '/codepro/pair') &&
    new URLSearchParams(search).get('resumeSessionId') === sessionId;
}

// Let the operating system own placement, duration and notification history.
export function showCompletionNotification(
  owner: BrowserWindow | null,
  notice: { sessionId?: string; title: string; body: string },
  onFailure: (reason: string) => void,
) {
  const notification = new Notification({ title: notice.title, body: notice.body });
  notification.on('click', () => {
    if (!owner || owner.isDestroyed()) return;
    if (owner.isMinimized()) owner.restore();
    owner.show();
    owner.focus();
    if (notice.sessionId) owner.webContents.send('pet-open-session', notice.sessionId);
  });
  notification.on('failed', (_event, reason) => onFailure(reason));
  notification.show();
}
