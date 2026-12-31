import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { runGitHubCli } from '../github/githubCliAuth';

import type { GitFileStat, PanelReply, PanelRequest } from './workspacePanelTypes';

type Request = Extract<PanelRequest, { action: 'review-git' }>;
export interface Reader {
  status(root: string, signal?: AbortSignal, options?: { compact: boolean; timeout?: number }): Promise<Record<string, unknown>>;
  conflicts(root: string, signal?: AbortSignal, options?: { includeResolutions: boolean }): Promise<Record<string, unknown>>;
  root(): Promise<string>;
  cloneGithub(slug: string, configure: () => Promise<void>): Promise<unknown>;
  run(
    args: string[],
    options: { directory: string; allowedExitCodes?: number[]; timeout?: number; expectedDirectory?: string; stillBound?: () => boolean }
  ): Promise<{ stdout: Buffer; exitCode: number }>;
}

// Limit only the optional enumeration of untracked files. A directory summary
// still uses the normal Git reader deadline and propagates any failure.
const fileListTimeout = 3000;
function canGroupUntracked(error: unknown) {
  const cause = (error as { cause?: { code?: string; killed?: boolean } } | null)?.cause;
  return cause?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' || cause?.killed === true;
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

// Only a github.com repository identity crosses the IPC boundary. Never return a
// raw credential-bearing URL, or contact a host supplied by a repository.
export function githubSlug(url: string) {
  const match = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([a-z0-9-]+)\/([\w.-]+?)\/?$/i.exec(url);
  const name = match?.[2].replace(/\.git$/i, '');
  return match && name && name !== '.' && name !== '..' ? match[1] + '/' + name : undefined;
}

const githubQuery = `query($owner:String!,$repo:String!,$ref:String!){
 repository(owner:$owner,name:$repo) {
 nameWithOwner defaultBranchRef{name}
 ref(qualifiedName:$ref){target{oid ... on Commit{statusCheckRollup{state}}}}
 pullRequests(first:10,states:OPEN,orderBy:{field:UPDATED_AT,direction:DESC}){
   nodes{number title headRefName headRefOid baseRefName updatedAt author{login} comments{totalCount} changedFiles additions deletions}
 }
 issues(first:10,states:OPEN,orderBy:{field:UPDATED_AT,direction:DESC}){
   nodes{number title updatedAt author{login} comments{totalCount}}
 }
 }
}`;

// Only the explicitly opened repository. Never discover files in an enclosing project.
export async function readPanelGit(
  root: string,
  { range, file, previous, overview, historyBranch, historyBase, groupUntracked }: Request,
  loadReader: () => Promise<Reader>
): Promise<PanelReply> {
  const marker = await lstat(path.join(root, '.git')).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
  });
  if (!marker || marker.isSymbolicLink()) return { repository: false };
  const reader = await loadReader();
  if (path.relative(root, await reader.root())) throw Error('Repository changed');
  const run = async (args: string[], allowedExitCodes = [0], timeout?: number) =>
    (await reader.run(args, { directory: root, allowedExitCodes, timeout })).stdout.toString('utf8');
  const remoteSlug = async (remote: string, push = false) => {
    if (!/^[\w][\w.-]*$/.test(remote)) return undefined;
    const url = await run(['remote', 'get-url', ...(push ? ['--push'] : []), '--all', remote], [0, 2, 128]);
    return githubSlug(url.trim());
  };
  if (overview === 'project' || overview === 'github' || overview === 'branches') {
    // Resolve the target from local refs, never from renderer-supplied URLs.
    const ref = (await run(['symbolic-ref', '--quiet', 'HEAD'], [0, 1])).trim();
    const localBranch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : null;
    const [remote, remoteRef] = localBranch
      ? (await run(['for-each-ref', '--format=%(upstream:remotename)%09%(upstream:remoteref)', '--count=1', ref])).trimEnd().split('\t')
      : [];
    const slug = await remoteSlug(remote || 'origin');
    if (overview === 'project')
      return { repository: true, projectGit: slug ? { slug, branch: localBranch } : undefined };
    if (overview === 'branches') {
      if (!slug) return { repository: true };
      // Only query while the picker is open. Do not fetch or update the working copy.
      const rows = await runGitHubCli([
        'api', '--hostname', 'github.com', '--paginate', 'repos/' + slug + '/branches?per_page=100',
        '--jq', '.[] | [.name, .commit.sha] | @tsv',
      ]);
      const tips = rows.split(/\r?\n/).filter(Boolean).map(line => {
        const [name, head] = line.split('\t');
        if (!name || !/^[a-f0-9]{40}$/.test(head)) throw Error('Invalid GitHub branch');
        return { name, head };
      });
      return { repository: true, remoteBranches: { slug, remote: remote || 'origin', tips } };
    }
    if (!slug || !localBranch) return { repository: true };
    const branch = remoteRef?.startsWith('refs/heads/') ? remoteRef.slice('refs/heads/'.length) : localBranch;
    const [owner,repo] = slug.split('/');
    const reply = JSON.parse(await runGitHubCli(['api','--hostname','github.com','graphql',
      '-f','query='+githubQuery,'-f','owner='+owner,'-f','repo='+repo,'-f','ref=refs/heads/'+branch]));
    if (reply.errors || !reply.data?.repository || reply.data.repository.nameWithOwner.toLowerCase() !== slug.toLowerCase())
      throw Error('GitHub repository unavailable');
    return { repository:true, github:reply.data.repository, githubBranch:branch };
  }
  if (overview) {
    const compact = overview !== 'files';
    const listing = reader.status(root, undefined, {
      compact,
      timeout: compact ? undefined : fileListTimeout,
    }).catch(error => {
      if (compact || !canGroupUntracked(error)) throw error;
      return reader.status(root, undefined, { compact: true });
    });
    const [status, conflicts, head, tracking] = await Promise.all([
      listing,
      reader.conflicts(root, undefined, { includeResolutions: true }),
      run(['rev-parse','--verify','--quiet','HEAD'], [0,1]),
      run(['rev-parse','--verify','--quiet','@{upstream}'], [0,1,128]),
    ]);
    const upstream = typeof status.upstream === 'string' ? status.upstream : '';
    const split = upstream.indexOf('/');
    const remote = split > 0 ? upstream.slice(0,split) : 'origin';
    const branch = split > 0 ? upstream.slice(split+1) : String(status.branch);
    const [slug, pushSlug] = await Promise.all([remoteSlug(remote), remoteSlug(remote, true)]);
    const separatePushTarget = !!slug && slug.toLowerCase() !== pushSlug?.toLowerCase();
    const noRemotes = !slug && !(await run(['remote'])).trim();
    return {repository:true, checkout:{status,conflicts,head:head.trim(),tracking:upstream ? tracking.trim() : '',slug,branch,remote,noRemotes,separatePushTarget}};
  }
  if (!range) {
    const [refs, current] = await Promise.all([
      run(['for-each-ref', '--format=%(refname:strip=2)%09%(objectname)', 'refs/heads/']),
      historyBranch === undefined ? run(['rev-parse', '--verify', '--quiet', 'HEAD'], [0, 1]) : '',
    ]);
    const tips = new Map(refs.split(/\r?\n/).filter(Boolean).map(line => {
      const [name, oid] = line.split('\t');
      return [name, oid] as const;
    }));
    const branches = [...tips.keys()];
    const head = historyBranch === undefined ? current.trim() : tips.get(historyBranch);
    if (head === undefined) throw Error('Branch unavailable');
    if (!head) return { repository: true, branches, commits: [] };
    if (historyBase !== undefined && (typeof historyBase !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(historyBase)))
      throw Error('Invalid tracking revision');
    // Pin both reads to the same commit. Merge history can interleave shared and local commits.
    const [history, outgoing] = await Promise.all([
      run(['log', '-50', '--format=%H%x09%P%x09%at%x09%an%x09%s', head, '--']),
      historyBase && historyBase !== head
        ? run(['rev-list', '-51', head, '^' + historyBase, '--'])
        : undefined,
    ]);
    return {
      repository: true,
      branches,
      outgoing: outgoing?.trim().split(/\r?\n/).filter(Boolean),
      commits: history.split(/\r?\n/).filter(Boolean).map((line) => {
        const [id, parents, timestamp, author, ...subject] = line.split('\t');
        return { id, isMerge: parents.includes(' '), subject: subject.join('\t'), author, time: Number(timestamp) * 1000 };
      }),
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
    case 'branch': {
      if (typeof range.ref !== 'string' || !range.ref || range.ref.length > 1024)
        throw Error('Invalid branch');
      const ref = 'refs/heads/' + range.ref;
      await run(['check-ref-format', ref]);
      if (range.compare === 'tips') args.push(ref, 'HEAD');
      else {
        const base = (await run(['merge-base', ref, 'HEAD'], [0, 1])).trim();
        if (!base) return { unrelatedHistories: true };
        args.push(base, range.compare === 'incoming' ? ref : 'HEAD');
      }
      break;
    }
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
    const list = ['ls-files', '--others', '--exclude-standard', '-z'];
    const folders = () => run([...list, '--directory', '--no-empty-directory', '--']);
    // Reuse the overview's listing mode, but always read fresh paths from Git.
    const others = groupUntracked === true
      ? await folders()
      : await run([...list, '--'], [0], fileListTimeout).catch(error => {
          if (!canGroupUntracked(error)) throw error;
          return folders();
        });
    for (const name of others.split('\0'))
      if (name) gitFiles.push({ path: name, added: 0, removed: 0, untracked: true });
  }
  // Net changes can cancel out even though the index still contains a commit.
  if (range.kind === 'uncommitted') {
    const staged = await run(['diff', '--cached', '--no-ext-diff', '--no-textconv', '--find-renames', '--ignore-submodules=all', '--diff-filter=u', '--name-only', '-z', '--']);
    if (staged) return { gitFiles, stagedCount: staged.split('\0').filter(Boolean).length };
  }
  return { gitFiles };
}
