import { createRequire } from 'node:module';
import { test, expect } from 'vitest';
import { mkdtemp, writeFile, mkdir, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { githubSlug, readPanelGit } from './workspacePanelGit';
import type { GitRange } from './workspacePanelTypes';

test('only sends a public GitHub host and repository identity to the dashboard', () => {
  expect(githubSlug('git@github.com:owner/project.git')).toBe('owner/project');
  expect(githubSlug('https://github.com/owner/project')).toBe('owner/project');
  for (const url of [
    'https://user:secret@github.com/owner/project',
    'https://github.com.local/owner/project',
    'https://github.com/owner/../project',
    'https://github.com/owner/project?token=secret',
    'https://github.com/owner/project\nhttps://github.com/other/repo',
  ]) expect(githubSlug(url)).toBeUndefined();
});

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
  expect(await read({ kind: 'uncommitted' })).toMatchObject({ gitFiles: [], stagedCount: 1 });
  await write('b.txt', 'only on disk');
  const mixed = await read({ kind: 'uncommitted' });
  expect(mixed.gitFiles?.map(f => f.path)).toEqual(['b.txt']);
  expect(mixed.stagedCount).toBe(1);
  expect((await read({ kind: 'staged' })).gitFiles?.map(f => f.path)).toEqual(['a.txt']);
  expect(git('diff', '--cached', '--name-only').toString().trim()).toBe('a.txt');
  await write('b.txt', 'topic');
  expect((await read({ kind: 'branch', ref: 'main', compare: 'incoming' })).gitFiles).toEqual([]);
  expect((await read({ kind: 'branch', ref: 'main', compare: 'tips' })).gitFiles?.[0].path).toBe('b.txt');
  git('mv', 'b.txt', '文 档.txt');
  await write('new.txt', 'new');
  await write('ignored', 'private');
  const { checkout } = await readPanelGit(
    root,
    { scope: { sessionId: 'test', root }, action: 'review-git', overview: 'local' },
    async () => createGitReader(root)
  );
  expect(checkout?.branch).toBe('topic');
  expect(checkout?.head).toBe(git('rev-parse', 'HEAD').toString().trim());
  expect(checkout?.status.commit_preflight_id).toBeTruthy();
  expect(checkout?.slug).toBeUndefined();
  const project = () => readPanelGit(root,
    { scope: { sessionId: '', root }, action: 'review-git', overview: 'project' },
    async () => ({ ...createGitReader(root), status: () => { throw Error('unexpected tree scan'); } }));
  expect((await project()).projectGit).toBeUndefined();
  const unlinked = await readPanelGit(
    root,
    { scope: { sessionId: 'test', root }, action: 'review-git', overview: 'github' },
    async () => ({ ...createGitReader(root), status: () => { throw Error('unexpected tree scan'); } })
  );
  expect(unlinked).toEqual({ repository: true });
  git('remote','add','origin','git@github.com:octo/demo.git');
  expect((await project()).projectGit).toEqual({ slug:'octo/demo', branch:'topic' });
  git('remote', 'set-url', '--push', 'origin', 'https://github.com/octo/fork.git');
  const split = await readPanelGit(
    root,
    { scope: { sessionId: 'test', root }, action: 'review-git', overview: 'local' },
    async () => createGitReader(root)
  );
  expect(split.checkout).toMatchObject({ slug: 'octo/demo', separatePushTarget: true });
  git('remote','remove','origin');
  const meta = await read();
  expect(meta.commits?.[0].subject).toBe('second');
  const history = (options: { historyBase?: string; historyBranch?: string }) =>
    readPanelGit(root, { scope: {sessionId:'test',root}, action:'review-git',...options },
      async () => createGitReader(root));
  const main = git('rev-parse','main').toString().trim();
  const current = await history({ historyBase:main });
  expect(current.outgoing).toEqual([checkout?.head]);
  const preview = await history({historyBranch:'main'});
  expect(preview.commits?.map(c=>c.id)).toEqual([main]);
  expect(preview.commits?.[0].author).toBe('test');
  await expect(history({ historyBranch:'main~1' })).rejects.toThrow('Branch unavailable');
  await expect(history({ historyBase:'--all' })).rejects.toThrow('Invalid tracking revision');
  expect(git('branch','--show-current').toString().trim()).toBe('topic');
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
  await write('sub/new.txt', 'new');
  const { gitFiles } = await readPanelGit(
    root,
    { scope: { sessionId: 'test', root }, action: 'review-git', range: { kind: 'unstaged' } },
    async () => {
      const reader = createGitReader(root);
      return {
        ...reader,
        run: async (args: string[], options: object) => {
          if (args[0] === 'ls-files' && !args.includes('--directory'))
            throw Object.assign(new Error('timeout'), { cause: { killed: true } });
          return reader.run(args, options);
        },
      };
    }
  );
  expect(gitFiles?.some(file => file.path === 'sub/' && file.untracked)).toBe(true);
  expect(gitFiles?.some(file => file.path === 'a.txt')).toBe(true);
  const grouped = await readPanelGit(root, {
    scope: { sessionId: 'test', root }, action: 'review-git', range: { kind: 'unstaged' }, groupUntracked: true,
  }, async () => createGitReader(root));
  expect(grouped.gitFiles?.map(file => file.path)).toContain('sub/');
  expect(grouped.gitFiles?.map(file => file.path)).not.toContain('sub/new.txt');
  expect((await read(undefined, undefined, path.join(root, 'sub'))).repository).toBe(false);

  // An unresolved merge has index entries but no committable version of a.txt.
  git('commit', '-m', 'stage and rename');
  git('switch', '-c', 'other');
  await write('a.txt', 'first change');
  git('commit', '-am', 'first side');
  git('switch', 'topic');
  await write('a.txt', 'different change');
  git('commit', '-am', 'other side');
  expect(() => git('merge', 'other')).toThrow();
  expect(git('diff', '--name-only', '--diff-filter=U').toString().trim()).toBe('a.txt');
  expect((await read({ kind: 'uncommitted' })).stagedCount).toBeUndefined();
  git('add', 'new.txt');
  expect((await read({ kind: 'uncommitted' })).stagedCount).toBe(1);
  await write('a.txt', 'resolved');
  git('add', 'a.txt');
  git('commit', '-m', 'resolve');
  const merged = await read();
  expect(merged.commits?.[0]).toMatchObject({ subject: 'resolve', isMerge: true });
  expect(merged.commits?.[1].isMerge).toBe(false);
}, 30000);
