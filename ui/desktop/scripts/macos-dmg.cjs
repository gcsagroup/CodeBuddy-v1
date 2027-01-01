'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { sha256 } = require('./macos-package.cjs');

const appPosition = [168, 202];
const linkPosition = [472, 202];

// Finder may show cached positions while the detached image still contains
// the initial grid. Only accept the two unambiguous, fixed-size Iloc records
// from this freshly created volume. Never rewrite the tree or its offsets.
function iconPositions(store, appName, { repair = false } = {}) {
  const output = Buffer.from(store);
  if (store.toString('ascii', 4, 8) !== 'Bud1') throw new Error('Invalid Finder layout');
  for (const [name, [x, y]] of [[appName, appPosition], ['Applications', linkPosition]]) {
    const key = Buffer.alloc(4 + name.length * 2 + 12);
    key.writeUInt32BE(name.length);
    Buffer.from(name, 'utf16le').swap16().copy(key, 4);
    key.write('Ilocblob', key.length - 12, 'ascii');
    key.writeUInt32BE(16, key.length - 4);
    const offset = store.indexOf(key);
    const data = offset + key.length;
    if (offset < 0 || offset !== store.lastIndexOf(key) || data + 16 > store.length)
      throw new Error(`Missing or ambiguous Finder icon record for ${name}`);
    const left = store.readUInt32BE(data), top = store.readUInt32BE(data + 4);
    if (left === x && top === y) continue;
    if (!repair) throw new Error(`Incorrect DMG position for ${name}: ${left},${top}, expected ${x},${y}`);
    output.writeUInt32BE(x, data);
    output.writeUInt32BE(y, data + 4);
  }
  return output;
}

function verifyLayout(mount, appName) {
  if (!fs.lstatSync(path.join(mount, appName)).isDirectory() ||
      fs.readlinkSync(path.join(mount, 'Applications')) !== '/Applications' ||
      !fs.statSync(path.join(mount, '.background/background.tiff')).isFile())
    throw new Error('Invalid DMG installation contents');
  iconPositions(fs.readFileSync(path.join(mount, '.DS_Store')), appName);
}

const layoutScript = `on run argv
  set mountPath to item 1 of argv
  set appName to item 2 of argv
  set diskFolder to POSIX file mountPath as alias
  tell application "Finder"
    set installWindow to make new Finder window to diskFolder
    set current view of installWindow to icon view
    set toolbar visible of installWindow to false
    set statusbar visible of installWindow to false
    set bounds of installWindow to {160, 120, 800, 540}
    set options to icon view options of installWindow
    set arrangement of options to not arranged
    set icon size of options to 88
    set text size of options to 13
    set background picture of options to file ".background:background.tiff" of diskFolder
    update diskFolder without registering applications
    delay 1
    set position of item appName of diskFolder to {${appPosition.join(', ')}}
    set position of item "Applications" of diskFolder to {${linkPosition.join(', ')}}
    delay 2
    close installWindow
  end tell
end run`;

// A valid image checksum does not imply that the signed files survived copying.
// Record links as links so that a broken or redirected target cannot go unnoticed.
function appContents(app) {
  const entries = new Map();
  let bytes = 0;
  function visit(file) {
    const name = path.relative(app, file);
    const stat = fs.lstatSync(file);
    bytes += Math.max(1, Math.ceil(stat.size / 4096)) * 4096;
    if (stat.isDirectory()) {
      entries.set(name, 'directory');
      for (const child of fs.readdirSync(file)) visit(path.join(file, child));
    } else if (stat.isSymbolicLink()) {
      entries.set(name, 'link:' + fs.readlinkSync(file));
    } else if (stat.isFile()) {
      const hash = stat.size < 1024 * 1024
        ? createHash('sha256').update(fs.readFileSync(file)).digest('hex')
        : sha256(file);
      entries.set(name, `file:${stat.mode & 0o111}:${hash}`);
    } else {
      throw new Error(`Unsupported app entry: ${name}`);
    }
  }
  visit(app);
  return { entries, bytes };
}

function verifyAppCopy(expected, copy) {
  const { entries } = appContents(copy);
  for (const [name, value] of expected.entries) {
    if (entries.get(name) !== value) throw new Error(`DMG application mismatch: ${name}`);
  }
  if (entries.size !== expected.entries.size) throw new Error('Unexpected entries in DMG application');
}

function buildDmg({ app, dmg, build, run }) {
  const expected = appContents(app);
  // Allow for the HFS+ catalog, journal, Finder layout and background.
  const sizeMiB = Math.ceil(expected.bytes * 1.12 / (1024 * 1024)) + 64;
  const writable = path.join(build, 'layout.dmg');
  const mount = path.join(build, 'mounted-image');
  fs.mkdirSync(mount);
  run('hdiutil', ['create', '-ov', '-fs', 'HFS+', '-volname', 'CodeBuddy', '-size', sizeMiB + 'm', writable]);
  const appName = path.basename(app);
  const copy = path.join(mount, appName);
  const mounted = (file, mode, check) => {
    run('hdiutil', ['attach', mode, '-nobrowse', '-noautoopen', '-mountpoint', mount, file]);
    try { check(); } finally { run('hdiutil', ['detach', mount]); }
  };
  mounted(writable, '-readwrite', () => {
    run('ditto', [app, copy]);
    fs.symlinkSync('/Applications', path.join(mount, 'Applications'));
    fs.mkdirSync(path.join(mount, '.background'));
    run('/usr/bin/swift', [path.join(__dirname, 'dmg-background.swift'), path.join(mount, '.background/background.tiff')]);
    run('/usr/bin/osascript', ['-e', layoutScript, mount, appName]);
  });
  // Let Finder flush on detach, then work offline from its window cache.
  mounted(writable, '-readwrite', () => {
    const file = path.join(mount, '.DS_Store');
    if (!fs.lstatSync(file).isFile()) throw new Error('Missing Finder layout file');
    const original = fs.readFileSync(file);
    const corrected = iconPositions(original, appName, { repair: true });
    if (!corrected.equals(original)) fs.writeFileSync(file, corrected);
    verifyLayout(mount, appName);
    verifyAppCopy(expected, copy);
  });
  run('hdiutil', ['convert', writable, '-format', 'UDZO', '-imagekey', 'zlib-level=9', '-ov', '-o', dmg]);
  run('hdiutil', ['verify', dmg]);
  mounted(dmg, '-readonly', () => {
    verifyLayout(mount, appName);
    verifyAppCopy(expected, copy);
    run('codesign', ['--verify', '--deep', '--strict', copy]);
  });
}
module.exports = { buildDmg, iconPositions, verifyLayout, appContents, verifyAppCopy };
