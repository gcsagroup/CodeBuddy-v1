'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const test = require('node:test');
const { PassThrough } = require('node:stream');
const { EventEmitter } = require('node:events');
const { listenForQuit, requestQuit } = require('./mac-preview-quit.cjs');
const { previewEnvironment, startPreview } = require('./start-harness-preview.cjs');

test('preview interrupts queue during Forge startup and only reach the current desktop', () => {
  const pipe = new PassThrough();
  const attach = listenForQuit(pipe);
  const calls = [];
  const child = name => Object.assign(new EventEmitter(), {
    kill: signal => calls.push([name, signal]),
  });
  requestQuit(pipe);
  const first = child('first');
  attach(first);
  pipe.write('rs\n');
  first.emit('exit');
  requestQuit(pipe);
  attach(child('replacement'));
  assert.deepEqual(calls, [['first', 'SIGTERM'], ['replacement', 'SIGTERM']]);
  pipe.destroy();
});

test('Mac launcher keeps the backend alive after a cancelled quit and waits for the next quit',
  { skip: process.platform !== 'darwin' }, async t => {
    const { root, options } = fixture(t);
    const relay = require.resolve('./mac-preview-quit.cjs');
    const marker = path.join(root, 'quit-checks');
    // Model the Forge child separately so killing Forge alone cannot pass.
    fs.writeFileSync(path.join(root, 'app.cjs'), `
      const fs = require('node:fs');
      let attempts = 0;
      process.on('SIGTERM', async () => {
        const status = await fetch(process.env.CODEBUDDY_EXTERNAL_BACKEND_URL + '/status', {
          headers: { 'X-Secret-Key': process.env.CODEBUDDY_SERVER__SECRET_KEY },
        });
        fs.appendFileSync('quit-checks', String(status.status) + '\\n');
        if (++attempts === 2) process.exit(0);
      });
      process.send('ready');
      setTimeout(() => process.exit(9), 12000);
    `);
    fs.writeFileSync(path.join(root, 'desktop.cjs'), `
      const attach = require(${JSON.stringify(relay)}).listenForQuit(process.stdin);
      const app = require('node:child_process').fork('app.cjs');
      app.once('message', () => attach(app));
      app.once('exit', code => process.exit(code ?? 1));
    `);
    let retry;
    t.after(() => clearInterval(retry));
    options.onReady = () => {
      process.emit('SIGTERM');
      retry = setInterval(() => {
        if (!fs.existsSync(marker)) return;
        clearInterval(retry);
        process.emit('SIGINT');
      }, 50);
    };
    assert.equal(await startPreview(options), 0);
    assert.equal(fs.readFileSync(marker, 'utf8'), '200\n200\n');
    const receipt = JSON.parse(fs.readFileSync(path.join(options.dataDirectory, 'logs/preview/launch.json')));
    assert.equal(receipt.status, 'stopped');
    for (const pid of [receipt.desktopPid, receipt.runtimePid]) assert.throws(() => process.kill(pid, 0));
  });

test('duplicate launch preserves the active receipt and refuses to prepare another desktop', async t => {
  const { options } = fixture(t);
  let duplicate;
  options.onReady = receipt => {
    const receiptPath = path.join(receipt.dataDirectory, 'logs/preview/launch.json');
    const original = fs.readFileSync(receiptPath, 'utf8');
    duplicate = assert.rejects(startPreview({ ...options, onReady: undefined }), /已有运行中的后台/)
      .then(() => assert.equal(fs.readFileSync(receiptPath, 'utf8'), original));
  };
  assert.equal(await startPreview(options), 0);
  await duplicate;
});

