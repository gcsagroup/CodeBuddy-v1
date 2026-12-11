import { afterEach, expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { discoverRuleFiles } from './discoverRuleFiles';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
async function fixture() {
  const home = await mkdtemp(path.join(tmpdir(), 'cb-rule-discovery-'));
  roots.push(home);
  await mkdir(path.join(home, '.codex'));
  await mkdir(path.join(home, '.claude'));
  return home;
}
it('finds real global files, prefers Codex override and never changes sources or scans projects', async () => {
  const home = await fixture();
  await writeFile(path.join(home, '.codex', 'AGENTS.md'), 'base');
  await writeFile(path.join(home, '.codex', 'AGENTS.override.md'), '\uFEFFoverride');
  await writeFile(path.join(home, '.claude', 'CLAUDE.md'), '中文规则');
  await writeFile(path.join(home, 'AGENTS.md'), 'project only');
  const result = await discoverRuleFiles(home, {});
  expect(result.map((file) => file.text)).toEqual(['override', '中文规则']);
  expect(await readFile(path.join(home, '.codex', 'AGENTS.md'), 'utf8')).toBe('base');
});
it('respects custom directories, deduplicates default roots and falls back after empty override', async () => {
  const home = await fixture();
  await writeFile(path.join(home, '.codex', 'AGENTS.override.md'), '  ');
  await writeFile(path.join(home, '.codex', 'AGENTS.md'), 'base');
  const custom = path.join(home, 'custom');
  await mkdir(custom);
  await writeFile(path.join(custom, 'CLAUDE.md'), 'custom');
  const result = await discoverRuleFiles(home, {
    CODEX_HOME: path.join(home, '.codex'),
    CLAUDE_CONFIG_DIR: custom,
  });
  expect(result.map((file) => file.text)).toEqual(['base', 'custom']);
});
it('reports oversized or invalid files without silently importing the overridden base', async () => {
  const home = await fixture();
  await writeFile(path.join(home, '.codex', 'AGENTS.override.md'), 'x'.repeat(256 * 1024 + 1));
  await writeFile(path.join(home, '.codex', 'AGENTS.md'), 'base');
  await writeFile(path.join(home, '.claude', 'CLAUDE.md'), Buffer.from([255, 0, 254]));
  expect((await discoverRuleFiles(home, {})).map((file) => file.error)).toEqual([
    'too-large',
    'invalid-text',
  ]);
});
it('returns an empty discovery without failing when apps are not installed', async () => {
  expect(await discoverRuleFiles(await fixture(), {})).toEqual([]);
});
