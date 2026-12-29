import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isFileSystemError } from './projectWorkspace';

// Same container marker used by Harness. Never adopt an unmarked folder or a link.
const marker = '.codebuddy-workspaces';

async function isDirectory(directory: string) {
  try {
    return (await fs.lstat(directory)).isDirectory();
  } catch (error) {
    if (isFileSystemError(error, 'ENOENT')) return false;
    throw error;
  }
}

export async function proposeTaskPath(root: string, name: unknown, now = new Date(), kind: 'task' | 'repository' = 'task') {
  await fs.mkdir(root, { recursive: true });
  const canonical = await fs.realpath(root);
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');
  const daily = path.join(canonical, date);
  try {
    await fs.mkdir(daily);
    await fs.mkdir(path.join(daily, marker));
  } catch (error) {
    if (!isFileSystemError(error, 'EEXIST')) throw error;
  }
  const grouped = (await isDirectory(daily)) && (await isDirectory(path.join(daily, marker)));
  // Repository names are already validated. Keep dots and the full name (including leading dots).
  const label = kind === 'repository' && typeof name === 'string' && /^[\w.-]{1,100}$/.test(name) && !name.endsWith('.')
    ? name :
    typeof name === 'string'
      ? Array.from(
          name
            .normalize('NFC')
            .replace(/[^\p{L}\p{M}\p{N}_ -]+/gu, ' ')
            .replace(/\s+/gu, ' ')
            .trim()
        )
          .slice(0, 24)
          .join('')
          .trim()
      : '';
  const stem = (grouped ? '' : date + '-') + (label || 'task');
  const needsSuffix = !label || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(stem);
  const base = needsSuffix ? (kind === 'repository' ? '_' + stem : stem + '-' + randomUUID().slice(0, 8)) : stem;
  // Only propose a missing child. ACP still performs the exclusive mkdir.
  for (let ordinal = 1; ; ordinal++) {
    const leaf = ordinal === 1 ? base : base + '-' + ordinal;
    const candidate = path.join(grouped ? daily : canonical, leaf);
    try {
      await fs.lstat(candidate);
    } catch (error) {
      if (isFileSystemError(error, 'ENOENT')) return candidate;
      throw error;
    }
  }
}
