import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { PassThrough } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const mock = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock('node:child_process', () => ({ spawn: mock.spawn, default: { spawn: mock.spawn } }));
import { startHarnessService } from '../harnessService';

const roots: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});
describe('packaged Harness service', () => {
  function fixture(automaticReady = true) {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'codebuddy-service-')));
    roots.push(root);
    const stage = path.join(root, 'harness-distribution');
    fs.mkdirSync(stage);
    fs.mkdirSync(path.join(stage, 'node'));
    fs.writeFileSync(
      path.join(stage, 'node', process.platform === 'win32' ? 'node.exe' : 'node'),
      'fixture-node'
    );
    fs.writeFileSync(
      path.join(stage, 'manifest.json'),
      JSON.stringify({ engine: 'deepseek-harness', schemaVersion: 1, sourceDigest: 'fixture' })
    );
    const child = Object.assign(new EventEmitter(), {
      pid: 123,
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      connected: true,
      send: vi.fn(() => void Promise.resolve().then(() => child.emit('exit', 0))),
      kill: vi.fn(),
    });
    let signalSpawn!: () => void;
    const spawned = new Promise<void>(resolve => { signalSpawn = resolve; });
    mock.spawn.mockImplementation(() => {
      signalSpawn();
      if (automaticReady) void Promise.resolve().then(() =>
        child.emit('message', {
          type: 'ready',
          url: 'http://127.0.0.1:4567',
          pid: 123,
          engine: 'deepseek-harness',
        })
      );
      return child;
    });
    return {
      root,
      stage,
      spawned,
      child,
      options: {
        resourcesPath: root,
        userData: path.join(root, 'desktop'),
        home: path.join(root, 'data'),
        workspace: path.join(root, 'workspace'),
        onUnexpectedExit: vi.fn(),
      },
    };
  }
  it.skipIf(process.platform !== 'win32')('uses the verified installed host without copying the runtime or falling back on corruption', async () => {
    const f = fixture();
    const name = 'node/codebuddy-runtime.exe';
    const image = path.join(f.stage, name);
    fs.writeFileSync(image, 'bundled application runtime');
    const sha256 = createHash('sha256').update(fs.readFileSync(image)).digest('hex');
    fs.writeFileSync(path.join(f.stage, 'manifest.json'), JSON.stringify({
      engine: 'deepseek-harness', schemaVersion: 1, files: [{ path: name, sha256 }],
    }));
    const service = await startHarnessService(f.options);
    expect(mock.spawn.mock.calls[0][0]).toBe(image);
    expect(mock.spawn.mock.calls[0][2].env.CODEBUDDY_NODE).toBe(image);
    expect(fs.existsSync(path.join(f.options.home, 'cache', 'application-node'))).toBe(false);
    await service.close();
    fs.writeFileSync(image, 'altered');
    await expect(startHarnessService(f.options)).rejects.toThrow('integrity check failed');
    expect(mock.spawn).toHaveBeenCalledTimes(1);
  });
  it('waits through a progressing cold start and requires the listener receipt', async () => {
    const f = fixture(false);
    vi.useFakeTimers();
    const starting = startHarnessService(f.options);
    await f.spawned;
    let resolved = false;
    void starting.then(() => { resolved = true; });
    for (const phase of ['loading-runtime', 'opening-profile', 'binding-listener']) {
      await vi.advanceTimersByTimeAsync(18000);
      f.child.emit('message', { type: 'starting', phase, pid: 123 });
    }
    expect(resolved).toBe(false);
    f.child.emit('message', { type: 'ready', url: 'http://127.0.0.1:4567', engine: 'deepseek-harness', pid: 123 });
    const service = await starting;
    vi.useRealTimers();
    await service.close();
  });
  it('times out a stalled phase even if duplicate progress messages arrive', async () => {
    const f = fixture(false);
    vi.useFakeTimers();
    const failed = expect(startHarnessService(f.options)).rejects.toThrow('during loading-runtime');
    await f.spawned;
    f.child.emit('message', { type: 'starting', phase: 'loading-runtime', pid: 123 });
    await vi.advanceTimersByTimeAsync(22000);
    f.child.emit('message', { type: 'starting', phase: 'loading-runtime', pid: 123 });
    await vi.advanceTimersByTimeAsync(8100);
    await failed;
    expect(f.options.onUnexpectedExit).not.toHaveBeenCalled();
  });
  it('launches packaged entry with isolated profile, reports no credential, and awaits owned shutdown', async () => {
    const f = fixture();
    const service = await startHarnessService(f.options);
    const executable = mock.spawn.mock.calls[0][0];
    expect(path.basename(executable)).toBe(process.platform === 'win32' ? 'codebuddy-runtime.exe' : 'node');
    expect(fs.readFileSync(executable, 'utf8')).toBe('fixture-node');
    expect(mock.spawn.mock.calls[0][1]).toEqual([path.join(f.stage, 'runtime/desktop-entry.mjs')]);
    expect(mock.spawn.mock.calls[0][2].env.CODEBUDDY_HOME).toBe(f.options.home);
    expect(mock.spawn.mock.calls[0][2].windowsHide).toBe(true);
    expect(service.secret).toHaveLength(64);
    expect(
      fs.readFileSync(path.join(f.options.home, 'logs/harness/launch.json'), 'utf8')
    ).not.toContain(service.secret);
    await Promise.all([service.close(), service.close()]);
    expect(f.child.send).toHaveBeenCalledTimes(1);
    expect(f.child.kill).not.toHaveBeenCalled();
    expect(f.options.onUnexpectedExit).not.toHaveBeenCalled();
  });
  it('fails closed on absent runtime and reports unexpected service exit', async () => {
    const f = fixture();
    const service = await startHarnessService(f.options);
    f.child.emit('exit', 1);
    expect(f.options.onUnexpectedExit).toHaveBeenCalledTimes(1);
    await service.close();
    fs.unlinkSync(path.join(f.stage, 'manifest.json'));
    await expect(startHarnessService(f.options)).rejects.toThrow();
    expect(mock.spawn).toHaveBeenCalledTimes(1);
  });
  it('reports saving failure and waits for acknowledged flush and clean exit before updating', async () => {
    const f = fixture();
    const service = await startHarnessService(f.options);
    f.child.send.mockImplementation(() => {
      globalThis.queueMicrotask(() => f.child.emit('message', { type: 'update-prepared', ready: false }));
    });
    await expect(service.closeForUpdate()).rejects.toThrow('保存记录失败');
    expect(f.child.send).toHaveBeenCalledWith({ type: 'prepare-update', stopTasks: true }, expect.any(Function));
    expect(f.child.kill).not.toHaveBeenCalled();
    f.child.send.mockImplementation(() => {
      globalThis.queueMicrotask(() => f.child.emit('message', { type: 'update-prepared', ready: true }));
    });
    let finished = false;
    const closing = service.closeForUpdate().then(() => {
      finished = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(finished).toBe(false);
    f.child.emit('exit', 0);
    await closing;
    expect(finished).toBe(true);
    expect(f.options.onUnexpectedExit).not.toHaveBeenCalled();
    expect(f.child.kill).not.toHaveBeenCalled();
  });
  it.each(['exit', 'disconnect'])('rejects %s before persistence acknowledgement without force killing', async event => {
    const f = fixture();
    const service = await startHarnessService(f.options);
    f.child.send.mockImplementation(() => {
      globalThis.queueMicrotask(() => f.child.emit(event, 1));
    });
    await expect(service.closeForUpdate()).rejects.toThrow('保存确认前断开');
    expect(f.child.kill).not.toHaveBeenCalled();
    if (event === 'disconnect') f.child.emit('exit', 1);
    await service.close();
  });
  it('does not authorize installation after an acknowledged but abnormal exit', async () => {
    const f = fixture();
    const service = await startHarnessService(f.options);
    f.child.send.mockImplementation(() => {
      globalThis.queueMicrotask(() => {
        f.child.emit('message', { type: 'update-prepared', ready: true });
        f.child.emit('exit', 1);
      });
    });
    await expect(service.closeForUpdate()).rejects.toThrow('未正常退出');
    expect(f.child.kill).not.toHaveBeenCalled();
  });
  it('waits beyond the former 30 second limit for task cancellation without killing the service', async () => {
    const f = fixture();
    const service = await startHarnessService(f.options);
    f.child.send.mockImplementation(() => {});
    vi.useFakeTimers();
    let finished = false;
    const updating = service.closeForUpdate().then(() => { finished = true; });
    await vi.advanceTimersByTimeAsync(31000);
    expect(finished).toBe(false);
    expect(f.child.kill).not.toHaveBeenCalled();
    vi.useRealTimers();
    f.child.emit('message', { type: 'update-prepared', ready: true });
    f.child.emit('exit', 0);
    await updating;
  });
  it('drains child output after a log write failure so disk errors do not stall the service', async () => {
    const f = fixture();
    fs.mkdirSync(path.join(f.options.home, 'logs/harness/runtime.log'), { recursive: true });
    let reportError!: () => void;
    const reported = new Promise<void>((resolve) => {
      reportError = resolve;
    });
    vi.spyOn(console, 'error').mockImplementation(() => reportError());
    const service = await startHarnessService(f.options);
    f.child.stdout.write('log write failure fixture');
    await reported;
    expect(f.child.stdout.readableFlowing).toBe(true);
    expect(f.child.stderr.readableFlowing).toBe(true);
    await service.close();
    expect(f.options.onUnexpectedExit).not.toHaveBeenCalled();
  });
  it('anchors merged Windows app-container directories to the physical manifest file', async () => {
    const f = fixture();
    const alias = path.join(f.root, 'logical-resources');
    const native = fs.realpathSync.native;
    vi.spyOn(fs.realpathSync, 'native').mockImplementation((value, options) => {
      if (String(value) === path.join(alias, 'harness-distribution')) return String(value);
      if (String(value) === path.join(alias, 'harness-distribution/manifest.json'))
        return path.join(f.stage, 'manifest.json');
      return native(value, options);
    });
    const service = await startHarnessService({ ...f.options, resourcesPath: alias });
    expect(fs.readFileSync(mock.spawn.mock.calls[0][0], 'utf8')).toBe('fixture-node');
    expect(mock.spawn.mock.calls[0][2].env.CODEBUDDY_NODE).toBe(
      path.join(f.stage, 'node', process.platform === 'win32' ? 'node.exe' : 'node'));
    expect(mock.spawn.mock.calls[0][1]).toEqual([path.join(f.stage, 'runtime/desktop-entry.mjs')]);
    await service.close();
  });
});
