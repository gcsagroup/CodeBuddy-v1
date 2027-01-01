const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dependencyClosure, commonJsImports, profilePackageNames } = require('./harness-dependencies.cjs');
const { copyRuntimeDependency } = require('./stage-harness-distribution.cjs');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');

test('explicit Host plugins are packaged when import resolution follows a worktree node_modules junction', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-profile-deps-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const modules = path.join(root, 'shared/node_modules');
  const plugin = path.join(modules, '@fixture/goal');
  fs.mkdirSync(path.join(plugin, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(plugin, 'package.json'), JSON.stringify({ name: '@fixture/goal' }));
  const pluginEntry = path.join(plugin, 'lib/index.js');
  fs.writeFileSync(pluginEntry, 'export default {};');
  const worktree = path.join(root, 'worktree');
  fs.mkdirSync(worktree);
  fs.symlinkSync(modules, path.join(worktree, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  const localEntry = path.join(worktree, 'instructions.mjs');
  fs.writeFileSync(localEntry, 'export default {};');
  const entries = [pluginEntry, localEntry].map(file => ({ name: pathToFileURL(file).href }));
  assert.deepEqual([...profilePackageNames(entries, path.join(worktree, 'node_modules'))], ['@fixture/goal']);
});

test('captures CommonJS adapter imports without treating comments as dependencies', () => {
  const typescript = createRequire(path.resolve(__dirname, '../ui/desktop/package.json'))('typescript');
  const source = '// require("unused")\nconst ip = require("ipaddr.js"); const os = require("node:os"); const text = \'require("not-code")\';';
  assert.deepEqual([...commonJsImports(source, typescript)], ['ipaddr.js']);
  assert.throws(() => commonJsImports('require(computedName)', typescript), /Dynamic require/);
});

test('runtime closure preserves nested versions, peers and optional availability without CLI/dev dependencies', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-deps-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pkg = (directory, manifest) => {
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify(manifest));
    return directory;
  };
  const a = pkg(path.join(root, 'node_modules/a'), { dependencies: { shared: '1', b: '1' }, optionalDependencies: { missing: '1' }, peerDependencies: { peer: '1' }, devDependencies: { cli: '1' } });
  const shared = pkg(path.join(root, 'node_modules/shared'), { version: '1' });
  const b = pkg(path.join(root, 'node_modules/b'), { dependencies: { shared: '2', a: '1' } });
  const nested = pkg(path.join(b, 'node_modules/shared'), { version: '2' });
  const peer = pkg(path.join(root, 'node_modules/peer'), {});
  pkg(path.join(root, 'node_modules/cli'), {});
  assert.deepEqual(new Set(dependencyClosure(['a'], root)), new Set([a, shared, b, nested, peer]));
  pkg(path.join(root, 'node_modules/broken'), { dependencies: { required: '1' } });
  assert.throws(() => dependencyClosure(['broken'], root), /Missing runtime dependency required/);
});

test('Windows stages working HTML conversion without the pinned DOM parser test corpus', { skip: process.platform !== 'win32' }, async t => {
  const runtime = path.resolve(__dirname, '../runtime');
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-domino-stage-'));
  t.after(() => fs.rmSync(stage, { recursive: true, force: true }));
  for (const dependency of dependencyClosure(['turndown'], path.join(runtime, 'harness'))) {
    await copyRuntimeDependency(runtime, dependency, stage);
  }
  const staged = createRequire(path.join(stage, 'runtime/harness/package.json'));
  const domino = path.dirname(staged.resolve('@mixmark-io/domino/package.json'));
  assert.ok(domino.startsWith(stage + path.sep));
  assert.ok(staged.resolve('turndown').startsWith(stage + path.sep));
  const html = '<h2>History</h2><p>Save <strong>A &amp; B</strong> and <a href=/next>continue</a>.</p>';
  const Turndown = staged('turndown');
  assert.equal(new Turndown({ headingStyle: 'atx' }).turndown(html), '## History\n\nSave **A & B** and [continue](/next).');
  assert.equal(staged('@mixmark-io/domino').createDocument(html).querySelector('strong').textContent, 'A & B');
  assert.deepEqual(fs.readFileSync(path.join(domino, 'LICENSE')),
    fs.readFileSync(path.join(runtime, 'harness/node_modules/@mixmark-io/domino/LICENSE')));
  assert.equal(fs.existsSync(path.join(domino, 'test')), false);
});

test('Windows staging preserves schema entry points, licenses and unaudited tests without TypeScript declarations', { skip: process.platform !== 'win32' }, async t => {
  const runtime = path.resolve(__dirname, '../runtime');
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-declarations-stage-'));
  t.after(() => fs.rmSync(stage, { recursive: true, force: true }));
  for (const dependency of dependencyClosure(['typebox', 'zod'], path.join(runtime, 'harness'))) {
    await copyRuntimeDependency(runtime, dependency, stage);
  }
  const staged = createRequire(path.join(stage, 'runtime/harness/package.json'));
  const typebox = await import(pathToFileURL(staged.resolve('typebox')).href);
  assert.equal(typebox.Object({ value: typebox.String() }).properties.value.type, 'string');
  assert.deepEqual(staged('zod').z.object({ value: staged('zod').z.string() }).parse({ value: 'text' }), { value: 'text' });
  const modules = path.join(stage, 'runtime/harness/node_modules');
  for (const [name, declaration, license] of [
    ['typebox', 'build/index.d.mts', 'license'],
    ['zod', 'index.d.cts', 'LICENSE'],
  ]) {
    const source = path.join(runtime, 'harness/node_modules', name);
    assert.ok(fs.statSync(path.join(source, declaration)).isFile());
    assert.ok(staged.resolve(name).startsWith(modules + path.sep));
    assert.equal(fs.existsSync(path.join(modules, name, declaration)), false);
    assert.deepEqual(fs.readFileSync(path.join(modules, name, license)), fs.readFileSync(path.join(source, license)));
  }

  const source = path.join(stage, 'fixture');
  const updated = path.join(source, 'harness/node_modules/@mixmark-io/domino');
  fs.mkdirSync(path.join(updated, 'test'), { recursive: true });
  fs.writeFileSync(path.join(updated, 'package.json'), JSON.stringify({ name: '@mixmark-io/domino', version: '99.0.0' }));
  for (const file of ['entry.mts', 'entry.cts', 'test/required.cjs']) fs.writeFileSync(path.join(updated, file), '');
  const packaged = await copyRuntimeDependency(source, updated, path.join(stage, 'next'));
  for (const file of ['entry.mts', 'entry.cts', 'test/required.cjs']) assert.ok(fs.statSync(path.join(packaged, file)).isFile());
});
