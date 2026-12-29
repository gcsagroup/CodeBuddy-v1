const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { powerShellRuntime } = require('../powershell-runtime.cjs');

test('pinned PowerShell refuses missing, changed and mismatched payloads instead of selecting a host executable', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codebuddy-pwsh-artifact-'));
  const payload = path.join(root, 'assets/powershell');
  try {
    await fs.mkdir(path.dirname(payload), { recursive: true });
    const bytes = Buffer.from('artifact identity fixture');
    const expected = { schemaVersion: 1, platform: 'win32', arch: 'x64', version: '7.6.10',
      files: [{ path: 'pwsh.exe', sha256: createHash('sha256').update(bytes).digest('hex') }] };
    await fs.writeFile(path.join(root, 'assets/powershell-runtime.json'), JSON.stringify(expected));
    assert.throws(() => powerShellRuntime(root, 'win32', 'x64'), /not ready/);
    assert.equal(powerShellRuntime(root, 'win32', 'x64', true), undefined);
    await fs.mkdir(payload);
    assert.throws(() => powerShellRuntime(root, 'win32', 'x64', true), /not ready/);
    await fs.writeFile(path.join(payload, '.codebuddy-runtime.json'), JSON.stringify(expected));
    await fs.writeFile(path.join(payload, 'pwsh.exe'), bytes);
    assert.equal(powerShellRuntime(root, 'win32', 'x64'), path.join(await fs.realpath(payload), 'pwsh.exe'));
    await fs.writeFile(path.join(payload, 'pwsh.exe'), 'changed');
    assert.throws(() => powerShellRuntime(root, 'win32', 'x64'), /hash mismatch/);
    assert.throws(() => powerShellRuntime(root, 'win32', 'x64', true), /hash mismatch/);
    await fs.writeFile(path.join(payload, '.codebuddy-runtime.json'), JSON.stringify({ ...expected, version: '7.7.0' }));
    assert.throws(() => powerShellRuntime(root, 'win32', 'x64'), /provenance mismatch/);
    assert.throws(() => powerShellRuntime(root, 'win32', 'arm64'), /target mismatch/);
    assert.equal(powerShellRuntime(root, 'darwin', 'arm64'), undefined);
  } finally {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    await fs.rm(root, { recursive: true, force: true });
  }
});
