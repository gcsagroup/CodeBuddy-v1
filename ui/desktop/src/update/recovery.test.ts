import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { UpdateController } from './controller';
import { GitHubReleaseSource, type UpdateCandidate } from './githubRelease';
import { saveDownload } from './cache';

let directory: string;
const bytes = Buffer.from('isolated installer fixture');
const candidate: UpdateCandidate = { version: '2.0.0', tag: 'v2.0.0', notes: 'Fixes', releaseId: 1, assetId: 2, login: 'tester',
  artifact: { platform: 'win32', arch: 'x64', name: 'update.exe', size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') } };
beforeEach(async () => { directory = await mkdtemp(path.join(os.tmpdir(), 'update-recovery-')); });
afterEach(async () => { await rm(directory, { recursive: true, force: true }); });
function setup(overrides = {}) {
  const source = new GitHubReleaseSource(async () => ({ login: 'tester', token: 'fixture' }));
  vi.spyOn(source, 'check').mockResolvedValue(candidate);
  vi.spyOn(source, 'download').mockImplementation(async () => {
    const file = path.join(directory, candidate.artifact.name); await writeFile(file, bytes); return file;
  });
  const install = vi.fn().mockResolvedValue(false);
  const controller = new UpdateController({ directory, version: '1.0.0', platform: 'win32', arch: 'x64', source, install, emit: vi.fn(), ...overrides });
  return { controller, source, install };
}
it('restores a verified download after restart without network or download; authenticates before install', async () => {
  const first = setup();
  await first.controller.check('preview'); await first.controller.download();
  const second = setup();
  await second.controller.restore();
  expect(second.controller.state).toMatchObject({ phase: 'ready', version: '2.0.0', percent: 100 });
  expect(second.source.check).not.toHaveBeenCalled(); expect(second.source.download).not.toHaveBeenCalled();
  expect(await readFile(path.join(directory, 'download.json'), 'utf8')).not.toContain('token');
  await second.controller.install();
  expect(second.source.check).toHaveBeenCalledOnce(); expect(second.install).toHaveBeenCalledOnce();
});
it('keeps a ready download after network failure; reuses bytes after a successful check', async () => {
  const { controller, source } = setup();
  await controller.check('preview'); await controller.download();
  vi.mocked(source.check).mockRejectedValueOnce(new Error('offline'));
  await controller.check('preview');
  expect(controller.state).toMatchObject({ phase: 'ready', checkError: 'offline' });
  await controller.check('preview');
  expect(controller.state).toMatchObject({ phase: 'ready', checkError: undefined });
  expect(source.download).toHaveBeenCalledOnce();
});
it('never installs a recovered artifact that the authoritative release no longer offers', async () => {
  await writeFile(path.join(directory, 'update.exe'), bytes); await saveDownload(directory, 'preview', candidate);
  const { controller, source, install } = setup();
  await controller.restore(); vi.mocked(source.check).mockResolvedValueOnce(undefined);
  await controller.install(); expect(install).not.toHaveBeenCalled();
  expect(controller.state).toMatchObject({ phase: 'ready', error: expect.stringContaining('不再可用') });
});
it('recovers an interrupted download as an explicit retry, never auto-downloads or installs', async () => {
  await saveDownload(directory, 'preview', candidate, 'downloading');
  await writeFile(path.join(directory, 'update.exe.partial'), 'partial bytes');
  const { controller, source, install } = setup();
  await controller.restore();
  expect(controller.state).toMatchObject({ phase: 'available', error: expect.stringContaining('未完成') });
  expect(source.download).not.toHaveBeenCalled(); expect(install).not.toHaveBeenCalled();
  await controller.download();
  expect(controller.state.phase).toBe('ready'); expect(source.check).toHaveBeenCalledOnce();
});
it('preserves an installation failure receipt while recovering the verified package', async () => {
  await writeFile(path.join(directory, 'update.exe'), bytes); await saveDownload(directory, 'preview', candidate);
  const { controller } = setup({ initialError: 'Previous installation failed' });
  await controller.restore();
  expect(controller.state).toMatchObject({ phase: 'ready', error: 'Previous installation failed' });
});
for (const problem of ['missing', 'tampered', 'invalid-json', 'traversal']) {
  it(`rejects ${problem} cached data without installing or losing access to checks`, async () => {
    await saveDownload(directory, 'preview', candidate);
    if (problem === 'tampered') await writeFile(path.join(directory, 'update.exe'), 'bad');
    if (problem === 'invalid-json') await writeFile(path.join(directory, 'download.json'), '{');
    if (problem === 'traversal') await writeFile(path.join(directory, 'download.json'), JSON.stringify({ schemaVersion: 1, channel: 'preview', candidate: { ...candidate, artifact: { ...candidate.artifact, name: '../update.exe' } } }));
    const { controller, install } = setup(); await controller.restore(); await controller.install();
    expect(install).not.toHaveBeenCalled(); expect(controller.state.error).toContain('无法恢复');
    await controller.check('preview'); expect(controller.state.phase).toBe('available');
    await controller.download(); expect(controller.state.phase).toBe('ready');
  });
}
for (const overrides of [{ version: '2.0.0' }, { arch: 'arm64' }, { platform: 'darwin' }, { channel: 'stable' as const }]) {
  it(`ignores incompatible/obsolete cache ${JSON.stringify(overrides)}`, async () => {
    await writeFile(path.join(directory, 'update.exe'), bytes); await saveDownload(directory, 'preview', candidate);
    const { controller } = setup(overrides); await controller.restore(); expect(controller.state.phase).toBe('idle');
  });
}
