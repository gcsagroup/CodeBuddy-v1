const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { copyRuntimeSources, includeRuntimeAsset, includeDependencyFile } = require('./stage-harness-distribution.cjs');

test('drop regenerated Python caches and development files, never bytecode-only modules or JS entry points', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codebuddy-runtime-filter-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const cache = path.join(dir, '__pycache__', 'model.cpython-312.opt-1.pyc');
  await fs.mkdir(path.dirname(cache));
  await fs.writeFile(cache, 'cache');
  assert.equal(await includeRuntimeAsset(cache), true);
  await fs.writeFile(path.join(dir, 'model.py'), 'print(1)');
  assert.equal(await includeRuntimeAsset(cache), false);
  assert.equal(await includeRuntimeAsset(path.join(dir, 'model.pyc')), true);
  assert.equal(await includeRuntimeAsset(path.join(dir, 'model.py')), true);
  const sdk = path.join(dir, 'openai');
  await fs.mkdir(sdk);
  const keep = relative => includeDependencyFile(sdk, path.join(sdk, relative));
  assert.equal(keep('src/index.ts'), true);
  await fs.writeFile(path.join(sdk, 'index.js'), 'exports.ready = true');
  assert.equal(keep('src/index.ts'), false);
  for (const file of ['index.js', 'index.mjs', 'LICENSE', 'native.node', 'src/only.ts']) assert.equal(keep(file), true);
  for (const file of ['index.d.mts', 'index.d.cts', 'index.d.ts']) assert.equal(keep(file), process.platform !== 'win32');
  assert.equal(keep('index.js.map'), false);
  const zod = path.join(dir, 'zod');
  assert.equal(includeDependencyFile(zod, path.join(zod, 'src/v4/core/tests/a.test.ts')), false);
  assert.equal(includeDependencyFile(zod, path.join(zod, 'src/v4/core/index.ts')), true);
});
const { preparePowerShellFixture } = require('../runtime/tests/fixtures/powershell-payload.cjs');

test('staged turn estimator loads with its vendored modules and license', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codebuddy-estimator-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = path.join(root, 'runtime');
  const target = path.join(root, 'out');
  await preparePowerShellFixture(source);
  for (const file of ['package.json', 'turn-estimate.mjs', 'vendor/dsh-progress']) {
    await fs.cp(path.join(__dirname, '../runtime', file), path.join(source, file), { recursive: true });
  }
  await copyRuntimeSources(source, target);
  await fs.access(path.join(target, 'vendor/dsh-progress/LICENSE'));
  const url = require('node:url').pathToFileURL(path.join(target, 'turn-estimate.mjs'));
  assert.equal(typeof (await import(url.href)).turnEstimate, 'function');
});

test('runtime staging excludes legacy distribution credentials while retaining runtime sources', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codebuddy-no-shared-key-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = path.join(root, 'source');
  const target = path.join(root, 'target');
  await preparePowerShellFixture(source);
  await fs.mkdir(path.join(source, 'assets'), { recursive: true });
  await fs.writeFile(path.join(source, 'distribution-credentials.json'), '{"apiKey":"fixture-never-ship"}');
  await fs.writeFile(path.join(source, 'default-model.json'), '{"providerId":"custom_lan"}');
  await fs.writeFile(path.join(source, 'server.mjs'), 'export const fixture = true;');
  await fs.writeFile(path.join(source, 'assets', 'fixture.txt'), 'asset');
  await copyRuntimeSources(source, target);
  await assert.rejects(fs.access(path.join(target, 'distribution-credentials.json')), { code: 'ENOENT' });
  for (const file of ['default-model.json', 'server.mjs', 'assets/fixture.txt']) {
    assert.deepEqual(await fs.readFile(path.join(target, file)), await fs.readFile(path.join(source, file)));
  }
});

test('Serena staging requires the native payload and its pinned provenance', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codebuddy-serena-stage-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = path.join(root, 'source');
  const assets = path.join(source, 'assets');
  const payload = path.join(assets, 'serena');
  await preparePowerShellFixture(source);
  const provenance = { source: 'https://github.com/oraios/serena', revision: 'pinned-fixture', packageVersion: '1.7.1.dev0', license: 'MIT', python: '3.12', platform: process.platform === 'win32' ? 'darwin' : 'win32', arch: 'x64' };
  await fs.mkdir(assets, { recursive: true });
  await fs.writeFile(path.join(assets, 'serena-runtime.json'), JSON.stringify(provenance));
  await assert.rejects(copyRuntimeSources(source, path.join(root, 'missing')), /Serena payload is missing/);
  await fs.mkdir(path.join(payload, 'serena'), { recursive: true });
  await fs.writeFile(path.join(payload, 'serena/cli.py'), '# isolated payload');
  await assert.rejects(copyRuntimeSources(source, path.join(root, 'wrong-platform')), /does not match/);
  const native = { ...provenance, platform: process.platform, arch: process.arch };
  await fs.writeFile(path.join(payload, '.codebuddy-runtime.json'), JSON.stringify({ ...native, revision: 'unapproved' }));
  await assert.rejects(copyRuntimeSources(source, path.join(root, 'wrong-revision')), /provenance mismatch: revision/);
  await fs.writeFile(path.join(payload, '.codebuddy-runtime.json'), JSON.stringify(native));
  const target = path.join(root, 'native');
  await copyRuntimeSources(source, target);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(target, 'assets/serena-runtime.json'), 'utf8')), native);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(assets, 'serena-runtime.json'), 'utf8')), provenance,
    'Building on another host must not rewrite shared source provenance');
});

