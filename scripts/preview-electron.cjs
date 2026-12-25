'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');

// Reinstalling in a workspace can give the whole Electron dist an inherited
// Low label. Never relabel package-manager files (they can be hard links).
// The official win32-x64 archive, minus electron.d.ts moved by install.js,
// is also the offline reference when the installer cache has been cleared.
const installedDigests = new Map([
  ['bbb798d1817bc173a187c1de30432247e48046f737fa13ade126fe3788303b81',
   'd8874341f741474b542bdac5c20bcddf4d0dc773350c652201447ca450b4d408'],
]);

async function digest(file) {
  const hash = createHash('sha256');
  for await (const data of fs.createReadStream(file)) hash.update(data);
  return hash.digest('hex');
}

async function distributionDigest(dir, destination) {
  const files = [];
  async function visit(relative) {
    const entry = path.join(dir, relative);
    const info = await fs.promises.lstat(entry);
    if (info.isSymbolicLink()) throw Error('Unexpected link in Electron distribution: ' + entry);
    if (info.isDirectory()) {
      if (destination && relative) await fs.promises.mkdir(path.join(destination, relative));
      for (const child of await fs.promises.readdir(entry)) {
        await visit(relative ? relative + '/' + child : child);
      }
    } else if (info.isFile()) {
      if (destination) {
        await fs.promises.copyFile(entry, path.join(destination, relative), fs.constants.COPYFILE_EXCL);
      }
      files.push(relative);
    } else throw Error('Unexpected Electron distribution entry: ' + entry);
  }
  await visit('');
  const manifest = [];
  for (const name of files.sort()) manifest.push([name, await digest(path.join(destination || dir, name))]);
  return createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
}

// For a new Electron release use the same checksum and local archive as
// Electron's installer. No network fallback, including on a cache miss.
async function extractCachedElectron(load, env, version, archiveHash, target) {
  const archive = await load('@electron/get').downloadArtifact({
    version, artifactName: 'electron', platform: 'win32', arch: 'x64',
    cacheRoot: env.electron_config_cache, checksums: load('./checksums.json'),
    downloader: { download() { throw Error('Verified Electron archive missing from installer cache: ' + version); } },
  });
  const zip = path.join(target, 'archive.zip');
  await fs.promises.copyFile(archive, zip, fs.constants.COPYFILE_EXCL);
  if (await digest(zip) !== archiveHash) throw Error('Electron archive checksum mismatch');
  await load('extract-zip')(zip, { dir: path.join(target, 'dist') });
  await fs.promises.unlink(zip);
  await fs.promises.rm(path.join(target, 'dist', 'electron.d.ts'), { force: true });
}

async function previewElectron(desktop, cache, env) {
  const load = createRequire(require.resolve('electron', { paths: [desktop] }));
  const version = load('./package.json').version;
  const archiveHash = load('./checksums.json')['electron-v' + version + '-win32-x64.zip'];
  if (!/^[a-f0-9]{64}$/.test(archiveHash)) throw Error('Missing Electron checksum for ' + version);
  const root = path.join(cache, archiveHash);
  const dist = path.join(root, 'dist');
  const pinned = installedDigests.get(archiveHash);
  async function verify(expected) {
    if (!(await fs.promises.lstat(root)).isDirectory()) throw Error('Invalid Electron cache directory: ' + root);
    if (await distributionDigest(dist) !== expected) throw Error('Electron preview cache integrity check failed: ' + root);
    return dist;
  }
  if (pinned && fs.existsSync(root)) return verify(pinned);
  await fs.promises.mkdir(cache, { recursive: true });
  const staging = await fs.promises.mkdtemp(path.join(cache, 'prepare-'));
  try {
    const dest = path.join(staging, 'dist');
    let expected = pinned;
    if (pinned) {
      await fs.promises.mkdir(dest);
      const source = env.ELECTRON_OVERRIDE_DIST_PATH || path.join(path.dirname(load.resolve('./package.json')), 'dist');
      if (await distributionDigest(source, dest) !== pinned) throw Error('Electron distribution checksum mismatch: ' + source);
    } else {
      await extractCachedElectron(load, env, version, archiveHash, staging);
      // Never accept a manifest from the same writable cache as the binaries.
      expected = await distributionDigest(dest);
      if (fs.existsSync(root)) return await verify(expected);
    }
    try { await fs.promises.rename(staging, root); }
    catch (error) {
      if (!fs.existsSync(root)) throw error;
      return await verify(expected);
    }
    return dist;
  } finally {
    await fs.promises.rm(staging, { force: true, recursive: true });
  }
}

module.exports = { previewElectron };
