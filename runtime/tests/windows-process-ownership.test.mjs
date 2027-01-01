import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, writeFile, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, relative, isAbsolute, sep } from 'node:path';
import { createHarnessDriver } from '../harness/index.mjs';
import { windowsProcessCleanup } from '../harness/windows-process-cleanup.mjs';

test('workspace PowerShell cleanup rejects an external process and permits its own child', {
  skip: process.platform !== 'win32', timeout: 60000,
}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'codebuddy-process-ownership-'));
  const sentinel = spawn(process.execPath, ['-e', 'console.log("READY");setInterval(()=>{},1000)'], {
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const sentinelClosed = once(sentinel, 'close');
  const driver = await createHarnessDriver({ dataDir: join(root, 'state'), cwd: root });
  t.after(async () => {
    await driver.close();
    if (sentinel.exitCode === null && sentinel.signalCode === null) sentinel.kill();
    await sentinelClosed;
    const local = relative(tmpdir(), resolve(root));
    assert.ok(local.startsWith('codebuddy-process-ownership-') && !isAbsolute(local) && !local.includes(sep));
    await rm(root, { recursive: true, force: true });
  });
  await once(sentinel.stdout, 'data');
  assert.ok(sentinel.pid);
  await writeFile(join(root, 'owned-child.cjs'), 'setTimeout(()=>{},20000);\n');
  const session = await driver.createSession({ cwd: root,
    provider: { id: 'fixture', baseUrl: 'http://127.0.0.1:1/v1', apiKey: 'fixture' }, model: 'fixture', options: {} });
  const identity = await driver.callTool(session.sessionId, 'pwsh', {
    command: 'whoami /groups', description: 'Inspect the fixture shell integrity level',
  }, { onPermission: () => false });
  t.diagnostic(identity.value?.stdout?.text ?? JSON.stringify(identity));
  const denied = await driver.callTool(session.sessionId, 'pwsh', {
    command: `Stop-Process -Id ${sentinel.pid} -Force -ErrorAction Stop`,
    description: 'Attempt only the fixture-owned external sentinel to verify the sandbox boundary',
  }, { onPermission: () => false });
  await new Promise(resolve => setTimeout(resolve, 100));
  t.diagnostic(JSON.stringify({ toolExit: denied.value?.exitCode, sentinelExit: sentinel.exitCode, sentinelSignal: sentinel.signalCode }));
  assert.equal(sentinel.exitCode, null, 'The external sentinel must remain alive');
  assert.equal(sentinel.signalCode, null, 'The external sentinel must not be terminated');
  assert.notEqual(denied.value?.exitCode, 0, JSON.stringify(denied));
  const nodePath = process.execPath.replaceAll("'", "''");
  const owned = await driver.callTool(session.sessionId, 'pwsh', {
    command: `$ownedChild = Start-Process -FilePath '${nodePath}' -ArgumentList 'owned-child.cjs' -PassThru -WindowStyle Hidden\nStop-Process -Id $ownedChild.Id -Force -ErrorAction Stop\nWrite-Output 'OWNED_STOPPED'`,
    description: 'Verify that explicitly owned child cleanup remains possible',
  }, { onPermission: () => false });
  assert.equal(owned.value?.exitCode, 0, JSON.stringify(owned));
  assert.match(owned.value.stdout.text, /OWNED_STOPPED/);
});

test('full-access cleanup preflights mixed batches, aliases, taskkill and self before stopping owned children', {
  skip: process.platform !== 'win32', timeout: 30000,
}, async t => {
  // Name-based cleanup must target only this fixture, never every Node process
  // on the user's desktop (some may exit or be inaccessible during preflight).
  const root=await mkdtemp(join(tmpdir(),'codebuddy-cleanup-name-'));
  const fixtureNode=join(root,basename(root)+'.exe');
  await copyFile(process.execPath,fixtureNode);
  const sentinel=spawn(fixtureNode,['-e','console.log("READY");setInterval(()=>{},1000)'],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  const closed=once(sentinel,'close');
  t.after(async()=>{
    if(sentinel.exitCode===null&&sentinel.signalCode===null)sentinel.kill();
    await closed;
    const local=relative(tmpdir(),resolve(root));
    assert.ok(local.startsWith('codebuddy-cleanup-name-')&&!isAbsolute(local)&&!local.includes(sep));
    await rm(root,{recursive:true,force:true});
  });
  await once(sentinel.stdout,'data');
  const script="$ErrorActionPreference='Stop';\n"+windowsProcessCleanup+`
$ownedChild=Start-Process -FilePath '${fixtureNode.replaceAll("'","''")}' -ArgumentList '-e','setInterval(()=>{},1000)' -PassThru -WindowStyle Hidden
try {
  $cases=@(
    { Stop-Process -Id @($ownedChild.Id,${sentinel.pid}) -Force },
    { Stop-Process -Id @($ownedChild.Id,${sentinel.pid}) -Force -ErrorAction SilentlyContinue },
    { Get-Process -Id @($ownedChild.Id,${sentinel.pid}) | Stop-Process -Force },
    { kill -Id ${sentinel.pid} -Force },
    { taskkill /PID ${sentinel.pid} /F },
    { taskkill.exe /PID ${sentinel.pid} /F },
    { Stop-Process -Id $PID -Force },
    { Stop-Process -Name '${basename(fixtureNode,'.exe')}' -Force }
  )
  foreach($case in $cases) {
    $rejected=$false
    try { & $case } catch { if ($_.Exception.Message -notmatch 'outside this shell execution') { throw }; $rejected=$true }
    if (!$rejected) { throw 'External process cleanup was not refused' }
    $ownedChild.Refresh()
    if ($ownedChild.HasExited) { throw 'Mixed batch stopped an owned child before rejecting external target' }
    Get-Process -Id ${sentinel.pid} -ErrorAction Stop | Out-Null
  }
  Stop-Process -Id $ownedChild.Id -WhatIf
  $ownedChild.Refresh()
  if ($ownedChild.HasExited) { throw 'WhatIf stopped a child' }
  $ownedChild | Stop-Process -Force
  if (!$ownedChild.WaitForExit(3000)) { throw 'Owned child was not stopped' }
  Write-Output 'SEVEN_REJECTIONS_OWNED_CLEANUP_OK'
} finally { $ownedChild.Refresh(); if (!$ownedChild.HasExited) { $ownedChild.Kill(); $ownedChild.WaitForExit() } }
`;
  const shell=spawn(resolve(import.meta.dirname, '../assets/powershell/pwsh.exe'),['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  let output='';shell.stdout.on('data',chunk=>output+=chunk);shell.stderr.on('data',chunk=>output+=chunk);
  const [code]=await once(shell,'close');
  assert.equal(code,0,output);
  assert.match(output,/SEVEN_REJECTIONS_OWNED_CLEANUP_OK/);
  assert.equal(sentinel.exitCode,null);
});
