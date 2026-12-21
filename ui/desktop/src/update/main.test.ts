import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const hooks = vi.hoisted(() => ({
  install: undefined as undefined | (() => Promise<void | false>),
  dialog: vi.fn(), stop: vi.fn(), reserve: vi.fn(), release: vi.fn(),
  prepare: vi.fn(), commit: vi.fn(), cancel: vi.fn(), stage: vi.fn(), macInstall: vi.fn(),
  quit: vi.fn(), relaunch: vi.fn(), background: vi.fn(), on: vi.fn(),
  preflight: vi.fn(), handle: vi.fn(), check: vi.fn(), channel: vi.fn(), write: vi.fn(),
}));
vi.mock('electron', () => ({
  app: { isPackaged: true, getPath: () => 'fixture', getVersion: () => '1.0.0', getLocale: () => 'zh-CN', on: hooks.on, removeListener: vi.fn(), quit: hooks.quit, relaunch: hooks.relaunch },
  powerMonitor: { on: vi.fn(), removeListener: vi.fn() },
  autoUpdater: { on: vi.fn() }, BrowserWindow: { getAllWindows: () => [] },
  dialog: { showMessageBox: hooks.dialog }, ipcMain: { handle: hooks.handle },
}));
vi.mock('node:fs/promises', () => {
  const methods = { mkdir: async () => {}, writeFile: hooks.write };
  return { ...methods, default: methods };
});
vi.mock('../utils/logger', () => ({ default: { warn: vi.fn() } }));
vi.mock('./githubRelease', () => ({ GitHubReleaseSource: class {} }));
vi.mock('./preflight', () => ({ checkInstallEnvironment: hooks.preflight }));
vi.mock('./controller', () => ({ UpdateController: class {
  state = {};
  check = hooks.check;
  restore = vi.fn().mockResolvedValue(undefined);
  setCheckSchedule = vi.fn();
  checkInBackground = hooks.background;
  cancel = vi.fn();
  constructor(options: { channel: string; install: (candidate: unknown) => Promise<void | false> }) {
    hooks.channel(options.channel);
    hooks.install = () => options.install({ version: '1.43.26', artifact: {} });
  }
} }));
vi.mock('./nativeInstall', () => ({
  previousInstallError: () => undefined,
  prepareWindowsInstall: hooks.prepare,
  MacUpdateInstaller: class { stage = hooks.stage; install = hooks.macInstall; close = vi.fn(); },
}));
import { registerProductUpdates } from './main';
const platform = process.platform;
beforeEach(() => {
  Object.defineProperty(process, 'platform', { value: 'win32' });
  vi.resetAllMocks();
  hooks.write.mockResolvedValue(undefined);
  hooks.dialog.mockResolvedValue({ response: 1 });
  hooks.stop.mockResolvedValue(undefined);
  hooks.reserve.mockReturnValue(hooks.release);
  hooks.prepare.mockResolvedValue({ commit: hooks.commit, cancel: hooks.cancel });
  vi.useFakeTimers();
  registerProductUpdates({ requestNetworkAccess: async () => true,
    backgroundChecksAllowed: () => true, taskActivity: async () => 'busy',
    closeForUpdate: hooks.stop, hasTerminals: () => true, reserveTerminals: hooks.reserve });
});
afterEach(() => { vi.useRealTimers(); Object.defineProperty(process, 'platform', { value: platform }); });
it('rejects an unsuitable installation before confirmation, task shutdown or terminal reservation', async () => {
  hooks.preflight.mockRejectedValueOnce(new Error('read-only installation'));
  await expect(hooks.install!()).rejects.toThrow('read-only installation');
  expect(hooks.dialog).not.toHaveBeenCalled();
  expect(hooks.stop).not.toHaveBeenCalled();
  expect(hooks.reserve).not.toHaveBeenCalled();
  expect(hooks.prepare).not.toHaveBeenCalled();
  expect(hooks.stage).not.toHaveBeenCalled();
});
it('uses stable for startup and ignores a legacy preview channel from the renderer', async () => {
  expect(hooks.channel).toHaveBeenCalledWith('stable');
  const check = hooks.handle.mock.calls.find(([event]) => event === 'check-for-updates')![1];
  await check({}, 'preview');
  expect(hooks.check).toHaveBeenCalledWith('stable');
});
it('defers scheduled checks until after startup, repeats and stops on quit', async () => {
  await vi.advanceTimersByTimeAsync(14999);
  expect(hooks.background).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(hooks.background).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(6 * 3600000);
  expect(hooks.background).toHaveBeenCalledTimes(2);
  hooks.on.mock.calls.find(([event]) => event === 'will-quit')![1]();
  await vi.advanceTimersByTimeAsync(6 * 3600000);
  expect(hooks.background).toHaveBeenCalledTimes(2);
});
it.each(['stage', 'macInstall'] as const)('keeps a safe Mac failure receipt before restarting after %s', async step => {
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  hooks[step].mockRejectedValueOnce(new Error('private path and URL'));
  await expect(hooks.install!()).rejects.toThrow('private path');
  const index = hooks.write.mock.calls.findIndex(([file]) => file.endsWith('last-install-result.json'));
  expect(index).toBeGreaterThanOrEqual(0);
  expect(JSON.parse(hooks.write.mock.calls[index][1])).toEqual({
    status: 'failed', version: '1.43.26', detail: step === 'stage' ? 'mac-stage' : 'mac-restart',
  });
  expect(hooks.write.mock.invocationCallOrder[index]).toBeLessThan(hooks.relaunch.mock.invocationCallOrder[0]);
  expect(hooks.quit).toHaveBeenCalledOnce();
  expect(hooks.release).toHaveBeenCalledOnce();
});
for (const target of ['win32', 'darwin']) {
  it(`${target}: Later leaves tasks/terminals untouched; confirmed update waits for saving`, async () => {
    Object.defineProperty(process, 'platform', { value: target });
    hooks.dialog.mockResolvedValueOnce({ response: 0 });
    expect(await hooks.install!()).toBe(false);
    expect(hooks.stop).not.toHaveBeenCalled();
    expect(hooks.reserve).not.toHaveBeenCalled();
    expect(hooks.dialog.mock.calls[0][0]).toMatchObject({ defaultId: 0, cancelId: 0 });
    expect(hooks.dialog.mock.calls[0][0].detail).toContain('当前有打开的终端');
    expect(hooks.dialog.mock.calls[0][0].message).toContain('有任务正在运行');
    let saved!: () => void;
    hooks.stop.mockReturnValueOnce(new Promise<void>(resolve => { saved = resolve; }));
    const installing = hooks.install!();
    await vi.waitFor(() => expect(hooks.stop).toHaveBeenCalledOnce());
    expect(hooks.prepare).not.toHaveBeenCalled();
    expect(hooks.stage).not.toHaveBeenCalled();
    saved();
    await installing;
    expect(target === 'win32' ? hooks.commit : hooks.macInstall).toHaveBeenCalledOnce();
  });
  it(`${target}: saving failure never hands the package to an installer`, async () => {
    Object.defineProperty(process, 'platform', { value: target });
    hooks.stop.mockRejectedValueOnce(new Error('save failed'));
    await expect(hooks.install!()).rejects.toThrow('save failed');
    expect(hooks.prepare).not.toHaveBeenCalled();
    expect(hooks.stage).not.toHaveBeenCalled();
    expect(hooks.quit).not.toHaveBeenCalled();
    expect(hooks.release).toHaveBeenCalledOnce();
  });
}
