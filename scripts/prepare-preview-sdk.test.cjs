const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { prepareSdk } = require('./prepare-preview-sdk.cjs');

test('incremental preview checks inputs, emitted bytes and recovery after failed compilation', async t => {
  const sdk = await fs.mkdtemp(path.join(os.tmpdir(), 'codebuddy-preview-sdk-'));
  t.after(() => fs.rm(sdk, { recursive: true, force: true }));
  const tsc = require.resolve('typescript/bin/tsc', { paths: [path.join(__dirname, '../ui/sdk')] });
  const build = () => prepareSdk(tsc, sdk);
  await fs.writeFile(path.join(sdk, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { strict: true, skipLibCheck: true, outDir: 'dist', declaration: true, declarationMap: true }, include: ['*.ts'],
  }));
  const source = path.join(sdk, 'index.ts');
  const js = path.join(sdk, 'dist/index.js'), decl = path.join(sdk, 'dist/index.d.ts');
  const map = decl + '.map';
  await fs.writeFile(source, 'export const value: number = 17;');
  assert.equal(await build(), 0);
  const emitted = await Promise.all([js, decl, map].map(file => fs.readFile(file, 'utf8')));
  const receipt = path.join(sdk, '.preview-cache/outputs.json');
  assert.equal(Object.keys(JSON.parse(await fs.readFile(receipt)).outputs).length, 3);
  const mtime = (await fs.stat(js)).mtimeMs;
  assert.equal(await build(), 0);
  assert.equal((await fs.stat(js)).mtimeMs, mtime);
  await fs.unlink(js);
  await fs.writeFile(decl, 'corrupt');
  await fs.writeFile(map, 'corrupt');
  assert.equal(await build(), 0);
  assert.deepEqual(await Promise.all([js, decl, map].map(file => fs.readFile(file, 'utf8'))), emitted);
  await fs.writeFile(source, 'export const value: number = "invalid";');
  assert.notEqual(await build(), 0);
  await assert.rejects(fs.access(receipt), { code: 'ENOENT' });
  await fs.writeFile(source, 'export const value: number = 23;');
  await fs.writeFile(path.join(sdk, 'new.ts'), 'export const extra = true;');
  assert.equal(await build(), 0);
  assert.match(await fs.readFile(js, 'utf8'), /23/);
  assert.match(await fs.readFile(path.join(sdk, 'dist/new.js'), 'utf8'), /true/);
  await fs.writeFile(path.join(sdk, '.preview-cache/program.tsbuildinfo'), 'interrupted');
  assert.equal(await build(), 0);
  assert.equal(Object.keys(JSON.parse(await fs.readFile(receipt)).outputs).length, 6);
  const interrupted = path.join(sdk, 'interrupted.cjs');
  await fs.writeFile(interrupted, [
    "require('node:fs').writeFileSync('dist/index.js', 'partial emit');",
    "process.kill(process.pid, 'SIGTERM');",
  ].join('\n'));
  assert.notEqual(await prepareSdk(interrupted, sdk), 0);
  await assert.rejects(fs.access(receipt), { code: 'ENOENT' });
  assert.equal(await build(), 0);
  assert.match(await fs.readFile(js, 'utf8'), /23/);
});
