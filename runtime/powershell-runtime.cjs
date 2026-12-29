const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');

function validatePowerShellPayload(payload, expected) {
  const root = fs.realpathSync(payload);
  const identity = JSON.parse(fs.readFileSync(path.join(root, '.codebuddy-runtime.json'), 'utf8'));
  if (!isDeepStrictEqual(identity, expected)) throw Error('PowerShell payload provenance mismatch');
  for (const entry of expected.files) {
    if (path.basename(entry.path) !== entry.path || !/^[a-f0-9]{64}$/.test(entry.sha256))
      throw Error('Invalid PowerShell payload manifest entry');
    const file = fs.realpathSync(path.join(root, entry.path));
    if (path.dirname(file) !== root || !fs.statSync(file).isFile())
      throw Error('PowerShell payload entry is outside the prepared directory');
    if (createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== entry.sha256)
      throw Error(`PowerShell payload hash mismatch: ${entry.path}`);
  }
  return path.join(root, 'pwsh.exe');
}

// Only the application's verified payload has a known codec before launch.
let verifiedCorePath;
function isBundledPowerShellCore(executable) {
  return verifiedCorePath !== undefined && executable === verifiedCorePath;
}

function powerShellRuntime(runtime = __dirname, platform = process.platform, arch = process.arch, preview = false) {
  const bundled = runtime === __dirname && platform === process.platform && arch === process.arch;
  if (bundled) verifiedCorePath = undefined;
  if (platform !== 'win32') return undefined;
  try {
    const expected = JSON.parse(fs.readFileSync(path.join(runtime, 'assets/powershell-runtime.json'), 'utf8'));
    if (expected.schemaVersion !== 1 || expected.platform !== platform || expected.arch !== arch ||
        !Array.isArray(expected.files) || !expected.files.some(entry => entry.path === 'pwsh.exe'))
      throw Error('PowerShell runtime target mismatch');
    const payload = path.join(runtime, 'assets/powershell');
    // Only a completely absent development payload is optional. A damaged
    // installation must still fail validation, including dangling symlinks.
    if (preview && !fs.lstatSync(payload, { throwIfNoEntry: false })) return undefined;
    const executable = validatePowerShellPayload(payload, expected);
    if (bundled && /^7\.\d+\.\d+$/.test(expected.version)) verifiedCorePath = executable;
    return executable;
  } catch (cause) {
    throw new Error('The pinned Windows PowerShell runtime is not ready. Prepare it explicitly with node scripts/prepare-powershell-runtime.cjs, or repair the matching application package. ' + cause.message, { cause });
  }
}

function hostPowerShellRuntime() {
  return powerShellRuntime(__dirname, process.platform, process.arch, process.env.CODEBUDDY_HARNESS_PREVIEW === '1');
}

module.exports = { hostPowerShellRuntime, powerShellRuntime, validatePowerShellPayload, isBundledPowerShellCore };
