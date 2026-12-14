import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire, registerHooks } from 'node:module';
import { shellDescriptionPatches } from '../harness/sdk-budget/shell-description-patch.mjs';

const require = createRequire(new URL('../harness/package.json', import.meta.url));
test('Windows description bootstrap does not require a Bash package in the distribution', { skip: process.platform !== 'win32' }, t => {
  const root = mkdtempSync(path.join(tmpdir(), 'cb-shell-distribution-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, 'sdk-budget'));
  for (const file of ['shell-description-contract.mjs', 'job-process-receipt.mjs', 'sdk-budget/shell-description-patch.mjs']) {
    copyFileSync(new URL('../harness/' + file, import.meta.url), path.join(root, file));
  }
  const result = spawnSync(process.execPath, [path.join(root, 'shell-description-contract.mjs')], {
    encoding: 'utf8', timeout: 10000, windowsHide: true,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
});
for (const patch of shellDescriptionPatches) {
  test(`${patch.name}: missing UI label preserves native command and permission validation`, async () => {
    const filename = require.resolve(patch.name);
    const source = readFileSync(filename, 'utf8');
    assert.throws(() => patch.transform(source + '\n'), /pinned/);
    const { pathToFileURL } = await import('node:url');
    const url = pathToFileURL(filename).href;
    const hook = registerHooks({ load(target, context, next) {
      const result = next(target, context);
      return target === url ? { ...result, source: patch.transform(source) } : result;
    } });
    let plugin;
    try { plugin = await import(url); } finally { hook.deregister(); }
    let tool, calls = [];
    const ctx = {
      shell: { resolve: spec => ({ ...spec, workdir: spec.workdir ?? process.cwd() }),
        execute: async spec => { calls.push(spec); throw new Error('executor reached'); } },
      shellEnv: { collect: () => ({}) },
      systemPrompt: { section() {}, getSectionOrder() { return 0; } },
      tools: { register(value) { tool = value; } },
    };
    plugin.apply(ctx, { enableRunInBackground: false });
    if (patch.name.endsWith('-pwsh')) {
      assert.match(tool.description, /native nonzero exit stops later statements/);
      assert.match(tool.description, /read the existing log in a separate call/);
    } else assert.doesNotMatch(tool.description, /PSNativeCommandUseErrorActionPreference/);
    assert.ok(!tool.parameters.required.includes('description'));
    assert.ok(tool.parameters.required.includes('command'));
    const exec = { signal: new AbortController().signal };
    await assert.rejects(tool.execute({ command: 'echo fixture' }, exec), /executor reached/);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].command, 'echo fixture');
    for (const args of [{}, { command: '' }, { command: 'echo fixture', description: null },
      { command: 'echo fixture', description: '' },
      { command: 'echo fixture', sandbox_permissions: 'danger-full-access' }]) {
      await assert.rejects(tool.execute(args, exec));
    }
    assert.equal(calls.length, 1, 'invalid commands and escalation never reach executor');
  });
}