test('code-navigation staging refuses a missing or substituted language server', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codebuddy-pyright-stage-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = path.join(root, 'source');
  const assets = path.join(source, 'assets');
  const payload = path.join(assets, 'pyright');
  await preparePowerShellFixture(source);
  const expected = { name: 'pyright', version: '1.1.403', license: 'MIT', url: 'https://registry.npmjs.org/fixture', integrity: 'fixture-digest' };
  await fs.mkdir(assets, { recursive: true });
  await fs.writeFile(path.join(assets, 'pyright-runtime.json'), JSON.stringify(expected));
  await assert.rejects(copyRuntimeSources(source, path.join(root, 'missing')), /Pyright payload is missing/);
  await fs.mkdir(path.join(payload, 'dist'), { recursive: true });
  await fs.writeFile(path.join(payload, 'dist/pyright-langserver.js'), '// fixture');
  await fs.writeFile(path.join(payload, '.codebuddy-runtime.json'), JSON.stringify({ ...expected, version: 'other' }));
  await assert.rejects(copyRuntimeSources(source, path.join(root, 'wrong')), /provenance mismatch: version/);
  await fs.writeFile(path.join(payload, '.codebuddy-runtime.json'), JSON.stringify(expected));
  await copyRuntimeSources(source, path.join(root, 'valid'));
  assert.equal(await fs.readFile(path.join(root, 'valid/assets/pyright/dist/pyright-langserver.js'), 'utf8'), '// fixture');
});

test('present null payload metadata is invalid for every language-service payload and never downloads', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codebuddy-null-payload-stage-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const network = t.mock.method(globalThis, 'fetch', () => { throw Error('Staging never downloads payloads'); });
  for (const [file, label] of [['pyright-runtime.json', 'Pyright'], ['serena-runtime.json', 'Serena'], ['typescript-runtime.json', 'TypeScript']]) {
    const source = path.join(root, label), assets = path.join(source, 'assets');
    await preparePowerShellFixture(source);
    await fs.mkdir(assets, { recursive: true });
    await fs.writeFile(path.join(assets, file), 'null');
    await assert.rejects(copyRuntimeSources(source, path.join(root, label + '-out')), undefined, `${label} metadata null cannot mean absent`);
    assert.equal(network.mock.callCount(), 0);
  }
});

test('TypeScript staging requires the complete pinned pair and never prepares a metadata-only payload', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codebuddy-typescript-stage-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = path.join(root, 'source'), assets = path.join(source, 'assets');
  const payload = path.join(assets, 'typescript');
  await preparePowerShellFixture(source);
  const expected = require('../runtime/assets/typescript-runtime.json');
  const network = t.mock.method(globalThis, 'fetch', () => { throw Error('Staging never downloads payloads'); });
  await fs.mkdir(assets, { recursive: true });
  await fs.writeFile(path.join(assets, 'typescript-runtime.json'), JSON.stringify(expected));
  await assert.rejects(copyRuntimeSources(source, path.join(root, 'missing')), /TypeScript.*prepare-typescript-runtime/);
  for (const item of expected.packages) {
    const directory = path.join(payload, 'node_modules', item.name);
    await fs.mkdir(path.join(directory, 'lib'), { recursive: true });
    await fs.writeFile(path.join(directory, 'package.json'), JSON.stringify({ name: item.name, version: item.version, license: item.license }));
    await fs.writeFile(path.join(directory, item.licenseFile), 'Isolated fixture license placeholder');
    const entries = item.name === 'typescript-language-server' ? ['cli.mjs']
      : ['tsserver.js', '_tsserver.js', 'typescript.js', 'typingsInstaller.js', '_typingsInstaller.js'];
    for (const entry of entries) await fs.writeFile(path.join(directory, 'lib', entry), '// fixture, never executed');
  }
  const marker = path.join(payload, '.codebuddy-runtime.json');
  await fs.writeFile(marker, JSON.stringify({ packages: expected.packages.map(item => ({ ...item, integrity: 'unapproved' })) }));
  await assert.rejects(copyRuntimeSources(source, path.join(root, 'wrong-provenance')), /TypeScript.*provenance mismatch/);
  await fs.writeFile(marker, JSON.stringify(expected));
  for (const [name, field, value] of [
    ['typescript-language-server', 'version', 'unapproved'], ['typescript', 'license', 'unapproved'],
  ]) {
    const file = path.join(payload, 'node_modules', name, 'package.json');
    const original = await fs.readFile(file, 'utf8');
    await fs.writeFile(file, JSON.stringify({ ...JSON.parse(original), [field]: value }));
    await assert.rejects(copyRuntimeSources(source, path.join(root, name)), /package identity mismatch/);
    await fs.writeFile(file, original);
  }
  for (const entry of ['typescript/lib/_tsserver.js', 'typescript-language-server/lib/cli.mjs', 'typescript/LICENSE.txt']) {
    const file = path.join(payload, 'node_modules', entry), original = await fs.readFile(file);
    await fs.unlink(file);
    await assert.rejects(copyRuntimeSources(source, path.join(root, 'missing-entry')), error => error.message.includes(path.basename(entry)));
    await fs.writeFile(file, original);
  }
  const server = path.join(payload, 'node_modules/typescript-language-server'), outside = path.join(root, 'outside-server');
  await fs.rename(server, outside);
  await fs.symlink(outside, server, 'junction');
  await assert.rejects(copyRuntimeSources(source, path.join(root, 'outside-entry')), /outside the prepared directory/);
  await fs.unlink(server);
  await fs.rename(outside, server);
  const target = path.join(root, 'valid');
  await copyRuntimeSources(source, target);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(target, 'assets/typescript/.codebuddy-runtime.json'), 'utf8')), expected);
  for (const entry of ['typescript/lib/tsserver.js', 'typescript-language-server/lib/cli.mjs'])
    assert.equal(await fs.readFile(path.join(target, 'assets/typescript/node_modules', entry), 'utf8'), '// fixture, never executed');
  assert.equal(network.mock.callCount(), 0);
});

