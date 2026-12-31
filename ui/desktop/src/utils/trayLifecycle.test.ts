import { EventEmitter } from 'node:events';
import type { App, BrowserWindow } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { confirmTaskExit, registerTrayLifecycle } from './trayLifecycle';

describe('confirming an app quit during a live task', () => {
  const translate = (_: string, zh: string) => zh;
  const chat = (focused = false, hidden = false) => ({
    isDestroyed: () => false, isVisible: () => !hidden, isMinimized: () => false, isFocused: () => focused,
  } as BrowserWindow);

  it('keeps the decision pending on the active chat until the async dialog resolves', async () => {
    const active = chat(true);
    const dialog = { showMessageBox: vi.fn() };
    let dismiss!: (value: { response: number }) => void;
    dialog.showMessageBox.mockReturnValue(new Promise(resolve => { dismiss = resolve; }));
    const done = vi.fn();
    const result = confirmTaskExit('busy', [chat(), active], dialog, translate).then(done);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    expect(dialog.showMessageBox).toHaveBeenCalledWith(active, expect.objectContaining({
      defaultId: 0, cancelId: 0, buttons: ['取消', '仍然退出'],
    }));
    dismiss({ response: 0 });
    await result;
    expect(done).toHaveBeenCalledWith(false);
  });

  it('never attaches to a hidden window and only quits on explicit confirmation if status is unavailable', async () => {
    const dialog = { showMessageBox: vi.fn().mockResolvedValueOnce({ response: 1 }).mockRejectedValueOnce(new Error()) };
    const windows = [chat(false, true)];
    await expect(confirmTaskExit('idle', windows, dialog, translate)).resolves.toBe(true);
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
    await expect(confirmTaskExit('unknown', windows, dialog, translate)).resolves.toBe(true);
    expect(dialog.showMessageBox).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('无法确认') }));
    await expect(confirmTaskExit('busy', windows, dialog, translate)).resolves.toBe(false);
  });
});

function fixture(platform = 'win32') {
  const app = Object.assign(new EventEmitter(), { quit: vi.fn() });
  let tray = true;
  let approved = false;
  const attach = registerTrayLifecycle(app as unknown as App, () => tray, platform, () => approved, () => true);
  const window = Object.assign(new EventEmitter(), { hide: vi.fn() });
  attach(window as unknown as BrowserWindow);
  const close = () => {
    const event = { preventDefault: vi.fn() };
    window.emit('close', event);
    return event;
  };
  return { app, window, attach, close, approve: () => { approved = true; }, setTray: (value: boolean) => { tray = value; } };
}

describe('Windows close to tray', () => {
  it('keeps the chat window alive across repeated closes without quitting', () => {
    const f = fixture();
    expect(f.close().preventDefault).toHaveBeenCalledOnce();
    expect(f.close().preventDefault).toHaveBeenCalledOnce();
    expect(f.window.hide).toHaveBeenCalledTimes(2);
    f.app.emit('window-all-closed');
    expect(f.app.quit).not.toHaveBeenCalled();
  });

  it('allows explicit quit, including a deferred backend shutdown and second quit', () => {
    const f = fixture();
    f.close();
    f.window.hide.mockClear();
    f.approve();
    expect(f.close().preventDefault).not.toHaveBeenCalled();
    f.app.emit('before-quit');
    expect(f.close().preventDefault).not.toHaveBeenCalled();
    expect(f.window.hide).not.toHaveBeenCalled();
  });

  it('uses current tray availability and never hides without a working tray', () => {
    const f = fixture();
    f.setTray(false);
    expect(f.close().preventDefault).toHaveBeenCalledOnce();
    expect(f.app.quit).toHaveBeenCalledOnce();
    f.setTray(true);
    expect(f.close().preventDefault).toHaveBeenCalledOnce();
  });

  it.each(['query-session-end', 'session-end'])('does not block Windows %s', (event) => {
    const f = fixture();
    f.window.emit(event);
    expect(f.close().preventDefault).not.toHaveBeenCalled();
    expect(f.window.hide).not.toHaveBeenCalled();
  });

  it('handles multiple main windows independently', () => {
    const f = fixture();
    const other = Object.assign(new EventEmitter(), { hide: vi.fn() });
    f.attach(other as unknown as BrowserWindow);
    f.close();
    expect(other.hide).not.toHaveBeenCalled();
    f.approve();
    const event = { preventDefault: vi.fn() };
    other.emit('close', event);
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('preserves macOS native window-close behavior', () => {
    const f = fixture('darwin');
    expect(f.close().preventDefault).not.toHaveBeenCalled();
    expect(f.window.hide).not.toHaveBeenCalled();
  });

  it('leaves the approved macOS restart to the updater even without a menu bar icon', () => {
    const f = fixture('darwin');
    f.setTray(false);
    f.approve();
    expect(f.close().preventDefault).not.toHaveBeenCalled();
    f.app.emit('window-all-closed');
    expect(f.app.quit).not.toHaveBeenCalled();
  });

  it('still requests normal quit when the last macOS window closes without a tray', () => {
    const f = fixture('darwin');
    f.setTray(false);
    f.app.emit('window-all-closed');
    expect(f.app.quit).toHaveBeenCalledOnce();
  });
});
