const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createManifest } = require('./create-update-manifest.cjs');

test('release manifest binds each platform to actual package bytes and rejects ambiguous targets', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'codebuddy-update-manifest-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bytes = Buffer.from('isolated package fixture');
  const file = path.join(root, 'CodeBuddy-1.43.10.exe');
  fs.writeFileSync(file, bytes);
  const input = { platform: 'win32', arch: 'x64', file };
  const result = createManifest('1.43.10', [input]);
  assert.deepEqual(result, { schemaVersion: 1, version: '1.43.10', artifacts: [{ platform: 'win32', arch: 'x64', name: path.basename(file), size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }] });
  assert.throws(() => createManifest('1.43.10', [input, input]), /Duplicate/);
  assert.throws(() => createManifest('1.43.10', [{ ...input, platform: 'darwin' }]), /ZIP/);
  assert.throws(() => createManifest('garbage', [input]), /version/);
  fs.writeFileSync(file, '');
  assert.throws(() => createManifest('1.43.10', [input]), /Empty/);
});

test('release staging rejects stale versions and modified binaries before writing a dual-platform manifest', t => {
  const { prepareRelease } = require('./create-update-manifest.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codebuddy-release-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, data) => fs.writeFileSync(path.join(dir, name), data);
  const digest = data => createHash('sha256').update(data).digest('hex');
  const version = '1.43.25';
  write('build-receipt.json', JSON.stringify({version, installer:'inno', installerBytes:3, installerSha256:digest('exe')}));
  write('artifacts.json', JSON.stringify({version, arch:'arm64', artifacts:[{file:'CodeBuddy.zip', bytes:3, sha256:digest('zip')}]}));
  write('CodeBuddy-1.43.25-windows-x64.exe', 'exe');
  write('CodeBuddy-1.43.25-macos-arm64.zip', 'bad');
  assert.throws(() => prepareRelease(dir, '1.43.26'), /mismatch/);
  assert.throws(() => prepareRelease(dir, version), /receipt/);
  assert.equal(fs.existsSync(path.join(dir,'codebuddy-update.json')), false);
  write('CodeBuddy-1.43.25-macos-arm64.zip', 'zip');
  assert.equal(prepareRelease(dir, version).artifacts.length, 2);
  assert.throws(() => prepareRelease(dir, version), /EEXIST/);
});
