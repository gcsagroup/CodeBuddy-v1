const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');

// Staging tests inspect this artifact but never execute its placeholder bytes.
async function preparePowerShellFixture(runtime) {
  if (process.platform !== 'win32') return;
  const payload = path.join(runtime, 'assets/powershell');
  const bytes = Buffer.from('isolated PowerShell packaging fixture');
  const manifest = { schemaVersion: 1, platform: process.platform, arch: process.arch,
    version: 'fixture', files: [{ path: 'pwsh.exe', sha256: createHash('sha256').update(bytes).digest('hex') }] };
  await fs.mkdir(payload, { recursive: true });
  await fs.writeFile(path.join(payload, 'pwsh.exe'), bytes);
  await fs.writeFile(path.join(payload, '.codebuddy-runtime.json'), JSON.stringify(manifest));
  await fs.writeFile(path.join(runtime, 'assets/powershell-runtime.json'), JSON.stringify(manifest));
}
module.exports = { preparePowerShellFixture };