test('an older backend lease protects its receipt even without a launcher lease', async t => {
  const { options } = fixture(t);
  const { acquireProfileLock } = await import('../runtime/profile-lock.mjs');
  const lock = await acquireProfileLock(path.join(options.dataDirectory, 'backend'));
  const receiptPath = path.join(options.dataDirectory, 'logs/preview/launch.json');
  fs.mkdirSync(path.dirname(receiptPath), { recursive: true });
  fs.writeFileSync(receiptPath, 'existing receipt');
  try {
    await assert.rejects(startPreview(options), /已有运行中的后台/);
    assert.equal(fs.readFileSync(receiptPath, 'utf8'), 'existing receipt');
  } finally { lock.close(); }
});

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'codebuddy-harness-launcher-'));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith('codebuddy-harness-launcher-'));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const serverPath = path.join(root, 'server.cjs');
  const desktopPath = path.join(root, 'desktop.cjs');
  const artifactModule = path.join(root, 'runtime', 'builtin-artifacts.mjs');
  const toolFile = path.join(root, 'runtime', 'tools', 'bin', 'fixture-tools.exe');
  const toolBytes = Buffer.from('fixture-pinned-tool');
  fs.mkdirSync(path.dirname(toolFile), { recursive: true });
  fs.writeFileSync(toolFile, toolBytes, { mode: 0o755 });
  // Use the unchanged production validator against tiny isolated artifacts.
  fs.copyFileSync(path.join(__dirname, '../runtime/builtin-artifacts.mjs'), path.join(root, 'runtime/artifact-validation.mjs'));
  const artifact = { file: path.basename(toolFile), bytes: toolBytes.length, sha256: createHash('sha256').update(toolBytes).digest('hex') };
  fs.writeFileSync(artifactModule, `
    import fs from 'node:fs';
    import { verifiedBinary as verify } from './artifact-validation.mjs';
    const root = new URL('../', import.meta.url);
    export async function builtinArtifacts() {
      return ${JSON.stringify({ tools: artifact })};
    }
    export async function verifiedBinary(artifact) {
      const file = await verify(artifact);
      fs.writeFileSync(new URL('artifacts-checked.txt', root), 'checked');
      return file;
    }
  `);
  fs.writeFileSync(serverPath, `
    const http = require('node:http');
    const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
    http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      const valid = (req.headers['x-secret-key'] || url.searchParams.get('token')) === process.env.CODEBUDDY_SERVER__SECRET_KEY;
      if (!valid) { res.writeHead(401); res.end(); return; }
      if (url.pathname === '/status') {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ modelConfigured: process.env.FIXTURE_CONFIGURED === '1' }));
      } else { res.writeHead(406); res.end(); }
    }).listen(port, '127.0.0.1');
  `);
  fs.writeFileSync(desktopPath, `
    const fs = require('node:fs');
    const path = require('node:path');
    let stdinEnded = false;
    process.stdin.on('end', () => { stdinEnded = true; });
    process.stdin.resume();
    setTimeout(() => {
      fs.writeFileSync(path.join(process.cwd(), 'desktop-observed.json'), JSON.stringify({
      home: process.env.CODEBUDDY_HOME,
      workspaceRoot: process.env.CODEBUDDY_WORKSPACE_ROOT,
      workingDir: process.env.GOOSE_WORKING_DIR,
      preview: process.env.CODEBUDDY_HARNESS_PREVIEW,
      initialRoute: process.env.CODEBUDDY_PREVIEW_INITIAL_ROUTE || null,
      protocol: process.env.CODEBUDDY_DISABLE_PROTOCOL_REGISTRATION,
      legacyRoot: process.env.GOOSE_PATH_ROOT || null,
      electronRunAsNode: process.env.ELECTRON_RUN_AS_NODE || null,
      stdinEnded,
      }));
      process.exit(0);
    }, 100);
  `);
  return {
    root, toolFile, toolBytes,
    options: {
      repoRoot: root, serverPath,
      dataDirectory: path.join(root, '.preview-data'),
      env: { ...process.env, LOCALAPPDATA: path.join(root, 'app-data'), CODEBUDDY_WORKSPACE_ROOT: path.join(root, 'user-workspace') },
      commands: { prepare: [], desktop: { args: [desktopPath], cwd: root } },
      readinessTimeoutMs: 5000,
    },
  };
}

test('Mac test profiles reject release paths including aliases and custom locations', t => {
  const home = fixture(t).root;
  const { macPreviewHome, locationFile } = require('../runtime/storage-management.cjs');
  const live = path.join(home, 'custom');
  const alias = path.join(home, 'alias');
  const locator = locationFile({}, home, 'darwin');
  fs.mkdirSync(path.dirname(locator), { recursive: true });
  fs.mkdirSync(live);
  fs.symlinkSync(live, alias, process.platform === 'win32' ? 'junction' : 'dir');
  fs.writeFileSync(locator, live);
  assert.equal(macPreviewHome(undefined, home), path.join(home, '.CodeBuddy-Preview'));
  for (const other of ['.CodeBuddy', '.codebuddy', '.CodeAgentPro', 'custom', 'alias/child']) {
    assert.throws(() => macPreviewHome(path.join(home, other), home), /独立数据目录/);
  }
  assert.equal(fs.readFileSync(locator, 'utf8'), live);
});

