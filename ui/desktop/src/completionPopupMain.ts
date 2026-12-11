import { Notification, type BrowserWindow } from 'electron';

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
