import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { GitHubReleaseSource, githubRequest, selectArtifact } from './githubRelease';

const bytes = Buffer.from('verified installer fixture');
const artifact = {
  platform: 'win32' as const,
  arch: 'x64' as const,
  name: 'CodeBuddy-1.44.0.exe',
  size: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
};
const manifest = { schemaVersion: 1, version: '1.44.0', artifacts: [artifact] };
const release = {
  id: 4,
  tag_name: 'codebuddy-1.44.0',
  draft: false,
  prerelease: false,
  body: 'Release notes',
  assets: [
    { id: 5, name: 'codebuddy-update.json', size: 300, state: 'uploaded' },
    {
      id: 6,
      name: artifact.name,
      size: bytes.length,
      state: 'uploaded',
      digest: `sha256:${artifact.sha256}`,
    },
  ],
};
const signal = () => new AbortController().signal;
const json = (value: unknown) => new Response(JSON.stringify(value));
const directories: string[] = [];
async function directory() {
  const value = await mkdtemp(path.join(tmpdir(), 'codebuddy-update-test-'));
  directories.push(value);
  return value;
}
afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function source(
  options: { bytes?: Buffer; releases?: unknown[]; revoked?: boolean } = {}
) {
  return new GitHubReleaseSource(
    async (url) => {
      expect(url).toMatch(/^https:\/\/api\.github\.com\/repos\/gcsagroup\/CodeBuddy-v1\//);
      if (url.includes('/releases?')) return json(options.releases || [release]);
      if (url.endsWith('/assets/5')) return json(manifest);
      if (url.endsWith('/releases/4'))
        return options.revoked ? new Response('', { status: 404 }) : json(release);
      if (url.endsWith('/assets/6')) return new Response(new Uint8Array(options.bytes || bytes));
      throw Error('Unexpected request');
    }
  );
}
describe('public GitHub update release contract', () => {
  it.each([[503, true], [429, false], [408, true], [400, false], [401, false], [403, false]])('classifies HTTP %i for bounded retry', async (status, retryable) => {
    const update = new GitHubReleaseSource(async () => new Response('', { status: Number(status) }));
    const error = await update.check('1.0.0', 'preview', 'win32', 'x64', signal()).catch(error => error);
    expect(error).toBeInstanceOf(Error);
    expect(error.retryable === true).toBe(retryable);
  });
  it('selects a newer compatible release, ignores older versions, draft and preview channels', async () => {
    expect((await source().check('1.43.9', 'stable', 'win32', 'x64', signal()))?.version).toBe(
      '1.44.0'
    );
    expect(await source().check('1.44.0', 'stable', 'win32', 'x64', signal())).toBeUndefined();
    expect(
      await source({ releases: [{ ...release, draft: true }] }).check(
        '1.43.9',
        'preview',
        'win32',
        'x64',
        signal()
      )
    ).toBeUndefined();
    const preview = source({ releases: [{ ...release, prerelease: true }] });
    expect(await preview.check('1.43.9', 'stable', 'win32', 'x64', signal())).toBeUndefined();
    expect((await preview.check('1.43.9', 'preview', 'win32', 'x64', signal()))?.version).toBe(
      '1.44.0'
    );
  });
  it('rejects wrong platform, duplicate artifacts, traversal, digest and version mismatch', () => {
    expect(() => selectArtifact(manifest, release, 'darwin', 'arm64')).toThrow();
    expect(() =>
      selectArtifact({ ...manifest, artifacts: [artifact, artifact] }, release, 'win32', 'x64')
    ).toThrow();
    expect(() =>
      selectArtifact(
        { ...manifest, artifacts: [{ ...artifact, name: '../escape.exe' }] },
        release,
        'win32',
        'x64'
      )
    ).toThrow();
    expect(() =>
      selectArtifact(
        { ...manifest, artifacts: [{ ...artifact, sha256: 'a'.repeat(64) }] },
        release,
        'win32',
        'x64'
      )
    ).toThrow();
    expect(() =>
      selectArtifact(manifest, { ...release, tag_name: 'codebuddy-9.0.0' }, 'win32', 'x64')
    ).toThrow();
  });
  it('verifies actual downloaded bytes and removes partial files on corruption', async () => {
    const good = source();
    const selected = (await good.check('1.43.9', 'stable', 'win32', 'x64', signal()))!;
    const root = await directory();
    const progress = vi.fn();
    const file = await good.download(selected, root, signal(), progress);
    expect(await readFile(file)).toEqual(bytes);
    expect(progress).toHaveBeenLastCalledWith(100);
    await expect(
      source({ bytes: Buffer.alloc(bytes.length) }).download(selected, root, signal(), progress)
    ).rejects.toThrow('校验失败');
    expect(await readdir(root)).toEqual([artifact.name]);
    expect(await readFile(file)).toEqual(bytes);
  });
  it('requires no login and never reads the user API, including for old version history', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(json([release]));
    vi.stubGlobal('fetch', fetch);
    await new GitHubReleaseSource().check('1.44.0', 'stable', 'win32', 'x64', signal());
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0][0]).toContain('/releases?');
    expect(fetch.mock.calls[0][1].headers).not.toHaveProperty('Authorization');
  });
  it('skips another architecture and finds a compatible version regardless of publication order', async () => {
    const other = { ...release, tag_name: 'codebuddy-1.45.0', assets: [{...release.assets[0], id: 7}] };
    const api = new GitHubReleaseSource(async url => {
      if (url.includes('/releases?')) return json([release, other]);
      if (url.endsWith('/7')) return json({...manifest, version:'1.45.0', artifacts:[{...artifact,arch:'arm64'}]});
      return json(manifest);
    });
    expect((await api.check('1.43.24','stable','win32','x64',signal()))?.version).toBe('1.44.0');
    expect(await api.check('1.43.24','stable','darwin','arm64',signal())).toBeUndefined();
    await expect(source({releases:[{...release,assets:[]}]}).check('1.43.24','stable','win32','x64',signal())).rejects.toThrow('缺少更新清单');
  });
  it('checks for withdrawal before downloading', async () => {
    const selected = (await source().check('1.43.9', 'stable', 'win32', 'x64', signal()))!;
    await expect(
      source({ revoked: true }).download(selected, await directory(), signal(), vi.fn())
    ).rejects.toThrow('撤回');
  });
  it('strips credentials on CDN redirects and rejects untrusted hosts', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: {
            location: 'https://release-assets.githubusercontent.com/file?signature=fixture',
          },
        })
      )
      .mockResolvedValueOnce(new Response('file'));
    vi.stubGlobal('fetch', request);
    await githubRequest(
      'https://api.github.com/repos/gcsagroup/CodeBuddy-v1/releases/assets/1',
      signal(),
      true
    );
    expect(request.mock.calls[0][1].headers.Authorization).toBeUndefined();
    expect(request.mock.calls[1][1].headers).toBeUndefined();
    request.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: 'https://evil.example/file' } })
    );
    await expect(
      githubRequest('https://api.github.com/repos/gcsagroup/CodeBuddy-v1/releases/assets/1', signal(), true)
    ).rejects.toThrow('destination');
    expect(request).toHaveBeenCalledTimes(3);
  });
});

