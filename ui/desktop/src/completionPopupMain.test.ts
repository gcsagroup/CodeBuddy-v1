import { EventEmitter } from 'node:events';
import type { BrowserWindow } from 'electron';
import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ notifications: [] as Array<EventEmitter & { show: ReturnType<typeof vi.fn> }>, windows: vi.fn() }));
vi.mock('electron', () => ({
  BrowserWindow: mocks.windows,
  Notification: class extends EventEmitter {
    show = vi.fn();
    constructor(public options: unknown) { super(); mocks.notifications.push(this); }
  },
}));
import { isChatInForeground, showCompletionNotification } from './completionPopupMain';
const notice = { sessionId: 'finished-chat', title: 'Completed', body: 'Ready' };
beforeEach(() => { mocks.notifications.length = 0; vi.clearAllMocks(); });
it('uses a native notification without creating a window or sending an in-app banner', () => {
  const owner = { webContents: { send: vi.fn() } };
  showCompletionNotification(owner as unknown as BrowserWindow, notice, vi.fn());
  expect(mocks.notifications).toHaveLength(1);
  expect(mocks.notifications[0].show).toHaveBeenCalledOnce();
  expect(mocks.windows).not.toHaveBeenCalled();
  expect(owner.webContents.send).not.toHaveBeenCalled();
});
it('restores the owner and opens the completed conversation only when clicked', () => {
  const owner = { isDestroyed: () => false, isMinimized: () => true, restore: vi.fn(), show: vi.fn(), focus: vi.fn(), webContents: { send: vi.fn() } };
  showCompletionNotification(owner as unknown as BrowserWindow, notice, vi.fn());
  mocks.notifications[0].emit('click');
  expect(owner.restore).toHaveBeenCalledOnce();
  expect(owner.show).toHaveBeenCalledOnce();
  expect(owner.focus).toHaveBeenCalledOnce();
  expect(owner.webContents.send).toHaveBeenCalledExactlyOnceWith('pet-open-session', 'finished-chat');
});
it('does not reopen a destroyed owner and reports native failures without an overlay fallback', () => {
  const owner = { isDestroyed: () => true, show: vi.fn() };
  const failed = vi.fn();
  showCompletionNotification(owner as unknown as BrowserWindow, notice, failed);
  mocks.notifications[0].emit('click');
  mocks.notifications[0].emit('failed', {}, 'OS rejected notification');
  expect(owner.show).not.toHaveBeenCalled();
  expect(failed).toHaveBeenCalledWith('OS rejected notification');
  expect(mocks.windows).not.toHaveBeenCalled();
});

it.each([
  ['/codepro/pair?resumeSessionId=a', true, false, true, true],
  ['/pair?resumeSessionId=a', true, false, true, true],
  ['/codepro/pair?resumeSessionId=b', true, false, true, false],
  ['/codepro/settings?resumeSessionId=a', true, false, true, false],
  ['/codepro/pair?resumeSessionId=a', false, false, true, false],
  ['/codepro/pair?resumeSessionId=a', true, true, true, false],
  ['/codepro/pair?resumeSessionId=a', true, false, false, false],
] as const)('checks the actual foreground chat %s focused=%s minimized=%s visible=%s', (route, focus, minimized, visible, expected) => {
  const win = { webContents: { getURL: () => 'file:///app.html#' + route },
    isFocused: () => focus, isMinimized: () => minimized, isVisible: () => visible };
  expect(isChatInForeground(win as unknown as BrowserWindow, 'a')).toBe(expected);
});
