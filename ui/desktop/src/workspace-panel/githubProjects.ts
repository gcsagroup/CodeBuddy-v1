import { createPrivateRepoFields } from '../../../../runtime/github-create.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, rmdir, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { proposeTaskPath } from '../codepro/taskPath';
import { requireGitHubNetwork, runGitHubCli } from '../github/githubCliAuth';
import { githubSlug, type Reader } from './workspacePanelGit';

const api = (route: string, ...args: string[]) =>
  runGitHubCli(['api', '--hostname', 'github.com', route, ...args]);

function identity(source: string) {
  const slug = githubSlug(source) || githubSlug('https://github.com/' + source);
  if (!slug || slug.split('/')[1].length > 100 || slug.length > 140 || !/^[a-z0-9][a-z0-9-]*\/[\w.-]+$/i.test(slug))
    throw Error('Invalid GitHub repository');
  return slug;
}

async function account() {
  const user = JSON.parse(await api('user', '--jq', '{login,id,node_id}'));
  if (!/^[a-z0-9][\w-]*$/i.test(user.login) || !Number.isSafeInteger(user.id))
    throw Error('Invalid GitHub account');
  return { login: String(user.login), id: Number(user.id), nodeId: user.node_id };
}

export async function githubProjects(page: number) {
  if (!Number.isSafeInteger(page) || page < 1) throw Error('Invalid page');
  const [user, repos] = await Promise.all([
    account(),
    api('user/repos?sort=pushed&per_page=50&page=' + page, '--jq', '.[].full_name'),
  ]);
  return { login: user.login, repos: repos.trim().split(/\r?\n/).filter(Boolean) };
}

// Never let local checkout operations discover a parent if .git disappears.
const checkoutArgs = ['--git-dir=.git', '--work-tree=.'];
function gitAt(reader: Reader, directory: string, flags: string[] = checkoutArgs, expectedDirectory?: string) {
  return async (args: string[], allowedExitCodes: number[] = []) =>
    (await reader.run([...flags, ...args], { directory, allowedExitCodes, timeout: 120000, expectedDirectory })).stdout
      .toString('utf8')
      .trim();
}

// Never change global credentials or overwrite an existing checkout's helper.
const helper = 'credential.https://github.com.helper';
const cliHelper = '!gh auth git-credential';
async function configureNew(
  git: ReturnType<typeof gitAt>,
  user: Awaited<ReturnType<typeof account>> | undefined
) {
  // A previous attempt may already have configured this checkout.
  if (!(await git(['config', '--local', '--get-all', helper], [1]))) {
    await git(['config', '--local', '--add', helper, '']);
    await git(['config', '--local', '--add', helper, cliHelper]);
  }
  if (!user) return;
  for (const [key, value] of [
    ['user.name', user.login],
    ['user.email', user.id + '+' + user.login + '@users.noreply.github.com'],
  ]) {
    if (!(await git(['config', '--get', key], [1]))) await git(['config', '--local', key, value]);
  }
}

export async function cloneProject(
  base: string,
  source: string,
  load: (root: string) => Promise<Reader>
) {
  const slug = identity(source);
  if (!path.isAbsolute(base)) throw Error('No workspace root');
  const user = await account();
  const target = await proposeTaskPath(base, slug.split('/')[1], new Date(), 'repository');
  await mkdir(target);
  const reader = await load(target);
  const git = gitAt(reader, target);
  try {
    requireGitHubNetwork();
    await reader.cloneGithub(slug, async () => {
      // Keep a completed clone usable without seeding a stale author after an account switch.
      const current = await account().catch(() => undefined);
      await configureNew(git, current?.id === user.id ? current : undefined);
    });
  } catch (error) {
    // Only remove our own empty reservation. Never recursively delete a checkout.
    await rmdir(target).catch(() => {});
    throw error;
  }
  return target;
}

type Receipt = {
  directory: string;
  checkout?: string;
  initializedHere: boolean;
  accountId: number;
  slug: string;
  repoId: number;
};
type LinkOptions = {
  mode: 'create' | 'link' | 'retry' | 'discard' | 'local';
  storage: string;
  stillBound: () => boolean;
};

function receiptPath(storage: string, root: string) {
  const key = createHash('sha256').update(root).digest('hex');
  return path.join(storage, key + '.json');
}

async function directoryId(root: string) {
  const info = await stat(root, { bigint: true });
  return `${info.dev}:${info.ino}`;
}

async function readReceipt(storage: string, root: string) {
  const raw = await readFile(receiptPath(storage, root), 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!raw) return;
  const saved: Receipt = JSON.parse(raw);
  if (saved.directory !== await directoryId(root)) return;
  if (identity(saved.slug) !== saved.slug || !Number.isSafeInteger(saved.repoId) ||
      !Number.isSafeInteger(saved.accountId) || typeof saved.initializedHere !== 'boolean' ||
      (saved.checkout !== undefined && typeof saved.checkout !== 'string')) throw Error('Invalid link receipt');
  return saved;
}

