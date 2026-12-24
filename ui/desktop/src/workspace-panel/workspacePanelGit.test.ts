import { createRequire } from 'node:module';
import { test, expect } from 'vitest';
import { mkdtemp, writeFile, mkdir, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { readPanelGit } from './workspacePanelGit';
import type { GitRange } from './workspacePanelTypes';

test('isolates repository scopes, staged reversals, renames and ignored files', async () => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'cbd-review-')));
  const { createGitReader } = createRequire(import.meta.url)('../../../../runtime/git-extension.mjs');
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'core.hooksPath=disabled',
        '-c',
        'user.name=test',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { cwd: root, windowsHide: true, stdio: 'pipe' }
    );
  const read = (range?: GitRange, file?: string, dir = root) =>
    readPanelGit(
      dir,
      { scope: { sessionId: 'test', root: dir }, action: 'review-git', range, file },
      async () => createGitReader(dir)
    );
  const write = (file: string, value: string) => writeFile(path.join(root, file), value + '\n');
  expect((await read()).repository).toBe(false);
  git('init', '-b', 'main');
  await write('a.txt', 'base');
  await write('b.txt', 'before');
  await write('.gitignore', 'ignored');
  git('add', '.');
  expect((await read({ kind: 'uncommitted' })).gitFiles).toHaveLength(3);
  git('commit', '-m', 'first');
  git('switch', '-c', 'topic');
  await write('b.txt', 'topic');
  git('commit', '-am', 'second');
  await write('a.txt', 'index');
  git('add', 'a.txt');
  await write('a.txt', 'base');
  git('mv', 'b.txt', '文 档.txt');
  await write('new.txt', 'new');
  await write('ignored', 'private');
  const meta = await read();
  expect(meta.commits?.[0].subject).toBe('second');
  expect((await read({ kind: 'branch', ref: 'main' })).gitFiles?.map((f) => f.path)).toEqual([
    'b.txt',
  ]);
  expect(
    (await read({ kind: 'commit', ref: meta.commits![0].id })).gitFiles?.map((f) => f.path)
  ).toEqual(['b.txt']);
  expect((await read({ kind: 'staged' }, 'a.txt')).data).toContain('+index');
  expect((await read({ kind: 'unstaged' }, 'a.txt')).data).toContain('-index');
  const files = (await read({ kind: 'uncommitted' })).gitFiles!;
  expect(files.map((f) => f.path)).toEqual(['文 档.txt', 'new.txt']);
  expect(files[0].previous).toBe('b.txt');
  await mkdir(path.join(root, 'sub'));
  expect((await read(undefined, undefined, path.join(root, 'sub'))).repository).toBe(false);
}, 30000);
