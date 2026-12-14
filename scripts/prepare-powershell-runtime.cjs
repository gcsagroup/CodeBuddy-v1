const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { validatePowerShellPayload } = require('../runtime/powershell-runtime.cjs');

async function preparePowerShell(repo = path.resolve(__dirname, '..'), archiveFile) {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('This payload is for Windows x64');
  const expected = JSON.parse(await fs.readFile(path.join(repo, 'runtime/assets/powershell-runtime.json'), 'utf8'));
  const official = `https://github.com/PowerShell/PowerShell/releases/download/v${expected.version}/PowerShell-${expected.version}-win-x64.zip`;
  if (expected.url !== official || !/^7\.6\.\d+$/.test(expected.version)) throw Error('Review the pinned LTS PowerShell source');
  const destination = path.join(repo, 'runtime/assets/powershell');
  if (await fs.lstat(destination).catch(error => { if (error.code !== 'ENOENT') throw error; })) {
    validatePowerShellPayload(destination, expected);
    return { destination, version: expected.version, reused: true };
  }
  const response = archiveFile ? null : await fetch(official);
  if (response && !response.ok) throw Error(`PowerShell download failed: HTTP ${response.status}`);
  const bytes = archiveFile ? await fs.readFile(archiveFile) : Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== expected.sha256) throw Error('Official PowerShell archive SHA256 mismatch');
  const parent = path.join(repo, 'target');await fs.mkdir(parent, { recursive: true });
  const resolvedParent = await fs.realpath(parent);
  const staging = await fs.mkdtemp(path.join(resolvedParent, 'powershell-prepare-'));
  try {
    const archive = path.join(staging, 'powershell.zip'), payload = path.join(staging, 'payload');
    await fs.writeFile(archive, bytes);
    const python = path.join(repo, 'runtime/py/dependencies/python/python.exe');
    const result = spawnSync(python, ['-I', '-B', '-c',
      'import sys,zipfile,pathlib\nwith zipfile.ZipFile(sys.argv[1]) as archive:\n for member in archive.infolist():\n  p=pathlib.PurePosixPath(member.filename.replace("\\\\","/"))\n  if p.is_absolute() or ".." in p.parts or any(":" in s for s in p.parts): raise ValueError("Unsafe PowerShell archive member")\n archive.extractall(sys.argv[2])',
      archive, payload], { windowsHide: true, encoding: 'utf8' });
    if (result.error) throw result.error;
    if (result.status !== 0) throw Error(`PowerShell extraction failed: ${result.stderr}`);
    await fs.writeFile(path.join(payload, '.codebuddy-runtime.json'), JSON.stringify(expected, null, 2) + '\n');
    validatePowerShellPayload(payload, expected);
    await fs.rename(payload, destination);
    return { destination, version: expected.version, reused: false };
  } finally {
    const cleanup = await fs.realpath(staging);
    if (path.dirname(cleanup) !== resolvedParent || !path.basename(cleanup).startsWith('powershell-prepare-'))
      throw Error('Refusing cleanup outside the owned PowerShell preparation directory');
    await fs.rm(cleanup, { recursive: true, force: true });
  }
}
module.exports = { preparePowerShell };
if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--archive')) throw Error('Usage: node scripts/prepare-powershell-runtime.cjs [--archive path]');
  preparePowerShell(undefined, args[1]).then(result => console.log(JSON.stringify(result))).catch(error => { console.error(error.message); process.exitCode = 1; });
}
