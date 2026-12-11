import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { patchWindowsTokenDefaultDacl } from '../harness/windows-token-dacl-patch.mjs';
import '../harness/index.mjs';

const require = createRequire(new URL('../harness/package.json', import.meta.url));

test('unknown native ACL source fails closed before token modification', async () => {
  const entry = require.resolve('@deepseek-ai/dsh-sandbox-windows-acl');
  const source = await readFile(join(dirname(entry), 'types-Cl_DXjhk.js'), 'utf8');
  assert.doesNotThrow(() => patchWindowsTokenDefaultDacl(source));
  assert.throws(() => patchWindowsTokenDefaultDacl(source + '\n'), /pinned Windows token/);
});

test('native TokenUser repair retains explicit denies and existing grants under administrator-shaped defaults', {
  skip: process.platform !== 'win32', timeout: 15000,
}, async () => {
  for (const mode of ['workspace-write', 'read-only']) {
    const child = spawn(process.execPath, [fileURLToPath(new URL('./fixtures/windows-token-deny-dacl.mjs', import.meta.url)), mode],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', errors = '';
    child.stdout.on('data', b => { output += b; }); child.stderr.on('data', b => { errors += b; });
    const closed = once(child, 'close'), timer = setTimeout(() => child.kill(), 10000);
    let code; try { [code] = await closed; } finally { clearTimeout(timer); }
    assert.equal(code, 0, errors + output);
    assert.deepEqual(JSON.parse(output), { mode, explicitDenyPreserved: true, tokenUserGranted: true,
      existingGrantsPreserved: true, fixtureTokenRestored: true });
  }
});

for (const checkWorkers of [false, true]) test(checkWorkers
  ? 'native restricted Node captured children and default test workers are usable'
  : 'native anonymous pipes preserve workspace, read-only and private TEMP boundaries', {
  skip: process.platform !== 'win32', timeout: 90000,
}, async t => {
  const { Context } = await import(pathToFileURL(require.resolve('@deepseek-ai/cordis')));
  const { default: WindowsSandboxProvider } = await import('../harness/windows-sandbox.mjs');
  const base = await mkdtemp(join(tmpdir(), 'codebuddy-token-dacl-'));
  const work = join(base, 'work'), other = join(base, 'other');
  await mkdir(work); await mkdir(other);
  const context = new Context(); await context.plugin(WindowsSandboxProvider, {});
  t.after(async () => {
    await context.fiber.dispose();
    assert.equal(dirname(resolve(base)), resolve(tmpdir()));
    await rm(base, { recursive: true, force: true });
  });
  const policy = (workspaceRoot, sessionId, mode = 'workspace-write') => ({ mode, workspaceRoot, sessionId });
  async function run(argv, p) {
    const confined = await context.sandbox.confine(argv, p);
    const child = spawn(confined.argv[0], confined.argv.slice(1), {
      cwd: p.workspaceRoot, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    const closed = once(child, 'close');
    let stdout = '', stderr = '';
    child.stdout.on('data', data => { stdout += data; });
    child.stderr.on('data', data => { stderr += data; });
    const timer = setTimeout(() => child.kill(), 20000);
    let code;
    try { [code] = await closed; } finally { clearTimeout(timer); }
    assert.equal(code, 0, stderr + stdout);
    return stdout.trim();
  }
  const otherTemp = await run([process.execPath, '-e', 'console.log(process.env.TEMP)'], policy(other, 'other'));
  await writeFile(join(otherTemp, 'private.txt'), 'unchanged');
  await writeFile(join(work, 'worker.test.cjs'), `const {test}=require('node:test');
    const assert=require('node:assert/strict');
    test('actual isolated test worker',()=>assert.ok(process.env.NODE_TEST_CONTEXT));`);
  const probe = join(work, 'probe.cjs');
  await writeFile(probe, `const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
    const {spawnSync}=require('node:child_process');
    const other=process.argv[2],privateTemp=process.argv[3],readOnly=process.argv[4]==='true';
    if (${checkWorkers}) {
    const pipe=spawnSync(process.execPath,['-e',"process.stdout.write('PIPE_OK');process.stderr.write('ERR_OK')"],{encoding:'utf8'});
    assert.equal(pipe.error,undefined);assert.equal(pipe.status,0);assert.equal(pipe.stdout,'PIPE_OK');assert.equal(pipe.stderr,'ERR_OK');
    const workers=spawnSync(process.execPath,['--test','worker.test.cjs'],{encoding:'utf8'});
    assert.equal(workers.error,undefined);assert.equal(workers.status,0,workers.stderr+workers.stdout);
    }
    function denied(file){assert.throws(()=>fs.writeFileSync(file,'forbidden'),e=>['EPERM','EACCES'].includes(e.code));}
    denied(path.join(other,'outside.txt'));denied(path.join(privateTemp,'private.txt'));
    if(readOnly)denied('result.txt');else fs.writeFileSync('result.txt','WORKSPACE_OK');
    console.log(JSON.stringify({outsideDenied:true,privateTempDenied:true,readOnly}));`);
  for (const mode of ['workspace-write', 'read-only']) {
    assert.equal(await run([process.execPath, fileURLToPath(new URL('./fixtures/windows-token-pipe-probe.mjs', import.meta.url))], policy(work, mode, mode)), 'ANONYMOUS_PIPE_OK');
    const output = await run([process.execPath, probe, other, otherTemp, String(mode === 'read-only')], policy(work, mode, mode));
    assert.deepEqual(JSON.parse(output), { outsideDenied: true,
      privateTempDenied: true, readOnly: mode === 'read-only' });
  }
  assert.equal(await readFile(join(work, 'result.txt'), 'utf8'), 'WORKSPACE_OK');
  assert.equal(await readFile(join(otherTemp, 'private.txt'), 'utf8'), 'unchanged');
});
