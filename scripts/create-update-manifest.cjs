const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function createManifest(version, inputs) {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error('Use a semantic product version');
  const artifacts = inputs.map(({ platform, arch, file }) => {
    if (!['win32', 'darwin'].includes(platform) || !['x64', 'arm64'].includes(arch)) throw new Error('Unsupported platform/architecture');
    const name = path.basename(file);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/.test(name) || !name.endsWith(platform === 'win32' ? '.exe' : '.zip')) throw new Error('Use an Inno EXE or signed Mac app ZIP');
    return { platform, arch, name, size: fs.statSync(file).size, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') };
  });
  if (new Set(artifacts.map(a => `${a.platform}/${a.arch}`)).size !== artifacts.length) throw new Error('Duplicate update target');
  if (!artifacts.length || artifacts.some(a => !a.size)) throw new Error('Empty update artifacts');
  return { schemaVersion: 1, version, artifacts };
}
// Release staging uses the desktop version and both build receipts, never a renamed DMG.
function prepareRelease(directory, version = require('../ui/desktop/package.json').version) {
  const read = name => JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'));
  const windows = read('build-receipt.json');
  const mac = read('artifacts.json');
  if (windows.version !== version || mac.version !== version || windows.installer !== 'inno' || mac.arch !== 'arm64')
    throw new Error('Build version or platform mismatch');
  const zip = mac.artifacts.find(a => a.file === 'CodeBuddy.zip');
  const targets = [
    { platform: 'win32', arch: 'x64', file: path.join(directory, 'CodeBuddy-' + version + '-windows-x64.exe'), bytes: windows.installerBytes, sha256: windows.installerSha256 },
    { platform: 'darwin', arch: 'arm64', file: path.join(directory, 'CodeBuddy-' + version + '-macos-arm64.zip'), bytes: zip?.bytes, sha256: zip?.sha256 },
  ];
  const manifest = createManifest(version, targets);
  for (const [index, artifact] of manifest.artifacts.entries()) {
    if (targets[index].bytes !== artifact.size || targets[index].sha256 !== artifact.sha256)
      throw new Error('File does not match build receipt: ' + artifact.name);
  }
  if (mac.signing !== 'developer-id' || !mac.notarized)
    console.warn('Internal validation only: Mac signing and notarization not confirmed. Do not publish.');
  fs.writeFileSync(path.join(directory, 'codebuddy-update.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  return manifest;
}
if (require.main === module && process.argv[2] === '--release-dir') {
  prepareRelease(path.resolve(process.argv[3]));
} else if (require.main === module) {
  const [version, output, ...files] = process.argv.slice(2);
  if (!version || !output || !files.length) throw new Error('Usage: node scripts/create-update-manifest.cjs VERSION OUTPUT win32:x64:FILE darwin:arm64:FILE');
  const inputs = files.map(value => {
    const match = /^(win32|darwin):(x64|arm64):(.+)$/.exec(value);
    if (!match) throw new Error('Invalid artifact argument');
    return { platform: match[1], arch: match[2], file: match[3] };
  });
  fs.writeFileSync(output, JSON.stringify(createManifest(version, inputs), null, 2) + '\n', { flag: 'wx' });
}
module.exports = { createManifest, prepareRelease };
