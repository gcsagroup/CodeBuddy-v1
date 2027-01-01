import { GitHubReleaseSource, verifyUpdateFile, type UpdateCandidate } from './githubRelease';
import type { UpdateChannel, UpdateState } from './types';
import { restoreDownload, saveDownload } from './cache';
import path from 'node:path';
import { partialSize, retryable } from './transfer';

export class UpdateController {
  state: UpdateState;
  private candidate?: UpdateCandidate;
  private file?: string;
  private operation?: AbortController;
  private background?: AbortController;
  private restored = false;
  private recovery?: Promise<void>;
  restore() { return this.recovery ??= this.restoreFromDisk(); }
  private async restoreFromDisk() {
    try {
      const saved = await restoreDownload(this.options.directory, this.options.version, this.state.channel, this.options.platform, this.options.arch);
      if (!saved) return;
      this.candidate = saved.candidate;
      this.file = saved.file;
      this.restored = true;
      const total = saved.candidate.artifact.size;
      const received = saved.file ? 0 : await partialSize(this.options.directory, saved.candidate.artifact);
      this.publish({ phase: saved.file ? 'ready' : 'available', version: saved.candidate.version, notes: saved.candidate.notes,
        transfer: received ? { received, total, bytesPerSecond: 0 } : undefined,
        percent: saved.file ? 100 : undefined, error: saved.file ? this.options.initialError : received ? undefined : '上次下载未完成，可以重新下载。不会自动安装或中断当前任务。' });
    } catch {
      this.publish({ error: '上次下载的更新无法恢复，请重新检查并下载。现有应用和会话不受影响。' });
    }
  }
  setCheckSchedule(nextCheckAt?: number, blocked?: 'disabled' | 'network-blocked') {
    this.publish({ nextCheckAt, ...(blocked ? { checkStatus: blocked } : {}) });
  }
  constructor(
    private options: {
      version: string;
      channel?: UpdateChannel;
      platform: string;
      arch: string;
      directory: string;
      initialError?: string;
      source: GitHubReleaseSource;
      emit: (state: UpdateState) => void;
      install: (candidate: UpdateCandidate, file: string) => Promise<void | false>;
    }
  ) {
    this.state = {
      phase: options.initialError ? 'error' : 'idle',
      currentVersion: options.version,
      channel: options.channel ?? 'stable',
      error: options.initialError,
      checkStatus: 'waiting',
    };
  }
  private publish(patch: Partial<UpdateState>) {
    this.state = { ...this.state, ...patch };
    this.options.emit(this.state);
  }
  async checkInBackground(allowed: () => boolean) {
    if (this.recovery) await this.recovery;
    const recoverable = this.state.phase === 'error' && this.state.checkStatus === 'failed' && !this.candidate;
    if (!allowed() || this.operation || this.background || (!recoverable && !['idle', 'available'].includes(this.state.phase))) return;
    const operation = new AbortController();
    this.background = operation;
    this.publish({ checkStatus: 'checking', checkError: undefined });
    try {
      const candidate = await this.options.source.check(this.options.version, this.state.channel,
        this.options.platform, this.options.arch, AbortSignal.any([operation.signal, AbortSignal.timeout(90000)]));
      if (!operation.signal.aborted && allowed()) {
        const transfer = candidate?.artifact.sha256 === this.candidate?.artifact.sha256
          ? this.state.transfer : undefined;
        this.candidate = candidate;
        this.publish({ phase: candidate ? 'available' : 'idle', transfer, version: candidate?.version, notes: candidate?.notes,
          checkStatus: 'success', lastCheckedAt: Date.now(), checkError: undefined, error: undefined, checkRetryable: false });
      }
    } catch (error) {
      if (!operation.signal.aborted)
        this.publish({ checkStatus: 'failed', lastCheckedAt: Date.now(), checkError: this.errorMessage(error), checkRetryable: retryable(error) });
    } finally {
      if (this.background === operation) this.background = undefined;
    }
  }
  async check(channel: UpdateChannel) {
    if (this.recovery) await this.recovery;
    if (this.operation || this.state.phase === 'installing') return;
    if (channel !== 'stable' && channel !== 'preview') throw new Error('Invalid update channel');
    this.background?.abort();
    const previous = { candidate: this.candidate, file: this.file, state: this.state, restored: this.restored };
    this.candidate = undefined;
    this.file = undefined;
    this.restored = false;
    const operation = new AbortController();
    this.operation = operation;
    this.publish({
      phase: 'checking',
      channel,
      error: undefined,
      version: undefined,
      notes: undefined,
      percent: undefined,
      transfer: undefined,
      checkStatus: 'checking', checkError: undefined,
    });
    try {
      this.candidate = await this.options.source.check(
        this.options.version,
        channel,
        this.options.platform,
        this.options.arch,
        globalThis.AbortSignal.any([operation.signal, globalThis.AbortSignal.timeout(90000)])
      );
      const reused = this.candidate ? await this.reuseDownload(this.candidate) : false;
      this.publish({
        phase: reused ? 'ready' : this.candidate ? 'available' : 'idle',
        percent: reused ? 100 : undefined,
        transfer: !reused && this.candidate?.artifact.sha256 === previous.candidate?.artifact.sha256
          ? previous.state.transfer : undefined,
        version: this.candidate?.version,
        notes: this.candidate?.notes,
        checkStatus: 'success', lastCheckedAt: Date.now(), checkError: undefined,
      });
    } catch (error) {
      if (previous.state.phase === 'ready' && previous.state.channel === channel) {
        this.candidate = previous.candidate;
        this.file = previous.file;
        this.restored = previous.restored;
        this.publish({ ...previous.state, checkStatus: 'failed', checkError: this.errorMessage(error), lastCheckedAt: Date.now() });
        return;
      }
      this.publish({ checkStatus: 'failed', lastCheckedAt: Date.now(), checkError: this.errorMessage(error), checkRetryable: retryable(error) });
      this.failed(error);
    } finally {
      this.operation = undefined;
    }
  }
  private async reuseDownload(candidate: UpdateCandidate) {
    const file = path.join(this.options.directory, candidate.artifact.name);
    try { await verifyUpdateFile(file, candidate.artifact); }
    catch { return false; }
    await saveDownload(this.options.directory, this.state.channel, candidate);
    this.file = file;
    return true;
  }
  async download() {
    if (this.operation || !this.candidate || this.state.phase === 'installing') return;
    this.background?.abort();
    const operation = new AbortController();
    this.operation = operation;
    const saved = this.state.transfer;
    this.publish({ phase: 'downloading', error: undefined,
      percent: saved ? Math.floor(saved.received * 1000 / saved.total) / 10 : 0 });
    try {
      await this.validateRestoredCandidate(operation.signal);
      await saveDownload(this.options.directory, this.state.channel, this.candidate, 'downloading');
      const file = await this.options.source.download(
        this.candidate,
        this.options.directory,
        operation.signal,
        (percent, transfer) => this.publish({ percent, transfer })
      );
      await verifyUpdateFile(file, this.candidate.artifact);
      operation.signal.throwIfAborted();
      this.file = file;
      await saveDownload(this.options.directory, this.state.channel, this.candidate);
      this.restored = false;
      this.publish({ phase: 'ready', percent: 100, transfer: undefined });
    } catch (error) {
      this.file = undefined;
      const received = await partialSize(this.options.directory, this.candidate.artifact).catch(() => 0);
      const transfer = received ? { received, total: this.candidate.artifact.size, bytesPerSecond: 0 } : undefined;
      this.publish(operation.signal.aborted
        ? { phase: 'available', transfer, error: undefined }
        : { phase: 'error', transfer, error: this.errorMessage(error) });
    } finally {
      this.operation = undefined;
    }
  }
  cancel() {
    this.background?.abort();
    this.operation?.abort();
  }
  async install() {
    if (this.operation || this.state.phase !== 'ready' || !this.candidate || !this.file) return;
    this.publish({ phase: 'installing', error: undefined });
    try {
      await verifyUpdateFile(this.file, this.candidate.artifact);
      await this.validateRestoredCandidate(AbortSignal.timeout(90000));
      if (await this.options.install(this.candidate, this.file) === false)
        this.publish({ phase: 'ready', error: undefined });
    } catch (error) {
      // Failed shutdown or installation keeps the verified download available.
      this.publish({
        phase: 'ready',
        error: error instanceof Error ? error.message : '更新安装失败。',
      });
    }
  }
  private async validateRestoredCandidate(signal: AbortSignal) {
    if (!this.restored || !this.candidate) return;
    // Local metadata never authorizes execution. Re-discover through the
    // public release source before using any restored candidate.
    const current = await this.options.source.check(this.options.version, this.state.channel,
      this.options.platform, this.options.arch, AbortSignal.any([signal, AbortSignal.timeout(90000)]));
    if (!current || current.releaseId !== this.candidate.releaseId || current.assetId !== this.candidate.assetId ||
      current.artifact.sha256 !== this.candidate.artifact.sha256 || current.artifact.name !== this.candidate.artifact.name ||
      current.artifact.size !== this.candidate.artifact.size || current.version !== this.candidate.version)
      throw new Error('已下载的更新已变化或不再可用，请重新检查更新。');
  }
  private failed(error: unknown) {
    this.publish({
      phase: 'error',
      error: this.operation?.signal.aborted
        ? '已取消更新。'
        : this.errorMessage(error),
    });
  }
  private errorMessage(error: unknown) {
    // Keep specific diagnostics. Render generic failures from the status in the current locale.
    return error instanceof Error && !['ZodError', 'TypeError'].includes(error.name)
      ? error.message : undefined;
  }
}
