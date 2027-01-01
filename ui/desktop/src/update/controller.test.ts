import { expect, it, vi } from 'vitest';
import { UpdateController } from './controller';
import { GitHubReleaseSource, type UpdateCandidate } from './githubRelease';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';

it('serializes checks/downloads, blocks installation on tampering and retains a download for busy-task retry', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'update-controller-'));
  const file = path.join(root, 'fixture.exe');
  const data = Buffer.from('installer');
  const candidate: UpdateCandidate = {
    version: '1.43.11',
    tag: 'codebuddy-1.43.11',
    releaseId: 1,
    assetId: 2,
    login: 'tester',
    notes: 'Fix',
    artifact: {
      name: 'fixture.exe',
      platform: 'win32',
      arch: 'x64',
      size: data.length,
      sha256: createHash('sha256').update(data).digest('hex'),
    },
  };
  let resolveCheck!: (value: UpdateCandidate) => void;
  const checkPromise = new Promise<UpdateCandidate>((resolve) => {
    resolveCheck = resolve;
  });
  const source = new GitHubReleaseSource();
  vi.spyOn(source, 'check').mockReturnValue(checkPromise);
  vi.spyOn(source, 'download').mockImplementation(async () => {
    await writeFile(file, data);
    return file;
  });
  const install = vi
    .fn()
    .mockResolvedValueOnce(false)
    .mockRejectedValueOnce(new Error('task active'))
    .mockResolvedValue(undefined);
  const controller = new UpdateController({
    version: '1.43.10',
    platform: 'win32',
    arch: 'x64',
    directory: root,
    source,
    emit: vi.fn(),
    install,
  });
  try {
    expect(controller.state.channel).toBe('stable');
    await controller.checkInBackground(() => false);
    expect(source.check).not.toHaveBeenCalled();
    const pending = controller.check(controller.state.channel);
    await controller.check('stable');
    expect(source.check).toHaveBeenCalledOnce();
    expect(source.check).toHaveBeenCalledWith('1.43.10', 'stable', 'win32', 'x64', expect.anything());
    resolveCheck(candidate);
    await pending;
    expect(controller.state.phase).toBe('available');
    expect(source.download).not.toHaveBeenCalled();
    await controller.download();
    expect(controller.state.phase).toBe('ready');
    await controller.checkInBackground(() => true);
    expect(source.check).toHaveBeenCalledOnce();
    await controller.install();
    expect(controller.state).toMatchObject({ phase: 'ready', error: undefined });
    await controller.install();
    expect(controller.state).toMatchObject({ phase: 'ready', error: 'task active' });
    await writeFile(file, Buffer.from('tampered!'));
    await controller.install();
    expect(install).toHaveBeenCalledTimes(2);
    await writeFile(file, data);
    await controller.install();
    expect(install).toHaveBeenCalledTimes(3);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('reports generic update failures without fixing the display language in the main process', async () => {
  const source = new GitHubReleaseSource();
  vi.spyOn(source, 'check')
    .mockRejectedValueOnce(new TypeError('fetch failed'))
    .mockRejectedValueOnce(Object.assign(new Error('invalid manifest'), { name: 'ZodError' }));
  const controller = new UpdateController({
    version: '1.43.27', platform: 'win32', arch: 'x64', directory: 'unused',
    source, emit: vi.fn(), install: vi.fn(),
  });
  await controller.checkInBackground(() => true);
  expect(controller.state).toMatchObject({ phase: 'idle', checkStatus: 'failed' });
  expect(controller.state.checkError).toBeUndefined();
  await controller.check('stable');
  expect(controller.state).toMatchObject({ phase: 'error', checkStatus: 'failed' });
  expect(controller.state.checkError).toBeUndefined();
  expect(controller.state.error).toBeUndefined();
});

it('silently discovers releases and gives manual channel changes precedence', async () => {
  const source = new GitHubReleaseSource();
  const emit = vi.fn(), install = vi.fn();
  const controller = new UpdateController({ version:'1.43.22', channel:'stable', platform:'win32', arch:'x64', directory:'unused', source, emit, install });
  const candidate: UpdateCandidate = {version:'1.43.23',tag:'codebuddy-1.43.23',releaseId:10,assetId:11,login:'tester',notes:'test',
    artifact:{platform:'win32',arch:'x64',name:'update.exe',size:1,sha256:'a'.repeat(64)}};
  const check=vi.spyOn(source,'check').mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(candidate);
  const download=vi.spyOn(source,'download');
  await controller.checkInBackground(()=>true);
  expect(controller.state).toMatchObject({ checkStatus: 'failed', checkError: 'offline', phase: 'idle' });
  await controller.checkInBackground(()=>true);
  expect(controller.state).toMatchObject({channel:'stable',phase:'available',version:'1.43.23'});
  let resolve!: (value:UpdateCandidate)=>void;
  check.mockReturnValueOnce(new Promise(done=>{resolve=done;})).mockResolvedValueOnce(undefined);
  const slow=controller.checkInBackground(()=>true);
  await controller.check('preview');
  resolve(candidate);
  await slow;
  expect(controller.state).toMatchObject({channel:'preview',phase:'idle',version:undefined});
  expect(download).not.toHaveBeenCalled(); expect(install).not.toHaveBeenCalled();
});