export async function pendingProject(storage: string, root: string) {
  return (await readReceipt(storage, root))?.slug;
}

async function saveReceipt(file: string, value: Receipt) {
  const temp = file + '.' + randomUUID();
  try {
    await writeFile(temp, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
    await rename(temp, file);
  } finally {
    await unlink(temp).catch(() => {});
  }
}

const linking = new Set<string>();
export async function publishProject(root: string, slug: string, reader: Reader, options: LinkOptions) {
  if (linking.has(root)) throw Error('Link in progress');
  linking.add(root);
  try {
    if (options.mode === 'discard') {
      // Forget only the matching local recovery record, even when .git has changed.
      const saved = await readReceipt(options.storage, root);
      if (!saved || saved.slug !== slug || !options.stillBound()) throw Error('Workspace changed');
      await unlink(receiptPath(options.storage, root));
      return false;
    }
    return await linkProject(root, slug, reader, options);
  } finally {
    linking.delete(root);
  }
}

async function linkProject(root: string, slug: string, reader: Reader,
  { mode, storage, stillBound }: LinkOptions) {
  if (mode === 'local' ? slug !== '' : !['create', 'retry', 'link'].includes(mode) || identity(slug) !== slug)
    throw Error('Invalid repository name');
  const directory = await directoryId(root);
  const git = gitAt(reader, root, checkoutArgs, directory);
  async function check(linkedUrl?: string) {
    if (!stillBound() || await directoryId(root) !== directory) throw Error('Workspace changed');
    const marker = await lstat(path.join(root, '.git'), { bigint: true }).catch((e) => {
      if (e.code !== 'ENOENT') throw e;
    });
    if (!marker) return undefined;
    if (!marker.isDirectory() || path.relative(root, await reader.root()))
      throw Error('Repository already linked or unsupported');
    if (linkedUrl ? await git(['config', '--local', '--get', 'remote.origin.url']) !== linkedUrl
      : await git(['remote']))
      throw Error('Repository already linked or unsupported');
    return `${marker.dev}:${marker.ino}`;
  }
  async function initialize() {
    await reader.run(['init', '--initial-branch=main', '.'], {
      directory: root, expectedDirectory: directory, stillBound, timeout: 120000,
    });
    const created = await check();
    if (!created) throw Error('Git initialization failed');
    return created;
  }
  let checkout = await check();
  const saved = await readReceipt(storage, root);
  if (mode === 'retry' ? !saved || saved.slug !== slug || saved.checkout !== checkout : !!saved)
    throw Error('Repository changed');
  if (mode === 'local') {
    if (checkout || await check()) throw Error('Repository changed');
    await initialize();
    return true;
  }
  const user = await account();
  if ((mode !== 'link' && slug.split('/')[0] !== user.login) ||
      (saved && user.id !== saved.accountId)) throw Error('GitHub account changed');

  const file = receiptPath(storage, root);
  if (mode === 'create') await mkdir(storage, { recursive: true });
  if (checkout !== await check()) throw Error('Workspace changed');
  const fields = ['--jq', '{id,full_name,private}'];
  const result = JSON.parse(mode === 'create'
    ? await api('graphql', ...createPrivateRepoFields(user.nodeId, slug.split('/')[1]))
    : await api('repos/' + slug, ...fields));
  if ((mode === 'create' && result.ownerId !== user.id) || result.full_name !== slug || !Number.isSafeInteger(result.id) ||
      (mode !== 'link' && result.private !== true) || (saved && result.id !== saved.repoId))
    throw Error('Repository changed');

  // Only an explicit create may POST. Persist the verified ID before touching local Git.
  const receipt = saved ?? { directory, checkout, initializedHere: !checkout,
    slug, repoId: result.id, accountId: user.id };
  if (mode === 'create') await saveReceipt(file, receipt);
  const current = await account();
  if (current.id !== user.id || current.login !== user.login) throw Error('GitHub account changed');
  if (checkout !== await check()) throw Error('Workspace changed');
  if (!checkout) {
    checkout = await initialize();
    if (mode !== 'link') await saveReceipt(file, { ...receipt, checkout });
  }
  const url = 'https://github.com/' + slug + '.git';
  if (receipt.initializedHere) {
    await configureNew(git, user);
  } else {
    const config = await reader.run([...checkoutArgs, 'config', '--get-urlmatch', 'credential.helper', url],
      { directory: root, allowedExitCodes: [1] });
    if (config.exitCode === 1) await git(['config', '--local', '--add', helper, cliHelper]);
  }
  if (checkout !== await check()) throw Error('Workspace changed');
  await git(['remote', 'add', 'origin', url]);
  if (checkout !== await check(url)) throw Error('Workspace changed');
  if (mode !== 'link') await unlink(file).catch(() => {});
  return true;
}
