import type { App, BrowserWindow, Dialog, MessageBoxOptions } from 'electron';

// A synchronous native prompt blocks Electron's main loop, including the IPC
// that services active desktop requests and the user's handback controls.
export async function confirmTaskExit(
  activity: 'busy' | 'idle' | 'unknown',
  windows: Iterable<BrowserWindow>,
  dialog: Pick<Dialog, 'showMessageBox'>,
  translate: (english: string, simplified: string, traditional: string) => string
): Promise<boolean> {
  if (activity === 'idle') return true;
  const visible = [...windows].filter(w => !w.isDestroyed() && w.isVisible() && !w.isMinimized());
  const owner = visible.find(w => w.isFocused()) ?? visible[0];
  const options: MessageBoxOptions = {
    type: 'warning', title: 'CodeBuddy',
    message: activity === 'unknown'
      ? translate('Task status is unavailable. Quit CodeBuddy?', '暂时无法确认任务状态，仍要退出吗？', '暫時無法確認任務狀態，仍要結束嗎？')
      : translate('A task is running. Quit CodeBuddy?', '有任务正在执行，确认要退出吗？', '有任務正在執行，確認要結束嗎？'),
    detail: translate('Quitting may interrupt work in progress.', '退出可能中断正在执行的任务，导致进度丢失。', '結束可能中斷正在執行的任務，導致進度遺失。'),
    buttons: [translate('Cancel', '取消', '取消'), translate('Quit anyway', '仍然退出', '仍要結束')],
    defaultId: 0, cancelId: 0, noLink: true,
  };
  try {
    const result = await (owner ? dialog.showMessageBox(owner, options) : dialog.showMessageBox(options));
    return result.response === 1;
  } catch {
    console.warn('[Main] Unable to display exit confirmation. Keeping running tasks active.');
    return false;
  }
}

// Keep the renderer alive when closing to tray: it owns live chat subscriptions.
export function registerTrayLifecycle(
  app: App, hasTray: () => boolean, platform: string,
  quitApproved: () => boolean, isLastWindow: () => boolean
) {
  app.on('window-all-closed', () => {
    // On macOS quitAndInstall closes the windows before requesting a relaunch.
    // A competing app.quit() here can terminate the app before that handoff.
    if (platform === 'darwin' && quitApproved()) return;
    if (!hasTray()) app.quit();
  });

  return (window: BrowserWindow) => {
    let endingSession = false;
    window.on('query-session-end', () => { endingSession = true; });
    window.on('session-end', () => { endingSession = true; });
    window.on('close', (event) => {
      if (quitApproved() || endingSession) return;
      if (platform === 'win32' && hasTray()) {
        event.preventDefault();
        window.hide();
      } else if (!hasTray() && isLastWindow()) {
        // Keep the user's last window alive until before-quit has decided.
        event.preventDefault();
        app.quit();
      }
    });
  };
}
