const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');
const { dependencyClosure, commonJsImports, profilePackageNames } = require('./harness-dependencies.cjs');
const { validateTypeScriptPayload } = require('./prepare-typescript-runtime.cjs');
const { powerShellRuntime } = require('../runtime/powershell-runtime.cjs');
// Runtime adapters explicitly resolve these packages through the UI manifests.
const uiRuntimeDependencies = [['yaml', 'ui/desktop'], ['smol-toml', 'ui/desktop'], ['zod', 'ui/sdk']];

// Do not discard bytecode-only modules or Python sources. Ignore only caches
// with their corresponding source file in the same distribution tree.
async function includeRuntimeAsset(file) {
  const name = path.basename(file);
  if (['.bin', '.cache', '.DS_Store'].includes(name)) return false;
  if (path.basename(path.dirname(file)) !== '__pycache__') return true;
  const cache = /^(.+)\.cpython-\d+(?:\.opt-\d+)?\.pyc$/.exec(name);
  if (!cache) return true;
  const source = path.join(path.dirname(file), '..', cache[1] + '.py');
  try { return !(await fs.stat(source)).isFile(); }
  catch (error) { if (error.code === 'ENOENT') return true; throw error; }
}

// Only runtime dependencies go through this filter. Keep type stubs in the
// separate language-server payloads and keep all native code and licenses.
function includeDependencyFile(directory, file) {
  const relative = path.relative(directory, file).split(path.sep).join('/');
  if (relative.endsWith('.map')) return false;
  // Only the compiled Node dependency trees pass here. Keep all language
  // server stubs and declarations in the separately verified tool payloads.
  if (process.platform === 'win32' && /\.d\.[cm]?ts$/i.test(relative)) return false;
  // Compiled SDK entry points are used by the embedded Node runtime.
  const packageName = path.basename(directory);
  if (packageName === 'zod' && relative.startsWith('src/') && relative.includes('/tests/') && /\.tsx?$/.test(relative)) return false;
  if (packageName === 'openai' || (packageName === 'sdk' && path.basename(path.dirname(directory)) === '@anthropic-ai')) {
    if (/^src\/.*\.[cm]?ts$/.test(relative)) {
      const compiled = relative.slice(4).replace(/\.[cm]?ts$/, '.js');
      if (require('node:fs').statSync(path.join(directory, compiled), { throwIfNoEntry: false })?.isFile()) return false;
    }
  }
  return true;
}

async function copyUiRuntimeDependencies(repoRoot, destination) {
  for (const [name, base] of uiRuntimeDependencies) {
    for (const directory of dependencyClosure([name], path.join(repoRoot, base))) {
      const relative = path.relative(repoRoot, directory);
      if (!relative.startsWith('ui' + path.sep)) throw new Error(`UI runtime dependency is outside ui: ${directory}`);
      await fs.cp(directory, path.join(destination, relative), { recursive: true, dereference: true,
        filter: file => includeDependencyFile(directory, file) });
    }
  }
}

function distributionTarget(platform = process.platform, arch = process.arch) {
  if (platform === 'win32' && arch === 'x64') return { node: 'codebuddy-runtime.exe', office: 'win-x64' };
  if (platform === 'darwin' && ['arm64', 'x64'].includes(arch)) return { node: 'node', office: `mac-${arch}` };
  throw new Error(`Unsupported Harness distribution: ${platform}/${arch}`);
}

function assertOfficeTarget(manifest, platform = process.platform, arch = process.arch) {
  distributionTarget(platform, arch);
  if (manifest.platform !== platform || manifest.arch !== arch)
    throw new Error(`Office payload ${manifest.platform}/${manifest.arch} does not match ${platform}/${arch}`);
}