test('preview uses platform defaults, supports isolation and rejects legacy aliases', (t) => {
  const isolatedConfig = fixture(t).root;
  const root = path.resolve('preview-fixture');
  const inherited = {
    Path: process.env.Path || process.env.PATH,
    CODEBUDDY_HOME: path.join(root, 'user-data'), CODEBUDDY_USER_DATA_DIR: 'legacy-ui',
    CODEAGENTPRO_HOME: 'legacy-alias', GOOSE_PATH_ROOT: 'legacy-root',
    CODEBUDDY_MIGRATE_LEGACY: 'true', CODEBUDDY_DISABLE_PROTOCOL_REGISTRATION: 'false',
    ELECTRON_RUN_AS_NODE: '1', ENABLE_DEV_UPDATES: 'true',
  };
  const env = previewEnvironment(root, 12345, 'fixture-secret', inherited);
  assert.equal(env.CODEBUDDY_HOME, inherited.CODEBUDDY_HOME);
  assert.equal(env.CODEBUDDY_USER_DATA_DIR, path.join(inherited.CODEBUDDY_HOME, 'state', 'electron-app'));
  assert.equal(env.CODEBUDDY_WORKSPACE_ROOT, path.join(inherited.CODEBUDDY_HOME, 'workspaces'));
  assert.equal(env.GOOSE_WORKING_DIR, env.CODEBUDDY_WORKSPACE_ROOT);
  assert.equal(env.CODEBUDDY_MIGRATE_LEGACY, 'false');
  assert.equal(env.CODEBUDDY_DISABLE_PROTOCOL_REGISTRATION, 'true');
  assert.equal(env.ENABLE_DEV_UPDATES, 'false');
  assert.equal(env.CODEAGENTPRO_HOME, undefined);
  assert.equal(env.GOOSE_PATH_ROOT, undefined);
  assert.equal(env.ELECTRON_RUN_AS_NODE, undefined);
  assert.equal(inherited.CODEBUDDY_HOME, path.join(root, 'user-data'));
  const isolatedHome = path.join(root, '.controlled-e2e');
  const isolated = previewEnvironment(root, 12346, 'fixture-secret', inherited, isolatedHome);
  assert.equal(isolated.CODEBUDDY_HOME, isolatedHome);
  assert.equal(isolated.CODEBUDDY_USER_DATA_DIR, path.join(isolatedHome, 'state', 'electron-app'));
  assert.equal(isolated.CODEBUDDY_WORKSPACE_ROOT, path.join(isolatedHome, 'workspaces'));
  const configEnv = { APPDATA: isolatedConfig, XDG_CONFIG_HOME: isolatedConfig };
  const defaults = previewEnvironment(root, 12345, 'fixture-secret', configEnv);
  assert.equal(defaults.CODEBUDDY_HOME, path.join(os.homedir(), process.platform === 'darwin' ? '.CodeBuddy-Preview' : '.CodeBuddy'));
  assert.equal(defaults.CODEBUDDY_WORKSPACE_ROOT, path.join(defaults.CODEBUDDY_HOME, 'workspaces'));
  if (process.platform !== 'darwin') {
    const locator = require('../runtime/storage-management.cjs').locationFile(configEnv);
    fs.mkdirSync(path.dirname(locator), { recursive: true });
    const selected = path.join(isolatedConfig, 'selected-data');
    fs.writeFileSync(locator, selected + '\n');
    assert.equal(previewEnvironment(root, 12345, 'fixture-secret', configEnv).CODEBUDDY_HOME, selected);
  }
  assert.equal(previewEnvironment(root, 12345, 'fixture-secret', configEnv, isolatedHome).CODEBUDDY_HOME, isolatedHome);
  assert.throws(() => previewEnvironment(root, 12346, 'fixture-secret', inherited, 'relative-data'), /absolute path/);
  assert.throws(() => previewEnvironment(root, 12346, 'fixture-secret', { CODEBUDDY_HOME: 'relative' }), /absolute non-root/);
  assert.throws(() => previewEnvironment(root, 12346, 'fixture-secret', {}, path.parse(root).root), /non-root/);
});

