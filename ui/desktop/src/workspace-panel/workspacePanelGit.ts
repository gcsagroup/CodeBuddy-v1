import { lstat } from 'node:fs/promises';
import path from 'node:path';

import type { GitFileStat, PanelReply, PanelRequest } from './workspacePanelTypes';

type Request = Extract<PanelRequest, { action: 'review-git' }>;
interface Reader {
  root(): Promise<string>;
  run(
    args: string[],
    options: { directory: string; allowedExitCodes?: number[] }
  ): Promise<{ stdout: Buffer; exitCode: number }>;
}

function stats(output: string) {
  const fields = output.split('\0');
  const files: GitFileStat[] = [];
  for (let i = 0; i < fields.length - 1; i++) {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(fields[i]);
    if (!match) throw Error('Invalid Git file statistics');
    const previous = match[3] ? undefined : fields[++i];
    const file = match[3] || fields[++i];
    if (!file) throw Error('Invalid Git path');
    files.push({
      path: file,
      previous,
      added: Number(match[1]) || 0,
      removed: Number(match[2]) || 0,
      binary: match[1] === '-',
    });
  }
  return files;
}

// Only the explicitly opened repository. Never discover files in an enclosing project.
export async function readPanelGit(
  root: string,
  { range, file, previous }: Request,
  loadReader: () => Promise<Reader>
): Promise<PanelReply> {
  const marker = await lstat(path.join(root, '.git')).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
  });
  if (!marker || marker.isSymbolicLink()) return { repository: false };
  const reader = await loadReader();
  if (path.relative(root, await reader.root())) throw Error('Repository changed');
  const run = async (args: string[], allowedExitCodes = [0]) =>
    (await reader.run(args, { directory: root, allowedExitCodes })).stdout.toString('utf8');
  if (!range) {
    const branches = (await run(['for-each-ref', '--format=%(refname:short)', 'refs/heads/']))
      .split('\n')
      .filter(Boolean);
    const head = await run(['rev-parse', '--verify', '--quiet', 'HEAD'], [0, 1]);
    const history = head ? await run(['log', '-50', '--format=%H%x09%s', 'HEAD', '--']) : '';
    return {
      repository: true,
      branches,
      commits: history
        .split('\n')
        .filter(Boolean)
        .map((line) => ({ id: line.split('\t')[0], subject: line.slice(line.indexOf('\t') + 1) })),
    };
  }
  const args = [
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--no-color',
    '--find-renames',
    '--ignore-submodules=all',
  ];
  switch (range.kind) {
    case 'uncommitted': {
      const head = (await run(['rev-parse', '--verify', '--quiet', 'HEAD'], [0, 1])).trim();
      if (head) args.push(head);
      else {
        // An unborn repository has no HEAD. Compare with Git's empty tree.
        args.push((await run(['hash-object', '-t', 'tree', '--stdin'])).trim());
      }
      break;
    }
    case 'unstaged':
      break;
    case 'staged':
      args.push('--cached');
      break;
    case 'commit':
      if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(range.ref)) throw Error('Invalid commit');
      args.splice(0, 1, 'show', '--format=', '--first-parent', '--diff-merges=first-parent');
      args.push(range.ref);
      break;
    case 'branch':
      if (typeof range.ref !== 'string' || !range.ref || range.ref.length > 1024)
        throw Error('Invalid branch');
      args.push((await run(['merge-base', 'refs/heads/' + range.ref, 'HEAD'])).trim(), 'HEAD');
      break;
    default:
      throw Error('Unknown comparison');
  }
  if (file !== undefined) {
    const paths = previous === undefined ? [file] : [previous, file];
    if (
      paths.some(
        (p) => typeof p !== 'string' || !p || path.isAbsolute(p) || p.split(/[\\/]/).includes('..')
      )
    )
      throw Error('Invalid file');
    const patch = await run([...args, '--patch', '--', ...paths]);
    const lines = patch.split('\n', 1201);
    return {
      data: lines.slice(0, 1200).join('\n').slice(0, 131072),
      truncated: lines.length > 1200 || patch.length > 131072,
    };
  }
  const gitFiles = stats(await run([...args, '--numstat', '-z', '--']));
  if (range.kind === 'uncommitted' || range.kind === 'unstaged') {
    const others = await run(['ls-files', '--others', '--exclude-standard', '-z', '--']);
    for (const name of others.split('\0'))
      if (name) gitFiles.push({ path: name, added: 0, removed: 0, untracked: true });
  }
  return { gitFiles };
}
