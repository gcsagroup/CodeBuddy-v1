import { open } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { DiscoveredRuleFile } from '../types/ruleImport';

const limit = 256 * 1024;

// Read only known user-level instruction files, never walk projects or the disk.
export async function discoverRuleFiles(
  home = homedir(),
  env = process.env
): Promise<DiscoveredRuleFile[]> {
  const items: DiscoveredRuleFile[] = [];
  const seen = new Set<string>();
  for (const [source, roots, names] of [
    ['Codex', [env.CODEX_HOME, path.join(home, '.codex')], ['AGENTS.override.md', 'AGENTS.md']],
    ['Claude', [env.CLAUDE_CONFIG_DIR, path.join(home, '.claude')], ['CLAUDE.md']],
  ] as const) {
    for (const root of roots) {
      if (!root || !path.isAbsolute(root)) continue;
      const key =
        process.platform === 'win32' ? path.resolve(root).toLowerCase() : path.resolve(root);
      if (seen.has(key)) continue;
      seen.add(key);
      for (const name of names) {
        const file = path.join(root, name);
        let handle;
        try {
          handle = await open(file, 'r');
          const stat = await handle.stat();
          if (!stat.isFile()) throw Error('Not a regular file');
          if (stat.size > limit) {
            items.push({ source, path: file, text: '', error: 'too-large' });
            break;
          }
          const bytes = Buffer.alloc(limit + 1);
          let size = 0;
          while (size < bytes.length) {
            const result = await handle.read(bytes, size, bytes.length - size, null);
            if (!result.bytesRead) break;
            size += result.bytesRead;
          }
          if (size > limit) {
            items.push({ source, path: file, text: '', error: 'too-large' });
            break;
          }
          let text: string;
          try {
            text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size));
            if (text.includes('\0')) throw Error('Binary file');
          } catch {
            items.push({ source, path: file, text: '', error: 'invalid-text' });
            break;
          }
          if (!text.trim()) continue;
          items.push({ source, path: file, text });
        } catch (error) {
          if (['ENOENT', 'ENOTDIR'].includes((error as { code?: string }).code ?? '')) continue;
          items.push({ source, path: file, text: '', error: 'unreadable' });
        } finally {
          await handle?.close();
        }
        break;
      }
    }
  }
  return items;
}