async function copyRuntimeSources(runtime, destination, { bundleNavigation = false } = {}) {
  powerShellRuntime(runtime);
  const pyrightIdentity = await fs.readFile(path.join(runtime, 'assets/pyright-runtime.json'), 'utf8')
    .then(JSON.parse, error => { if (error.code === 'ENOENT') return undefined; throw error; });
  if (pyrightIdentity !== undefined) {
    const payload = path.join(runtime, 'assets/pyright');
    await fs.access(path.join(payload, 'dist/pyright-langserver.js')).catch(() => {
      throw new Error('Pyright payload is missing; run scripts/prepare-pyright-runtime.cjs before packaging.');
    });
    const actual = JSON.parse(await fs.readFile(path.join(payload, '.codebuddy-runtime.json'), 'utf8'));
    for (const key of ['name', 'version', 'license', 'url', 'integrity'])
      if (actual[key] !== pyrightIdentity[key]) throw new Error(`Pyright payload provenance mismatch: ${key}`);
  }
  const typescriptIdentity = await fs.readFile(path.join(runtime, 'assets/typescript-runtime.json'), 'utf8')
    .then(JSON.parse, error => { if (error.code === 'ENOENT') return undefined; throw error; });
  if (typescriptIdentity !== undefined)
    await validateTypeScriptPayload(path.join(runtime, 'assets/typescript'), typescriptIdentity);
  const serena = path.join(runtime, 'assets', 'serena');
  const provenance = await fs.readFile(path.join(runtime, 'assets', 'serena-runtime.json'), 'utf8')
    .then(JSON.parse, error => { if (error.code === 'ENOENT') return undefined; throw error; });
  let serenaManifest;
  if (provenance !== undefined) {
    await fs.access(path.join(serena, 'serena', 'cli.py')).catch(() => {
      throw new Error('Serena payload is missing; run scripts/prepare-serena-runtime.cjs on the target host before packaging.');
    });
    // Older Windows payloads used the tracked manifest. New native payloads
    // carry their build identity without changing shared source on each host.
    const manifest = await fs.readFile(path.join(serena, '.codebuddy-runtime.json'), 'utf8')
      .then(JSON.parse, error => { if (error.code === 'ENOENT') return provenance; throw error; });
    for (const key of ['source', 'revision', 'packageVersion', 'license', 'python'])
      if (manifest[key] !== provenance[key]) throw new Error(`Serena payload provenance mismatch: ${key}`);
    if (manifest.platform !== process.platform || manifest.arch !== process.arch)
      throw new Error(`Serena payload ${manifest.platform}/${manifest.arch} does not match ${process.platform}/${process.arch}; prepare dependencies for the target platform`);
    serenaManifest = manifest;
  }
  await fs.mkdir(destination, { recursive: true });
  const bundled = bundleNavigation && serenaManifest && pyrightIdentity;
  const navigation = new Set([serena, path.join(runtime, 'assets/pyright')]);
  for (const entry of await fs.readdir(runtime, { withFileTypes: true })) {
    // Legacy local distribution keys must never be shipped, even if left on disk.
    if (entry.name === 'distribution-credentials.json') continue;
    if (entry.name === 'turn-estimate.mjs') {
      const estimator = 'vendor/dsh-progress';
      await fs.cp(path.join(runtime, estimator), path.join(destination, estimator), {
        recursive: true, filter: includeRuntimeAsset,
      });
    }
    if (entry.isFile() && /\.(mjs|cjs|json)$/.test(entry.name) || entry.name === 'assets') {
      await fs.cp(path.join(runtime, entry.name), path.join(destination, entry.name), {
        recursive: true, dereference: true,
        filter: file => bundled && navigation.has(file) ? false : includeRuntimeAsset(file),
      });
    }
  }
  if (serenaManifest)
    await fs.writeFile(path.join(destination, 'assets', 'serena-runtime.json'), JSON.stringify(serenaManifest, null, 2) + '\n');
  if (bundled) {
    const { execFile } = require('node:child_process');
    await require('node:util').promisify(execFile)(path.join(runtime, 'py/dependencies/python/python.exe'), [
      '-I', '-B', path.join(__dirname, 'bundle-navigation.py'),
      path.join(runtime, 'assets'), path.join(destination, 'assets/navigation.zip'),
    ], { windowsHide: true });
  }
}

