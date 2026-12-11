'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');

const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const fileDigest = file => digest(fs.readFileSync(file));

// A single SDK dist is shared by all preview profiles in this checkout.
async function lockCache(cache) {
  const { acquireProfileLock } = await import('../runtime/profile-lock.mjs');
  for (;;) {
    try { return await acquireProfileLock(cache); }
    catch (error) {
      if (error.code !== 'PROFILE_IN_USE') throw error;
      await delay(100);
    }
  }
}

function compile(tsc, project, incrementalArgs = []) {
  const result = spawnSync(process.execPath, [tsc, '--project', project, ...incrementalArgs], {
    cwd: path.dirname(project), encoding: 'utf8', windowsHide: true,
    stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  const emitted = [];
  for (const line of result.stdout.split(/\r?\n/)) {
    if (line.startsWith('TSFILE: ')) emitted.push(path.resolve(line.slice(8)));
    else if (line) console.log(line);
  }
  return { code: result.status ?? 1, emitted };
}

function sdkOutput(dist, name) {
  const file = path.resolve(dist, name);
  if (!file.startsWith(dist + path.sep) || fs.realpathSync.native(file) !== file) {
    throw Error('SDK output outside the preview cache scope');
  }
  return file;
}

async function prepareSdk(tsc, sdk) {
  const project = path.join(sdk, 'tsconfig.json'), dist = path.join(sdk, 'dist');
  const cache = path.join(sdk, '.preview-cache');
  const info = path.join(cache, 'program.tsbuildinfo'), manifest = path.join(cache, 'outputs.json');
  let lease;
  try { lease = await lockCache(cache); }
  catch { return compile(tsc, project).code; }
  try {
    let outputs = {};
    try {
      const saved = JSON.parse(fs.readFileSync(manifest, 'utf8'));
      if (saved.info !== fileDigest(info) || saved.config !== fileDigest(project) ||
          saved.checksum !== digest(JSON.stringify(saved.outputs)) || !Object.keys(saved.outputs).length ||
          !Object.entries(saved.outputs).every(([name, hash]) => fileDigest(sdkOutput(dist, name)) === hash)) {
        throw Error('SDK cache requires a full emit');
      }
      outputs = saved.outputs;
    } catch {
      // tsc does not re-emit missing or damaged JS/declarations merely because
      // their sources are unchanged. Dropping only our build info forces it to.
      try { fs.rmSync(info, { force: true }); }
      catch { return compile(tsc, project).code; }
    }
    // A killed or failed compiler must never publish its partial emit as good.
    try { fs.rmSync(manifest, { force: true }); }
    catch { return compile(tsc, project).code; }
    const { code, emitted } = compile(tsc, project, ['--incremental', '--tsBuildInfoFile', info, '--listEmittedFiles']);
    if (code !== 0) return code;
    try {
      for (const file of emitted) {
        if (file === info) continue;
        const name = path.relative(dist, file);
        outputs[name] = fileDigest(sdkOutput(dist, name));
      }
      fs.writeFileSync(manifest, JSON.stringify({ info: fileDigest(info), config: fileDigest(project),
        checksum: digest(JSON.stringify(outputs)), outputs }));
    } catch {
      // Unsupported output layouts and unavailable cache storage use a full
      // compilation on the next launch. The compiler's own exit is authoritative.
    }
    return 0;
  } finally { lease.close(); }
}

if (require.main === module) {
  prepareSdk(process.argv[2], path.resolve(process.argv[3])).then(code => { process.exitCode = code; },
    error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { prepareSdk };
