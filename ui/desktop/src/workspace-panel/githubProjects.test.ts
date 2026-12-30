import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtemp, realpath, writeFile, readFile, rename, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import { cloneProject, pendingProject, publishProject } from './githubProjects';
import { runGitHubCli } from '../github/githubCliAuth';

vi.mock('../github/githubCliAuth', () => ({ runGitHubCli: vi.fn(), requireGitHubNetwork: vi.fn() }));
const { createGitReader } = createRequire(import.meta.url)('../../../../runtime/git-extension.mjs');
test('local initialization is bound to the chosen folder and does not contact GitHub or overwrite a checkout', async () => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'cbd-local-init-')));
  const reader = createGitReader(root);
  const options = { mode: 'local' as const, storage: root, stillBound: () => true };
  await expect(publishProject(root, '', reader, { ...options, stillBound: () => false })).rejects.toThrow();
  await expect(publishProject(root, 'alice/test', reader, options)).rejects.toThrow();
  await writeFile(path.join(root, 'draft.txt'), 'local');
  expect(await publishProject(root, '', reader, options)).toBe(true);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  expect(git('status', '--short')).toBe('?? draft.txt');
  expect(git('remote')).toBe('');
  await expect(publishProject(root, '', reader, options)).rejects.toThrow();
  expect(runGitHubCli).not.toHaveBeenCalled();
});

test('rejects arbitrary clone destinations and non-GitHub hosts before network access', async () => {
  for (const url of [
    '../path',
    'https://github.com@evil.com/org/repo',
    'https://github.com/a/../b',
    '--local',
    'a/b?key=secret',
  ]) {
    await expect(cloneProject(tmpdir(), url, createGitReader)).rejects.toThrow();
  }
  expect(runGitHubCli).not.toHaveBeenCalled();
});
test('publish requires owner and confirmation, initializes only the child and never stages files or replaces a remote', async () => {
  const parent = await realpath(await mkdtemp(path.join(tmpdir(), 'cbd-projects-')));
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const options = { mode: 'create' as const, storage: parent + '-profile', stillBound: () => true };
  git(parent, 'init', '-q');
  const child = await mkdtemp(path.join(parent, 'child-'));
  await writeFile(path.join(child, 'private.txt'), 'local');
  const reader = createGitReader(child);
  vi.mocked(runGitHubCli).mockImplementation(async (args) =>
    args.includes('user')
      ? '{"login":"alice","id":42,"node_id":"U_alice"}'
      : '{"id":123,"ownerId":42,"full_name":"alice/test","private":true}'
  );
  await expect(publishProject(child, 'bob/test', reader, options)).rejects.toThrow();
  await expect(publishProject(child, 'alice/test', reader, { ...options, stillBound: () => false })).rejects.toThrow();
  expect(git(child, 'rev-parse', '--show-prefix')).not.toBe('');
  expect(await publishProject(child, 'alice/test', reader, options)).toBe(true);
  expect(git(child, 'remote', 'get-url', 'origin')).toBe('https://github.com/alice/test.git');
  expect(git(child, 'ls-files')).toBe('');
  expect(await readFile(path.join(child, 'private.txt'), 'utf8')).toBe('local');
  expect(git(parent, 'remote')).toBe('');
  await expect(publishProject(child, 'alice/new', reader, options)).rejects.toThrow();
  const writes = vi.mocked(runGitHubCli).mock.calls.filter(([args]) => args.includes('graphql'));
  expect(writes).toHaveLength(1);
  expect(writes[0][0]).toContain('owner=U_alice');
  expect(writes[0][0]).toContainEqual(expect.stringContaining('visibility: PRIVATE'));
}, 20000);

test.each(['config', 'remote'])('does not redirect %s writes to a parent when the child checkout disappears', async operation => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'cbd-parent-')));
  execFileSync('git', ['init', '-q'], { cwd: root });
  const before = await readFile(path.join(root, '.git/config'), 'utf8');
  const child = await mkdtemp(path.join(root, 'child-'));
  const reader = createGitReader(child);
  const run = reader.run;
  let moved = false;
  reader.run = async (args: string[], opts: object) => {
    if (!moved && args.includes(operation) && args.includes(operation === 'remote' ? 'add' : '--add')) {
      await rename(path.join(child, '.git'), path.join(child, 'moved'));
      moved = true;
    }
    return run(args, opts);
  };
  vi.mocked(runGitHubCli).mockImplementation(async args => args.includes('user')
    ? '{"login":"alice","id":42,"node_id":"U_alice"}' : '{"id":123,"ownerId":42,"full_name":"alice/test","private":true}');
  const storage = root + '-profile';
  await expect(publishProject(child, 'alice/test', reader, { mode: 'create', storage, stillBound: () => true })).rejects.toThrow();
  expect(moved).toBe(true);
  expect(await readFile(path.join(root, '.git/config'), 'utf8')).toBe(before);
  expect(await pendingProject(storage, child)).toBe('alice/test');
}, 20000);