async function copyHarnessSources(harness, destination) {
  await fs.mkdir(destination, { recursive: true });
  const entries = await fs.readdir(harness, { withFileTypes: true });
  for (const entry of entries) {
    if ((entry.isFile() && /\.(mjs|json)$/.test(entry.name)) || ['skills', 'sdk-budget'].includes(entry.name)) {
      await fs.cp(path.join(harness, entry.name), path.join(destination, entry.name), {
        recursive: true, dereference: true,
        filter: file => !['.bin', '.cache', '.DS_Store'].includes(path.basename(file)),
      });
    }
  }
  return entries;
}

async function stageWindowsToolRuntime(runtime, destination) {
  // The tool-only MSVC binary must also work without a machine-wide VC redist.
  // Reuse the release DLL already supplied by the native Python payload.
  const python = path.join(runtime, 'py/dependencies/python');
  const tools = path.join(destination, 'runtime/tools');
  await fs.mkdir(path.join(tools, 'bin'), { recursive: true });
  await fs.mkdir(path.join(tools, 'licenses'), { recursive: true });
  await fs.copyFile(path.join(python, 'vcruntime140.dll'), path.join(tools, 'bin/vcruntime140.dll'));
  await fs.copyFile(path.join(python, 'LICENSE.txt'), path.join(tools, 'licenses/python-windows-LICENSE.txt'));
}

// Only standalone Harness PTY artifacts are filtered here. The desktop's
// unpacked files are indexed by Electron's integrity-checked ASAR header.
function includeHarnessFile(relative, platform = process.platform, arch = process.arch) {
  const prefix = 'runtime/harness/node_modules/node-pty/';
  if (platform !== 'win32' || arch !== 'x64' || !relative.startsWith(prefix)) return true;
  const entry = relative.slice(prefix.length);
  return !/^prebuilds\/(?:darwin-(?:arm64|x64)|linux-(?:arm64|x64)|win32-arm64)(?:\/|$)/.test(entry)
    && !/^prebuilds\/win32-x64\/[^/]+\.pdb$/i.test(entry)
    && !/^third_party\/conpty\/[^/]+\/win10-arm64(?:\/|$)/.test(entry);
}

// Many hundreds of tiny ESM files are opened before the first Windows
// conversation. Bundle the public entry points together so imports through
// different subpaths keep the same schema constructors and registries.
async function bundleSchemaEntries(directory, target, pkg) {
  const entries = Object.values(pkg.exports)
    .map(value => value.import).filter(file => file && !file.includes('*'));
  const extension = path.extname(entries[0]);
  const esbuild = createRequire(path.resolve(__dirname, '../ui/desktop/package.json'))('esbuild');
  const result = await esbuild.build({
    absWorkingDir: directory, entryPoints: entries, outbase: directory, outdir: target,
    outExtension: { '.js': extension }, chunkNames: 'shared/[hash]',
    platform: 'node', target: 'node24', format: 'esm', packages: 'external',
    bundle: true, splitting: true, write: false, legalComments: 'inline',
  });
  const outputs = new Map(result.outputFiles.map(file => [file.path, file.contents]));
  for (const entry of entries) {
    if (!outputs.has(path.resolve(target, entry))) throw Error('Missing bundled schema entry: ' + entry);
  }
  for (const [file, bytes] of outputs) {
    if (!file.startsWith(target + path.sep)) throw Error('Unexpected schema output');
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, bytes, { flag: 'wx' });
  }
  return outputs;
}