for (const configured of [false, true]) {
  test(`starts authenticated bridge, sets configuration route=${!configured}, then reaps owned runtime`, async (t) => {
    const { root, options } = fixture(t);
    const dataDirectory = configured ? options.dataDirectory : path.join(root, '.controlled-e2e');
    const expectedHome = dataDirectory || path.join(root, '.preview-data');
    const code = await startPreview({ ...options, dataDirectory, env: { ...options.env, FIXTURE_CONFIGURED: configured ? '1' : '0' } });
    assert.equal(code, 0);
    const observed = JSON.parse(fs.readFileSync(path.join(root, 'desktop-observed.json'), 'utf8'));
    assert.equal(observed.home, expectedHome);
    assert.equal(observed.workspaceRoot, fs.realpathSync(path.join(root, 'user-workspace')));
    assert.equal(observed.workingDir, observed.workspaceRoot);
    assert.notEqual(observed.workingDir, root);
    assert.ok(fs.statSync(observed.workspaceRoot).isDirectory());
    assert.ok(fs.statSync(path.join(expectedHome, 'state', 'electron-app')).isDirectory());
    assert.ok(fs.statSync(path.join(expectedHome, 'profiles', 'local', 'state', 'electron')).isDirectory());
    assert.equal(observed.preview, '1');
    assert.equal(observed.initialRoute, null, 'a missing default must not force provider setup');
    assert.equal(observed.protocol, 'true');
    assert.equal(observed.legacyRoot, null);
    assert.equal(observed.electronRunAsNode, null);
    assert.equal(observed.stdinEnded, false, 'Vite must not receive parent stdin EOF during startup');
    const receiptText = fs.readFileSync(path.join(expectedHome, 'logs', 'preview', 'launch.json'), 'utf8');
    const receipt = JSON.parse(receiptText);
    assert.equal(receipt.status, 'stopped');
    assert.equal(receipt.artifactCheck.status, 'passed');
    assert.ok(fs.existsSync(path.join(root, 'artifacts-checked.txt')));
    assert.ok(receipt.runtimePid > 0);
    assert.ok(receipt.desktopPid > 0);
    assert.throws(() => process.kill(receipt.runtimePid, 0));
    assert.equal(receiptText.includes('SECRET_KEY'), false);
    assert.equal(receiptText.includes('?token='), false);
  });
}

test('failed bridge startup never launches desktop and records a failed receipt', async (t) => {
  const { root, options } = fixture(t);
  fs.writeFileSync(options.serverPath, 'process.exit(7);');
  await assert.rejects(startPreview(options), /exited before readiness/);
  assert.equal(fs.existsSync(path.join(root, 'desktop-observed.json')), false);
  const receipt = JSON.parse(fs.readFileSync(path.join(root, '.preview-data', 'logs', 'preview', 'launch.json'), 'utf8'));
  assert.equal(receipt.status, 'failed');
  assert.equal(receipt.desktopPid, null);
});

test('independent preparation overlaps but both outputs gate backend startup', async t => {
  const { root, options } = fixture(t);
  const work = (name, other) => ({ cwd: root, args: ['-e', `
    const fs=require('node:fs');
    fs.writeFileSync('${name}.started','yes');
    const timeout=setTimeout(()=>process.exit(9),3000);
    const timer=setInterval(()=>{
      if(fs.existsSync('${other}.started')) {
        fs.writeFileSync('${name}.done','yes'); clearInterval(timer); clearTimeout(timeout);
      }
    },10);
  `] });
  options.commands.prepare = [[work('sdk','locales'),work('locales','sdk')]];
  fs.writeFileSync(options.serverPath, `
    const fs=require('node:fs');
    if(!fs.existsSync('sdk.done')||!fs.existsSync('locales.done')) process.exit(8);
  ` + fs.readFileSync(options.serverPath,'utf8'));
  assert.equal(await startPreview(options), 0);
  assert.ok(fs.existsSync(path.join(root,'desktop-observed.json')));
});

test('one failed preparation stops its concurrent sibling and never starts backend', async t => {
  const { options } = fixture(t);
  options.commands.prepare = [[
    { cwd: options.repoRoot, args: ['-e', 'process.exit(3)'] },
    { cwd: options.repoRoot, args: ['-e', 'setInterval(()=>{},1000)'] },
  ]];
  await assert.rejects(startPreview(options), /Preview preparation failed/);
  const receipt = JSON.parse(fs.readFileSync(path.join(options.dataDirectory,'logs/preview/launch.json')));
  assert.equal(receipt.runtimePid,null);
  assert.equal(receipt.desktopPid,null);
});

