'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// Give application services their own Windows image identity. This prevents
// project-level node.exe cleanup from also selecting the application's host;
// it does not restrict process permissions or protect against explicit PID kills.
function applicationNode(node, cacheRoot) {
  if (process.platform !== 'win32') return node;
  const hash = digest(node);
  const directory = path.join(cacheRoot, hash);
  const executable = path.join(directory, 'codebuddy-runtime.exe');
  fs.mkdirSync(directory, { recursive: true });
  if (!fs.existsSync(executable)) {
    const temporary = path.join(directory, `${randomUUID()}.tmp`);
    try {
      fs.copyFileSync(node, temporary, fs.constants.COPYFILE_EXCL);
      if (digest(temporary) !== hash) throw new Error('Node runtime changed while preparing the application host');
      // An atomic, no-overwrite publication also permits concurrent launches.
      try { fs.linkSync(temporary, executable); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
  }
  if (digest(executable) !== hash) throw new Error(`Application Node runtime integrity check failed: ${executable}`);
  return executable;
}

module.exports = { applicationNode };

if (require.main === module) {
  try { process.stdout.write(applicationNode(process.execPath, process.argv[2])); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