describe('resumable release downloads', () => {
  const partial = (root: string) => path.join(root, artifact.sha256 + '.partial');
  const chunk = (start: number) =>
    new Response(new Uint8Array(bytes.subarray(start)), {
      status: 206,
      headers: { 'Content-Range': `bytes ${start}-${bytes.length - 1}/${bytes.length}` },
    });
  async function fixture(reply: (offset: number) => Response) {
    const selected = (await source().check('1.0.0', 'stable', 'win32', 'x64', signal()))!;
    const root = await directory();
    const request = vi.fn(
      async (url: string, _signal: AbortSignal, _binary?: boolean, offset = 0) =>
        url.endsWith('/releases/4') ? json(release) : reply(offset)
    );
    return { selected, root, request, api: new GitHubReleaseSource(request) };
  }
  it('re-reads the release and resumes a truncated body from durable bytes', async () => {
    const offsets: number[] = [];
    const { api, root, selected, request } = await fixture((offset) => {
      offsets.push(offset);
      return offset ? chunk(offset) : new Response(new Uint8Array(bytes.subarray(0, 7)));
    });
    const progress = vi.fn();
    const file = await api.download(selected, root, signal(), progress);
    expect(await readFile(file)).toEqual(bytes);
    expect(offsets).toEqual([0, 7]);
    expect(request).toHaveBeenCalledTimes(4);
    expect(progress).toHaveBeenCalledWith(
      expect.any(Number),
      expect.objectContaining({ retry: 1, received: 7 })
    );
  });
  it.each([200, 416])(
    'starts fresh on HTTP %i instead of appending a full file',
    async (status) => {
      const { api, root, selected } = await fixture((offset) =>
        offset && status === 416
          ? new Response(null, { status })
          : new Response(new Uint8Array(bytes))
      );
      await writeFile(partial(root), bytes.subarray(0, 5));
      expect(await readFile(await api.download(selected, root, signal(), vi.fn()))).toEqual(bytes);
    }
  );
  it('never appends an invalid range or passes it to the installer', async () => {
    const { api, root, selected } = await fixture(() => chunk(3));
    await writeFile(partial(root), bytes.subarray(0, 5));
    await expect(api.download(selected, root, signal(), vi.fn())).rejects.toThrow('范围');
    expect(await readFile(partial(root))).toEqual(bytes.subarray(0, 5));
  });
  it('aborts backoff immediately on cancellation and preserves the partial', async () => {
    const { api, root, selected, request } = await fixture(
      () => new Response(null, { status: 503 })
    );
    await writeFile(partial(root), bytes.subarray(0, 5));
    const abort = new AbortController();
    await expect(
      api.download(selected, root, abort.signal, (_, p) => {
        if (p?.retry) abort.abort();
      })
    ).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(2);
    expect(await readFile(partial(root))).toEqual(bytes.subarray(0, 5));
  });
  it('rejects corrupt cached bytes even when the server returns a valid suffix', async () => {
    const { api, root, selected } = await fixture(chunk);
    await writeFile(partial(root), Buffer.alloc(6));
    await expect(api.download(selected, root, signal(), vi.fn())).rejects.toThrow('校验失败');
    expect(await readdir(root)).toEqual([]);
  });
  it('does not retry a withdrawn release or download even a complete cached partial', async () => {
    const { root, selected } = await fixture(chunk);
    await writeFile(partial(root), bytes);
    const request = vi.fn(async () => new Response(null, { status: 404 }));
    await expect(
      new GitHubReleaseSource(request).download(selected, root, signal(), vi.fn())
    ).rejects.toThrow('撤回');
    expect(request).toHaveBeenCalledOnce();
    expect(await readdir(root)).toEqual([artifact.sha256 + '.partial']);
  });
  it('passes Range through GitHub redirects without forwarding API credentials', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: 'https://release-assets.githubusercontent.com/file' },
        })
      )
      .mockResolvedValueOnce(chunk(5));
    vi.stubGlobal('fetch', request);
    await githubRequest(
      'https://api.github.com/repos/gcsagroup/CodeBuddy-v1/releases/assets/6',
      signal(),
      true,
      5
    );
    expect(request.mock.calls[0][1].headers.Range).toBe('bytes=5-');
    expect(request.mock.calls[1][1].headers).toEqual({ Range: 'bytes=5-' });
  });
});