test('Windows preview starts with unavailable builtins when the optional binaries are absent',
  { skip: process.platform !== 'win32' || process.arch !== 'x64' }, async t => {
    const { root, options } = fixture(t);
    // Simulate a checkout without runtime/tools/bin using the actual registry.
    fs.copyFileSync(path.join(__dirname, '../runtime/builtin-artifacts.mjs'), path.join(root, 'runtime/builtin-artifacts.mjs'));
    fs.renameSync(path.join(root, 'runtime/tools/bin'), path.join(root, 'unused'));
    assert.equal(await startPreview(options), 0);
    const receipt = JSON.parse(fs.readFileSync(path.join(options.dataDirectory, 'logs/preview/launch.json')));
    assert.deepEqual(receipt.artifactCheck, {
      status: 'degraded', files: [], missing: ['codebuddy-tools.exe', 'qwen-computer-use.exe'],
    });
    assert.ok(fs.existsSync(path.join(root, 'desktop-observed.json')));
  });

test('Windows Electron preview verifies both the staged distribution and reused DLLs',
  { skip: process.platform !== 'win32' || process.arch !== 'x64' }, async t => {
    const { previewElectron } = require('./preview-electron.cjs');
    const desktop = path.resolve(__dirname, '../ui/desktop');
    const source = path.join(path.dirname(require.resolve('electron', { paths: [desktop] })), 'dist');
    const { root } = fixture(t);
    const cache = path.join(root, 'cache');
    const env = { ELECTRON_OVERRIDE_DIST_PATH: source };
    const dist = await previewElectron(desktop, cache, env);
    const dll = path.join(dist, 'ffmpeg.dll');
    assert.notEqual(fs.statSync(dll, { bigint: true }).ino,
      fs.statSync(path.join(source, 'ffmpeg.dll'), { bigint: true }).ino);
    assert.equal(await previewElectron(desktop, cache, env), dist);
    fs.writeFileSync(dll, 'broken');
    await assert.rejects(previewElectron(desktop, cache, env), /integrity check failed/);
    const empty = path.join(root, 'empty');
    await assert.rejects(previewElectron(desktop, empty, { ELECTRON_OVERRIDE_DIST_PATH: dist }), /checksum mismatch/);
    assert.deepEqual(fs.readdirSync(empty), []);
  });

for (const defect of ['missing', 'size', 'checksum']) {
  if (defect === 'missing' && process.platform === 'win32') continue;
  test(`artifact ${defect} failure stops backend and desktop before startup`, async (t) => {
    const { root, options, toolFile, toolBytes } = fixture(t);
    if (defect === 'missing') fs.unlinkSync(toolFile);
    else fs.writeFileSync(toolFile, Buffer.alloc(toolBytes.length + (defect === 'size' ? 1 : 0), 0x78));
    options.commands.prepare.push({
      cwd: root,
      args: ['-e', `require('node:fs').writeFileSync('preparation-started.txt', 'unexpected')`],
    });
    await assert.rejects(startPreview(options), error => {
      assert.match(error.message, /Preview tool check failed/);
      assert.ok(error.message.includes(path.join(root, 'runtime', 'tools', 'bin', 'fixture-tools.exe')));
      assert.match(error.message, defect === 'missing' ? /ENOENT/ : defect === 'size' ? /identity is invalid/ : /checksum differs/);
      assert.ok(error.message.includes(`${toolBytes.length} bytes`));
      assert.match(error.message, /README.md/);
      assert.match(error.message, /Git 不同步/);
      return true;
    });
    assert.equal(fs.existsSync(path.join(root, 'preparation-started.txt')), process.platform === 'darwin');
    assert.equal(fs.existsSync(path.join(root, 'desktop-observed.json')), false);
    const receipt = JSON.parse(fs.readFileSync(path.join(options.dataDirectory, 'logs', 'preview', 'launch.json'), 'utf8'));
    assert.equal(receipt.status, 'failed');
    assert.equal(receipt.runtimePid, null);
    assert.equal(receipt.desktopPid, null);
  });
}