async function copyRuntimeDependency(runtime, directory, destination) {
  const relative = path.relative(runtime, directory);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error(`Harness dependency is outside runtime: ${directory}`);
  const target = path.join(destination, 'runtime', relative);
  let upstreamTests;
  let bundlerOnly;
  if (process.platform === 'win32' && /[/\\]node_modules[/\\]@(smithy|aws-sdk)[/\\][^/\\]+$/.test(directory)) {
    // Node uses main/exports. The module field points bundlers to a second tree.
    const pkg = JSON.parse(await fs.readFile(path.join(directory, 'package.json'), 'utf8'));
    if (/^(?:\.\/)?dist-cjs\//.test(pkg.main) && /^(?:\.\/)?dist-es\//.test(pkg.module) &&
        !pkg.exports && !pkg.imports && !pkg.bin) {
      await fs.access(path.join(directory, pkg.main));
      bundlerOnly = path.join(directory, 'dist-es');
    }
  }
  if (process.platform === 'win32' && relative === path.join('harness/node_modules/@mixmark-io/domino')) {
    const pkg = JSON.parse(await fs.readFile(path.join(directory, 'package.json'), 'utf8'));
    // Turndown uses this version's lib/ parser; test/ is its upstream Mocha corpus.
    if (pkg.name === '@mixmark-io/domino' && pkg.version === '2.2.0') upstreamTests = path.join(directory, 'test');
  }
  let bundled;
  let bundledSources;
  if (process.platform === 'win32' &&
      ['typebox', 'zod'].some(name => relative === path.join('harness', 'node_modules', name))) {
    const pkg = JSON.parse(await fs.readFile(path.join(directory, 'package.json'), 'utf8'));
    // Keep unreviewed versions untouched. Do not bundle the Harness contracts,
    // native modules, CommonJS entries or per-locale wildcard exports.
    if ((pkg.name === 'typebox' && pkg.version === '1.3.27') ||
        (pkg.name === 'zod' && pkg.version === '4.6.7')) {
      bundled = await bundleSchemaEntries(directory, target, pkg);
      // This pinned package exposes only explicit ESM entry points. Their
      // shared chunks replace the private implementation tree entirely.
      if (pkg.name === 'typebox' && Object.entries(pkg.exports).every(([name, entry]) =>
        !name.includes('*') && entry.import && entry.default === entry.import))
        bundledSources = path.join(directory, 'build');
    }
  }
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.cp(directory, target, { recursive: true, dereference: true, filter: file =>
    file === directory || !['node_modules', '.bin', '.cache', '.DS_Store'].includes(path.basename(file)) &&
    !bundled?.has(path.join(target, path.relative(directory, file))) &&
    file !== bundledSources && file !== upstreamTests && file !== bundlerOnly && !file.endsWith('.d.ts') && includeDependencyFile(directory, file) &&
    includeHarnessFile('runtime/' + path.relative(runtime, file).replaceAll('\\', '/')) });
  return target;
}