test.each(['retry', 'cancel', 'replaced', 'account', 'directory', 'checkout'])('after remote creation, %s never creates a second repository', async (mode) => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'cbd-recover-')));
  const storage = root + '-profile';
  const options = { storage, stillBound: () => true, mode: 'create' as const };
  const repo = { id: 123, ownerId: 42, full_name: 'alice/test', private: true };
  let accountId = 42;
  vi.mocked(runGitHubCli).mockClear().mockImplementation(async args => {
    if (args.includes('user')) return JSON.stringify({ login: 'alice', id: accountId, node_id: 'U_alice' });
    if (args.includes('repos/alice/test') && mode === 'replaced') return JSON.stringify({ ...repo, id: 124 });
    return JSON.stringify(repo);
  });
  const reader = createGitReader(root);
  const run = reader.run;
  reader.run = async (args: string[], opts: object) => {
    if (args.includes('remote') && args.includes('add')) throw Error('Locked');
    return run(args, opts);
  };
  await expect(publishProject(root, 'alice/test', reader, options)).rejects.toThrow('Locked');
  expect(await pendingProject(storage, root)).toBe('alice/test');
  await expect(publishProject(root, 'alice/test', reader, options)).rejects.toThrow();
  if (mode === 'account') accountId++;
  if (mode === 'directory' || mode === 'checkout') {
    const target = mode === 'directory' ? root : path.join(root, '.git');
    await rename(target, target + '-original');
    await mkdir(target);
  }
  if (mode !== 'cancel') {
    const retry = publishProject(root, 'alice/test', createGitReader(root), { ...options, mode: 'retry' });
    if (mode === 'retry') {
      expect(await retry).toBe(true);
      expect(await pendingProject(storage, root)).toBeUndefined();
    } else await expect(retry).rejects.toThrow();
  }
  expect(vi.mocked(runGitHubCli).mock.calls.filter(([args]) => args.includes('graphql'))).toHaveLength(1);
  if (mode === 'directory' || mode === 'checkout') return;
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  expect(git('remote')).toBe(mode === 'retry' ? 'origin' : '');
  expect(git('config', '--local', '--get-all', 'credential.https://github.com.helper')).toBe('!gh auth git-credential');
}, 20000);

test('an interrupted init can be explicitly abandoned without touching either repository', async () => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'cbd-interrupted-')));
  const storage = root + '-profile';
  const options = { storage, stillBound: () => true, mode: 'create' as const };
  vi.mocked(runGitHubCli).mockClear().mockImplementation(async args => args.includes('user')
    ? '{"login":"alice","id":42,"node_id":"U_alice"}' : '{"id":123,"ownerId":42,"full_name":"alice/test","private":true}');
  const reader = createGitReader(root);
  const run = reader.run;
  reader.run = async (args: string[], opts: object) => {
    const result = await run(args, opts);
    if (args.includes('init')) throw Error('Interrupted');
    return result;
  };
  await expect(publishProject(root, 'alice/test', reader, options)).rejects.toThrow('Interrupted');
  const fresh = createGitReader(root);
  await expect(publishProject(root, 'alice/test', fresh, { ...options, mode: 'retry' })).rejects.toThrow();
  const discard = { ...options, mode: 'discard' as const };
  const config = path.join(root, '.git/config');
  const before = await readFile(config, 'utf8');
  await expect(publishProject(root, 'alice/other', fresh, discard)).rejects.toThrow();
  await expect(publishProject(root, 'alice/test', fresh, { ...discard, stillBound: () => false })).rejects.toThrow();
  expect(await pendingProject(storage, root)).toBe('alice/test');
  vi.mocked(runGitHubCli).mockClear();
  expect(await publishProject(root, 'alice/test', fresh, discard)).toBe(false);
  expect(runGitHubCli).not.toHaveBeenCalled();
  expect(await pendingProject(storage, root)).toBeUndefined();
  expect(await readFile(config, 'utf8')).toBe(before);
  expect(await publishProject(root, 'alice/test', fresh, { ...options, mode: 'link' })).toBe(true);
  expect(vi.mocked(runGitHubCli).mock.calls.some(([args]) => args.includes('graphql'))).toBe(false);
}, 20000);

test('linking an initialized checkout preserves its configured credential helper', async () => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'cbd-existing-')));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q');
  const key = 'credential.https://github.com.helper';
  git('config', '--local', key, 'manager');
  vi.mocked(runGitHubCli).mockClear().mockImplementation(async args => args.includes('user')
    ? '{"login":"alice","id":42,"node_id":"U_alice"}' : '{"id":123,"ownerId":42,"full_name":"alice/test","private":true}');
  expect(await publishProject(root, 'alice/test', createGitReader(root), { mode: 'link', storage: root+'-profile', stillBound: () => true })).toBe(true);
  expect(vi.mocked(runGitHubCli).mock.calls.some(([args]) => args.includes('graphql'))).toBe(false);
  expect(git('config', '--local', '--get-all', key)).toBe('manager');
}, 20000);
