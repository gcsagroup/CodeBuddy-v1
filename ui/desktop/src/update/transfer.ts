import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';
import type { DownloadProgress, UpdateArtifact } from './types';

const backoff = [1000, 3000, 8000];

export class UpdateRequestError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean
  ) {
    super(message);
  }
}

export function retryable(error: unknown) {
  if (error instanceof UpdateRequestError) return error.retryable;
  return (
    error instanceof TypeError ||
    (error instanceof Error && error.name === 'TimeoutError') ||
    ['ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'UND_ERR_SOCKET', 'ERR_STREAM_PREMATURE_CLOSE'].includes(
      (error as { code?: string } | null)?.code ?? ''
    )
  );
}

// The digest binds a partial to its exact content, including reissued same-version builds.
function partialPath(directory: string, artifact: UpdateArtifact) {
  return path.join(directory, artifact.sha256 + '.partial');
}

export async function partialSize(directory: string, artifact: UpdateArtifact) {
  const info = await lstat(partialPath(directory, artifact)).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!info) return 0;
  if (!info.isFile() || info.nlink !== 1 || info.size > artifact.size)
    throw new Error('更新临时文件异常，请检查下载目录。');
  return info.size;
}

export async function transfer(
  directory: string,
  artifact: UpdateArtifact,
  signal: AbortSignal,
  validate: (signal: AbortSignal) => Promise<void>,
  request: (offset: number, signal: AbortSignal) => Promise<Response>,
  progress: (percent: number, transfer?: DownloadProgress) => void
) {
  await mkdir(directory, { recursive: true });
  const temporary = partialPath(directory, artifact);
  const file = path.join(directory, artifact.name);
  const total = artifact.size;
  const report = (received: number, bytesPerSecond = 0, retry?: number) =>
    progress(Math.min(99.9, Math.floor((received * 1000) / total) / 10), {
      received,
      total,
      bytesPerSecond,
      retry,
    });
  let switchedSlowConnection = false;
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    let offset = await partialSize(directory, artifact);
    let received = offset;
    report(received);
    const idle = new AbortController();
    const current = AbortSignal.any([signal, idle.signal]);
    let lastData = performance.now();
    let sampleTime = lastData;
    let sampleBytes = received;
    let started = lastData;
    let downloading = false;
    let supportsRange = false;
    const timer = setInterval(() => {
      const now = performance.now();
      if (now - lastData >= 30000) {
        idle.abort();
        return;
      }
      if (!downloading) return;
      const speed = Math.round(((received - sampleBytes) * 1000) / Math.max(1, now - sampleTime));
      report(received, speed);
      sampleBytes = received;
      sampleTime = now;
      // Reconnect once for a persistently slow CDN route, only when resumable.
      if (
        !switchedSlowConnection &&
        supportsRange &&
        now - started >= 35000 &&
        attempt < backoff.length &&
        total - received > 16 * 1024 ** 2 &&
        (received - offset) * 1000 < 128 * 1024 * (now - started)
      ) {
        switchedSlowConnection = true;
        idle.abort();
      }
    }, 1000);
    try {
      await validate(current);
      lastData = performance.now();
      const hash = createHash('sha256');
      if (offset < total) {
        let response = await request(offset, current);
        if (response.status === 416 && offset) {
          await response.body?.cancel();
          response = await request(0, current);
          offset = 0;
        }
        if (response.status === 200) {
          // Server ignored Range. Truncate instead of appending duplicate bytes.
          offset = 0;
        } else if (
          response.status !== 206 ||
          response.headers.get('content-range') !== `bytes ${offset}-${total - 1}/${total}`
        ) {
          await response.body?.cancel();
          throw new Error('更新服务器返回的下载范围不匹配。');
        }
        if (!response.body) throw new Error('更新文件为空。');
        received = sampleBytes = offset;
        supportsRange =
          response.status === 206 || response.headers.get('accept-ranges') === 'bytes';
        if (offset) {
          for await (const chunk of createReadStream(temporary, { signal: current })) {
            lastData = performance.now();
            hash.update(chunk);
          }
        }
        lastData = sampleTime = started = performance.now();
        downloading = true;
        const meter = new Transform({
          transform(chunk: Buffer, _encoding, callback) {
            received += chunk.length;
            if (received > total) return callback(new Error('更新文件大小不符。'));
            lastData = performance.now();
            hash.update(chunk);
            callback(null, chunk);
          },
        });
        await pipeline(
          Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
          meter,
          createWriteStream(temporary, { flags: offset ? 'a' : 'w', mode: 0o600 }),
          { signal: current }
        );
        downloading = false;
        if (received < total) throw new UpdateRequestError('更新下载中断，请继续下载。', true);
      } else {
        clearInterval(timer);
        for await (const chunk of createReadStream(temporary, { signal: current }))
          hash.update(chunk);
      }
      if (hash.digest('hex') !== artifact.sha256) {
        await rm(temporary, { force: true });
        throw new Error('更新文件校验失败，请重新下载。');
      }
      signal.throwIfAborted();
      await rename(temporary, file);
      progress(100);
      return file;
    } catch (error) {
      clearInterval(timer);
      const timedOut = idle.signal.aborted;
      idle.abort();
      signal.throwIfAborted();
      if (received > total) await rm(temporary, { force: true });
      const failure = timedOut ? new UpdateRequestError('更新下载超时，请继续下载。', true) : error;
      if (!retryable(failure) || attempt >= backoff.length) throw failure;
      report(await partialSize(directory, artifact), 0, attempt + 1);
      await delay(backoff[attempt], undefined, { signal });
    } finally {
      clearInterval(timer);
    }
  }
}
