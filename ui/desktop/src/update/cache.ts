import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { compareVersions, validateStrict } from 'compare-versions';
import { verifyUpdateFile, type UpdateCandidate } from './githubRelease';
import type { UpdateChannel } from './types';

const record = z.object({
  schemaVersion: z.literal(1), channel: z.enum(['stable', 'preview']),
  status: z.enum(['downloading', 'ready']).default('ready'),
  candidate: z.object({
    version: z.string().refine(validateStrict), tag: z.string(), notes: z.string(),
    releaseId: z.number().int().positive(), assetId: z.number().int().positive(), login: z.string().optional(),
    artifact: z.object({
      platform: z.enum(['win32', 'darwin']), arch: z.enum(['x64', 'arm64']),
      name: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/),
      size: z.number().int().positive().max(4 * 1024 ** 3), sha256: z.string().regex(/^[a-f0-9]{64}$/),
    }),
  }),
});

export async function saveDownload(directory: string, channel: UpdateChannel, candidate: UpdateCandidate, status: 'downloading' | 'ready' = 'ready') {
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, 'download.json');
  await writeFile(`${file}.tmp`, JSON.stringify(record.parse({ schemaVersion: 1, channel, candidate, status })), { mode: 0o600 });
  await rename(`${file}.tmp`, file);
}

export async function restoreDownload(directory: string, version: string, channel: UpdateChannel, platform: string, arch: string) {
  let text: string;
  try { text = await readFile(path.join(directory, 'download.json'), 'utf8'); }
  catch (error) { if ((error as { code?: string }).code === 'ENOENT') return; throw error; }
  const saved = record.parse(JSON.parse(text));
  const candidate = saved.candidate;
  if (saved.channel !== channel || candidate.artifact.platform !== platform || candidate.artifact.arch !== arch || compareVersions(candidate.version, version) <= 0) return;
  const file = path.join(directory, candidate.artifact.name);
  try { await verifyUpdateFile(file, candidate.artifact); }
  catch (error) { if (saved.status === 'downloading') return { candidate, file: undefined }; throw error; }
  return { candidate, file };
}
