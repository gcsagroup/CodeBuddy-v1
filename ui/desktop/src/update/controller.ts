import { GitHubReleaseSource, verifyUpdateFile, type UpdateCandidate } from './githubRelease';
import type { UpdateChannel, UpdateState } from './types';

export class UpdateController {
  state: UpdateState;
  private candidate?: UpdateCandidate;
  private file?: string;
  private operation?: AbortController;
  private background?: AbortController;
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
      channel: options.channel ?? 'preview',
      error: options.initialError,
    };
  }
  private publish(patch: Partial<UpdateState>) {
    this.state = { ...this.state, ...patch };
    this.options.emit(this.state);
  }
  async checkInBackground(allowed: () => boolean) {
    if (!allowed() || this.operation || this.background || !['idle', 'available'].includes(this.state.phase)) return;
    const operation = new AbortController();
    this.background = operation;
    try {
      const candidate = await this.options.source.check(this.options.version, this.state.channel,
        this.options.platform, this.options.arch, AbortSignal.any([operation.signal, AbortSignal.timeout(90000)]));
      if (!operation.signal.aborted && allowed()) {
        this.candidate = candidate;
        if (candidate || this.state.phase === 'available')
          this.publish({ phase: candidate ? 'available' : 'idle', version: candidate?.version, notes: candidate?.notes });
      }
    } catch {
      // Offline or signed out: a manual check still reports its own error.
    } finally {
      this.background = undefined;
    }
  }
  async check(channel: UpdateChannel) {
    if (this.operation || this.state.phase === 'installing') return;
    if (channel !== 'stable' && channel !== 'preview') throw new Error('Invalid update channel');
    this.background?.abort();
    this.candidate = undefined;
    this.file = undefined;
    const operation = new AbortController();
    this.operation = operation;
    this.publish({
      phase: 'checking',
      channel,
      error: undefined,
      version: undefined,
      notes: undefined,
      percent: undefined,
    });
    try {
      this.candidate = await this.options.source.check(
        this.options.version,
        channel,
        this.options.platform,
        this.options.arch,
        globalThis.AbortSignal.any([operation.signal, globalThis.AbortSignal.timeout(90000)])
      );
      this.publish({
        phase: this.candidate ? 'available' : 'idle',
        version: this.candidate?.version,
        notes: this.candidate?.notes,
      });
    } catch (error) {
      this.failed(error);
    } finally {
      this.operation = undefined;
    }
  }
  async download() {
    if (this.operation || !this.candidate || this.state.phase === 'installing') return;
    this.background?.abort();
    const operation = new AbortController();
    this.operation = operation;
    this.publish({ phase: 'downloading', percent: 0, error: undefined });
    try {
      const file = await this.options.source.download(
        this.candidate,
        this.options.directory,
        globalThis.AbortSignal.any([
          operation.signal,
          globalThis.AbortSignal.timeout(60 * 60 * 1000),
        ]),
        (percent) => this.publish({ percent })
      );
      await verifyUpdateFile(file, this.candidate.artifact);
      operation.signal.throwIfAborted();
      this.file = file;
      this.publish({ phase: 'ready', percent: 100 });
    } catch (error) {
      this.file = undefined;
      this.failed(error);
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
  private failed(error: unknown) {
    this.publish({
      phase: 'error',
      error: this.operation?.signal.aborted
        ? '已取消更新。'
        : error instanceof Error && !(error.name === 'ZodError' || error.name === 'TypeError')
          ? error.message
          : '更新请求失败，请检查网络和发布文件后重试。',
    });
  }
}