test('Windows staging fails without pinned PowerShell and preserves the validated payload', { skip: process.platform !== 'win32' }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codebuddy-pwsh-stage-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = path.join(root, 'source'), target = path.join(root, 'target');
  await fs.mkdir(source);
  await assert.rejects(copyRuntimeSources(source, target), /pinned Windows PowerShell runtime is not ready/);
  await preparePowerShellFixture(source);
  await copyRuntimeSources(source, target);
  for (const file of ['assets/powershell-runtime.json', 'assets/powershell/.codebuddy-runtime.json', 'assets/powershell/pwsh.exe'])
    assert.deepEqual(await fs.readFile(path.join(source, file)), await fs.readFile(path.join(target, file)));
  await fs.writeFile(path.join(source, 'assets/powershell/pwsh.exe'), 'changed');
  await assert.rejects(copyRuntimeSources(source, path.join(root, 'damaged')), /hash mismatch/);
});

test('Windows cold start bundles shared schema entry points without changing validation or package identity', {
  skip: process.platform !== 'win32',
}, async t => {
  const { copyRuntimeDependency } = require('./stage-harness-distribution.cjs');
  const { pathToFileURL } = require('node:url');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cb-schema-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const runtime = path.resolve(__dirname, '../runtime');
  const source = name => path.join(runtime, 'harness/node_modules', name);
  const load = (root, name) => import(pathToFileURL(path.join(root, name)));
  const typebox = await copyRuntimeDependency(runtime, source('typebox'), dir);
  const zod = await copyRuntimeDependency(runtime, source('zod'), dir);
  for (const [name, target] of [['typebox', typebox], ['zod', zod]]) {
    const manifest = await fs.readFile(path.join(target, 'package.json'), 'utf8');
    assert.equal(manifest, await fs.readFile(path.join(source(name), 'package.json'), 'utf8'));
    for (const entry of Object.values(JSON.parse(manifest).exports)) {
      if (!entry.import || entry.import.includes('*')) continue;
      const packaged = await load(target, entry.import);
      const original = await load(source(name), entry.import);
      assert.deepEqual(Object.keys(packaged), Object.keys(original), entry.import);
    }
  }
  const staged = await fs.readdir(typebox, { recursive: true });
  assert.ok(staged.filter(file => file.endsWith('.mjs')).length < 100,
    'the bundled package should not reinstall hundreds of private modules');
  const { Type } = await load(typebox, 'build/index.mjs');
  const { Compile } = await load(typebox, 'build/compile/index.mjs');
  const validator = Compile(Type.Object({ id: Type.String() }));
  assert.equal(validator.Check({ id: 'ok' }), true);
  assert.equal(validator.Check({ id: 1 }), false);
  const { z } = await load(zod, 'index.js');
  assert.equal(z.ZodString, (await load(zod, 'v4/index.js')).ZodString);
  assert.equal(z.string().safeParse(1).success, false);
  assert.equal(require(path.join(zod, 'index.cjs')).z.string().parse('ok'), 'ok');
});
