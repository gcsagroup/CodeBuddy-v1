const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

// App-local release CRT only. See the Visual Studio 2022 redistribution list.
// Keep binaries out of source control. Pin the exact tested x64 redistributables.
const version = '14.44.35112';
const hashes = {
  'msvcp140.dll': '0f885b509a685d2bbfa652fed26b5fb31d88fbdab0a978c641d1c7b8aa460aa9',
  'msvcp140_1.dll': 'bfad5aef4c63a669e3c140655cdfdf395b6c979b400a447bd5dcb65ed8826c3d',
  'msvcp140_2.dll': '3ea06f0ee098b4823cb79599df3780e7f23cce52c19aac31d2a0d47efe33a5e9',
  'vcruntime140.dll': 'd5e4d9a3e835fa679450145d6a7d94e36573a509317111904d9b3712c30d9066',
  'vcruntime140_1.dll': '1f2d41c4aa5db0bc33ebf7b66d72943a817d7ce6cbe880502a9403823633093f',
};
function officeBin(stage) {
  return path.join(stage, 'runtime/harness/node_modules/@deepseek-ai/libreoffice-kit-win32-x64/bin');
}
function findRuntime() {
  const vswhere = path.join(process.env['ProgramFiles(x86)'], 'Microsoft Visual Studio/Installer/vswhere.exe');
  const file = execFileSync(vswhere, ['-products', '*', '-utf8', '-find',
    'VC\\Redist\\MSVC\\' + version + '\\x64\\Microsoft.VC143.CRT\\msvcp140.dll'],
    { encoding: 'utf8', windowsHide: true }).trim().split(/\r?\n/)[0];
  if (!file) throw Error('Missing Visual Studio x64 CRT ' + version + ' for Office. No download attempted.');
  return path.dirname(file);
}
async function verifyOfficeRuntime(dir) {
  for (const [name, expected] of Object.entries(hashes)) {
    const file = path.join(dir, name);
    if (!(await fs.lstat(file)).isFile() || crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex') !== expected)
      throw Error('Invalid x64 Office runtime dependency: ' + name);
  }
}
async function stageOfficeRuntime(stage) {
  const bin = officeBin(stage);
  await fs.access(path.join(bin, 'libreoffice-kit.exe'));
  const source = findRuntime();
  await verifyOfficeRuntime(source);
  for (const name of Object.keys(hashes)) await fs.copyFile(path.join(source, name), path.join(bin, name));
  await verifyOfficeRuntime(bin);
}
module.exports = { officeBin, stageOfficeRuntime, verifyOfficeRuntime };
