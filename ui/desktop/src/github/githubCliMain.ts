import { ipcMain } from 'electron';
import { GitHubCliLogin, githubCliLogout, githubCliStatus, githubCliSwitch } from './githubCliAuth';
export function registerGitHubCliAuth(onChange: () => void): void {
  async function changed<T>(operation: Promise<T>) {
    const next = await operation;
    onChange();
    return next;
  }
  const owners = new Map<number, GitHubCliLogin>();
  ipcMain.handle('github-cli-status', () => githubCliStatus());
  ipcMain.handle('github-cli-logout', (_event, login: unknown) => changed(githubCliLogout(login)));
  ipcMain.handle('github-cli-switch', (_event, login: unknown, target: unknown) =>
    changed(githubCliSwitch(login, target)));
  ipcMain.handle('github-cli-login-start', (event) => {
    let owner = owners.get(event.sender.id);
    if (!owner) {
      owner = new GitHubCliLogin();
      owners.set(event.sender.id, owner);
      const owned = owner;
      const id = event.sender.id;
      event.sender.once('destroyed', () => {
        owned.cancel();
        owners.delete(id);
      });
    }
    return owner.start();
  });
  ipcMain.handle('github-cli-login-poll', async (event, flowId: unknown) => {
    if (typeof flowId !== 'string' || flowId.length > 64) throw new Error('Invalid login flow');
    const owner = owners.get(event.sender.id);
    if (!owner) throw new Error('GitHub login flow not found');
    const result = await owner.poll(flowId);
    if (result.state === 'connected') onChange();
    return result;
  });
  ipcMain.handle('github-cli-login-cancel', (event, flowId: unknown) => {
    if (typeof flowId !== 'string' || flowId.length > 64) throw new Error('Invalid login flow');
    owners.get(event.sender.id)?.cancel(flowId);
  });
}
