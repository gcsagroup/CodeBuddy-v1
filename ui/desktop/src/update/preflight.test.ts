import { expect, it, vi, beforeEach } from 'vitest';
import { access, stat } from 'node:fs/promises';
import { checkInstallEnvironment } from './preflight';
const io = vi.hoisted(() => ({ access: vi.fn(), stat: vi.fn() }));
vi.mock('node:fs/promises', () => ({ ...io, default: io }));
const artifact = { platform: 'win32' as const, arch: 'x64' as const, name: 'update.exe', size: 1, sha256: 'a'.repeat(64) };
beforeEach(() => { vi.resetAllMocks(); io.stat.mockResolvedValue({ isFile: () => true }); });
it('blocks portable Windows, development builds and architecture mismatches', async () => {
  const environment = { packaged: true, platform: 'win32', arch: 'x64', executable: 'C:/isolated/CodeBuddy.exe' };
  await expect(checkInstallEnvironment(environment, artifact)).resolves.toBeUndefined();
  vi.mocked(stat).mockRejectedValueOnce(new Error('missing'));
  await expect(checkInstallEnvironment(environment, artifact)).rejects.toThrow('便携版');
  await expect(checkInstallEnvironment({ ...environment, packaged: false }, artifact)).rejects.toThrow('源码预览');
  await expect(checkInstallEnvironment({ ...environment, arch: 'arm64' }, artifact)).rejects.toThrow('架构');
});
it('blocks Mac disk images, translocated apps and unwritable installation before native staging', async () => {
  const environment = { packaged: true, platform: 'darwin', arch: 'arm64', executable: '/Applications/CodeBuddy.app/Contents/MacOS/CodeBuddy' };
  const mac = { ...artifact, platform: 'darwin' as const, arch: 'arm64' as const };
  await expect(checkInstallEnvironment({ ...environment, executable: '/private/tmp/AppTranslocation/id/d/CodeBuddy.app/Contents/MacOS/CodeBuddy' }, mac)).rejects.toThrow('只读');
  expect(access).not.toHaveBeenCalled();
  vi.mocked(access).mockRejectedValueOnce(new Error('EROFS'));
  await expect(checkInstallEnvironment({ ...environment, executable: '/Volumes/CodeBuddy/CodeBuddy.app/Contents/MacOS/CodeBuddy' }, mac)).rejects.toThrow('所在卷不可写');
  await expect(checkInstallEnvironment({ ...environment, executable: '/Volumes/External/CodeBuddy.app/Contents/MacOS/CodeBuddy' }, mac)).resolves.toBeUndefined();
  vi.mocked(access).mockRejectedValueOnce(new Error('EACCES'));
  await expect(checkInstallEnvironment(environment, mac)).rejects.toThrow('写入权限');
  await expect(checkInstallEnvironment(environment, mac)).resolves.toBeUndefined();
});
