'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { applicationNode } = require('../application-node.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'codebuddy-app-node-'));
  t.after(() => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith('codebuddy-app-node-'));
    fs.rmSync(root, { recursive: true, force: true });
  });
  return root;
}

test('application runtime preserves bytes, reuses the cache and rejects a corrupted cached image', {
  skip: process.platform !== 'win32',
}, t => {
  const root = fixture(t), source = path.join(root, 'node.exe');
  fs.writeFileSync(source, 'fixture node bytes');
  const file = applicationNode(source, path.join(root, 'cache'));
  assert.equal(fs.readFileSync(file, 'utf8'), 'fixture node bytes');
  assert.equal(applicationNode(source, path.join(root, 'cache')), file);
  fs.writeFileSync(file, 'corrupted');
  assert.throws(() => applicationNode(source, path.join(root, 'cache')), /integrity check failed/);
  fs.writeFileSync(source, 'new runtime version');
  assert.notEqual(applicationNode(source, path.join(root, 'cache')), file);
});

test('project node cleanup leaves the application host responsive with the same Node version', {
  skip: process.platform !== 'win32', timeout: 30000,
}, async t => {
  const program = `process.on('message', value => process.send({ value, version: process.version })); process.send({ ready: true });`;
  const children = [];
  t.after(async () => {
    await Promise.all(children.map(async child => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const closed = once(child, 'close'); child.kill(); await closed;
    }));
  });
  const root = fixture(t);
  const executable = applicationNode(process.execPath, path.join(root, 'cache'));
  for (const binary of [executable, process.execPath]) {
    const child = spawn(binary, ['-e', program], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
    children.push(child);
    assert.equal((await once(child, 'message'))[0].ready, true);
  }
  const [host, project] = children;
  const projectClosed = once(project, 'close');
  // Restrict the name-based cleanup to our two PIDs: never touch user Node jobs.
  const cleanup = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `Get-Process -Name node | Where-Object { $_.Id -in @(${host.pid},${project.pid}) } | Stop-Process -Force -ErrorAction Stop`],
  { windowsHide: true, encoding: 'utf8', timeout: 10000 });
  assert.equal(cleanup.status, 0, cleanup.stderr);
  await projectClosed;
  assert.equal(host.exitCode, null);
  const response = once(host, 'message'); host.send('still-running');
  assert.deepEqual((await response)[0], { value: 'still-running', version: process.version });
});