async function stageHarness(repoRoot, destination, options = {}) {
  const target = distributionTarget();
  if (Number(process.versions.node.split('.')[0]) < 24)
    throw new Error('Stage with the existing native Node 24+ runtime');
  const runtime = path.join(repoRoot, 'runtime');
  const officeManifest = await fs.readFile(path.join(runtime, 'py/runtime.json'), 'utf8').catch(() => {
    throw new Error('Prepare the approved native Office payload with node scripts/prepare-harness-office.mjs before packaging');
  });
  assertOfficeTarget(JSON.parse(officeManifest));
  const toolsDirectory = options.toolsDirectory || path.join(runtime, 'tools');
  if (process.platform === 'darwin') {
    const { verifyMacArtifacts } = require('./macos-tool-artifacts.cjs');
    verifyMacArtifacts(toolsDirectory, process.arch, 'staged');
  }
  // Windows MSI installs can omit the adjacent license; use the matching bundled release.
  let nodeLicense = options.nodeLicense || path.join(path.dirname(process.execPath), 'LICENSE');
  if (!options.nodeLicense && !await fs.stat(nodeLicense).catch(error => { if (error.code !== 'ENOENT') throw error; })) {
    nodeLicense = path.join(runtime, 'tools/licenses', `node-v${process.versions.node}-LICENSE.txt`);
  }
  await fs.access(nodeLicense).catch(() => {
    throw new Error(`Missing Node ${process.versions.node} distribution license: ${nodeLicense}`);
  });
  // Each build uses a fresh stage. Never delete a prior candidate or profile.
  await fs.mkdir(destination, { recursive: false });
  const copy = async (source, target) => {
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.cp(source, target, { recursive: true, dereference: true, filter: includeRuntimeAsset });
  };
  await copy(process.execPath, path.join(destination, 'node', target.node));
  const py = path.join(runtime, 'py');
  const pyTarget = path.join(destination, 'runtime/py');
  if (process.platform === 'win32') {
    const python = path.join(py, 'dependencies/python');
    const library = path.join(python, 'Lib');
    // CPython searches its built-in versioned zip before Lib, including in
    // isolated mode. Leave extensions and packages needing real paths loose.
    const packages = ['site-packages/tzdata', 'site-packages/openpyxl', 'site-packages/xlsxwriter',
      'encodings', 'email', 'unittest', 'xml', 'pydoc_data',
      'urllib', 'html', 'http', 'tomllib', 'concurrent', 'wsgiref', 'xmlrpc', 'dbm', 'asyncio', 'json', 'logging'];
    const skip = new Set(packages.map(name => path.join(library, name)));
    for (const name of ['include', 'libs', 'tcl/nmake', 'tcl/tk8.6/demos', 'tcl/tix8.4.3/demos'])
      skip.add(path.join(python, name));
    await fs.cp(py, pyTarget, { recursive: true, dereference: true,
      filter: file => !skip.has(file) && includeRuntimeAsset(file) });
    await require('node:util').promisify(require('node:child_process').execFile)(
      path.join(python, 'python.exe'), ['-I', '-B', path.join(__dirname, 'bundle-python.py'),
        library, path.join(pyTarget, 'dependencies/python'), ...packages], { windowsHide: true });
  } else await copy(py, pyTarget);
  await copy(path.join(runtime, 'office'), path.join(destination, 'runtime/office'));
  await copy(nodeLicense, path.join(destination, 'node/LICENSE'));
  await copyRuntimeSources(runtime, path.join(destination, 'runtime'), { bundleNavigation: process.platform === 'win32' });
  const avatarDir = 'ui/desktop/src/assets/agent-avatars';
  await copy(path.join(repoRoot, avatarDir), path.join(destination, avatarDir));
  const harness = path.join(runtime, 'harness');
  const harnessEntries = await copyHarnessSources(harness, path.join(destination, 'runtime/harness'));
  if (process.platform === 'win32') {
    await fs.copyFile(path.join(harness, 'WorkspaceLabelAccess.cs'), path.join(destination, 'runtime/harness/WorkspaceLabelAccess.cs'));
  }
  const requireDesktop = createRequire(path.join(repoRoot, 'ui/desktop/package.json'));
  const { init, parse } = requireDesktop('es-module-lexer');
  const typescript = requireDesktop('typescript');
  await init;
  const roots = new Set();
  roots.add('@playwright/mcp');
  for (const entry of harnessEntries.filter(entry => entry.isFile() && entry.name.endsWith('.mjs'))) {
    const source = await fs.readFile(path.join(harness, entry.name), 'utf8');
    for (const name of commonJsImports(source, typescript)) roots.add(name);
    const [imports] = parse(source);
    for (const specifier of imports.map(item => item.n).filter(Boolean)) {
      if (!specifier.startsWith('.') && !specifier.startsWith('node:')) {
        roots.add(specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]);
      }
    }
  }
  // Adapters also import official modules by relative path (schedule and WAV
  // validation, for example). These are part of the shipped runtime too.
  for (const entry of (await fs.readdir(runtime, { withFileTypes: true })).filter(entry => entry.isFile() && entry.name.endsWith('.mjs'))) {
    const source = await fs.readFile(path.join(runtime, entry.name), 'utf8');
    for (const name of commonJsImports(source, typescript)) {
      if (!uiRuntimeDependencies.some(([dependency]) => dependency === name)) roots.add(name);
    }
    const [imports] = parse(source);
    for (const specifier of imports.map(item => item.n).filter(name => name?.startsWith('.'))) {
      const resolved = path.resolve(runtime, specifier);
      const modules = path.join(harness, 'node_modules') + path.sep;
      if (!resolved.startsWith(modules)) continue;
      const parts = resolved.slice(modules.length).split(path.sep);
      roots.add(parts[0].startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]);
    }
  }
  const { profileEntries } = await import(pathToFileURL(path.join(harness, 'profile.mjs')));
  for (const name of profilePackageNames(profileEntries(destination, destination, destination), path.join(harness, 'node_modules'))) roots.add(name);
  const adapterDependencies = Object.keys(JSON.parse(await fs.readFile(path.join(runtime, 'package.json'), 'utf8')).dependencies ?? {});
  for (const directory of new Set([...dependencyClosure(roots, harness), ...dependencyClosure(adapterDependencies, runtime)])) {
    const target = await copyRuntimeDependency(runtime, directory, destination);
    if (process.platform === 'darwin' && JSON.parse(await fs.readFile(path.join(target, 'package.json'), 'utf8')).name === 'node-pty') {
      // Harness runs under standalone Node, separately from Electron's PTY.
      // Repair only the staged helper's execute bit before hashing/signing.
      const { preparePty } = require('../ui/desktop/scripts/macos-package.cjs');
      preparePty(path.dirname(path.dirname(target)), process.arch);
    }
  }
  if (process.platform === 'win32') {
    await copy(path.join(runtime, 'tools/provenance.json'), path.join(destination, 'runtime/tools/provenance.json'));
    for (const binary of ['codebuddy-tools.exe', 'qwen-computer-use.exe']) {
      await copy(path.join(runtime, 'tools/bin', binary), path.join(destination, 'runtime/tools/bin', binary));
    }
    await stageWindowsToolRuntime(runtime, destination);
    await require('./windows-office-runtime.cjs').stageOfficeRuntime(destination);
  } else {
    const { macArtifactFiles } = require('../runtime/builtin-artifacts.mjs');
    for (const file of Object.values(macArtifactFiles))
      await copy(path.join(toolsDirectory, 'bin', file), path.join(destination, 'runtime/tools/bin', file));
    for (const file of ['artifacts.json', 'licenses'])
      await copy(path.join(toolsDirectory, file), path.join(destination, 'runtime/tools', file));
    await copy(path.join(toolsDirectory, options.toolsDirectory ? 'provenance.json' : 'provenance.macos.json'), path.join(destination, 'runtime/tools/provenance.json'));
  }
  await copy(path.join(repoRoot, 'ui/sdk/dist/generated/zod.gen.js'), path.join(destination, 'ui/sdk/dist/generated/zod.gen.js'));
  await fs.writeFile(path.join(destination, 'ui/sdk/package.json'), '{"type":"module"}\n');
  await copyUiRuntimeDependencies(repoRoot, destination);
  await copy(path.join(repoRoot, 'ui/desktop/package.json'), path.join(destination, 'ui/desktop/package.json'));
  const files = [];
  async function record(dir) {
    for (const entry of (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await record(full);
      else files.push({ path: path.relative(destination, full).replaceAll('\\', '/'), sha256: crypto.createHash('sha256').update(await fs.readFile(full)).digest('hex') });
    }
  }
  await record(destination);
  const sourceDigest = crypto.createHash('sha256').update(JSON.stringify(files)).digest('hex');
  await fs.writeFile(path.join(destination, 'manifest.json'), JSON.stringify({ schemaVersion: 1, engine: 'deepseek-harness', nodeVersion: process.versions.node, createdAt: new Date().toISOString(), sourceDigest, runtimeDependencies: [...roots].sort(), adapterDependencies, files }, null, 2));
  return { destination, sourceDigest, files: files.length };
}
module.exports = { includeRuntimeAsset, includeDependencyFile, stageHarness, distributionTarget, assertOfficeTarget, copyRuntimeSources, copyHarnessSources, copyRuntimeDependency, includeHarnessFile, stageWindowsToolRuntime, copyUiRuntimeDependencies };
if (require.main === module) {
  stageHarness(path.resolve(__dirname, '..'), path.resolve(process.argv[2])).then(result => console.log(JSON.stringify(result))).catch(error => { console.error(error); process.exitCode = 1; });
}
