import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../store.mjs';
import { RuntimeSettings } from '../settings.mjs';
import { CodeProRuns } from '../codepro.mjs';
import { CodeProReviews } from '../codepro-review.mjs';
import { createCompatServer } from '../server.mjs';
import { acquireProfileLock } from '../profile-lock.mjs';
const run = promisify(execFile);

test('saved title recovery does not gate readiness and shutdown still drains its owner', { timeout: 10000 }, async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'codebuddy-startup-titles-'));
  const store = await openStore(directory);
  await store.update(state => state.sessions.push({ id: 'old', title: '新对话', messageCount: 2 }));
  const lookup = Promise.withResolvers();
  let nativeClosed = false;
  const app = await createCompatServer({ dataDir: directory, secret: 'isolated-title-startup', driver: {
    listSessions: () => lookup.promise,
    async close() { nativeClosed = true; },
  } });
  t.after(async () => { lookup.resolve([]); await app.close(); await rm(directory, { recursive: true, force: true }); });
  assert.match(await app.listen(), /^http:/);
  const closing = app.close();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(nativeClosed, false, 'Native owner stays alive while admitted title inspection settles');
  lookup.resolve([{ sessionId: 'old', projections: { values: { title: 'Recovered title' } } }]);
  await closing;
  assert.equal(nativeClosed, true);
  assert.equal((await openStore(directory)).readSession('old').title, '新对话', 'Shutdown cancels pending title changes');
});

test('first screen follows saved connections before native schedules are ready', async t => {
  for (const saved of [false, true]) {
    const dataDir = await mkdtemp(path.join(tmpdir(), 'codebuddy-startup-profile-'));
    t.after(() => rm(dataDir, { recursive: true, force: true }));
    if (saved) {
      const store = await openStore(dataDir);
      await store.update(state => {
        state.providers.push({ id: 'offline', displayName: 'Local', enabled: false, models: [] });
      });
    }
    const events = [];
    const app = await createCompatServer({
      dataDir, secret: 'isolated-profile-startup',
      onProfileReady: value => events.push(value),
      driver: { async startNativeSchedules() { events.push('schedules'); }, async close() {} },
    });
    try {
      assert.deepEqual(events, [saved, 'schedules']);
    } finally {
      await app.close();
    }
  }
});

test('a damaged profile fails startup and releases its lease after runtime loading', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'codebuddy-startup-invalid-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  await writeFile(path.join(dataDir, 'state.json'), 'truncated');
  let runtimeLoaded = false;
  await assert.rejects(createCompatServer({ dataDir, secret: 'isolated-startup-test',
    onProfileReady() { assert.fail('A damaged profile must never be reported as empty'); },
    onRuntimeLoaded() {
    runtimeLoaded = true;
  } }), SyntaxError);
  assert.equal(runtimeLoaded, true);
  const lease = await acquireProfileLock(dataDir);
  lease.close();
});

test('desktop migration initializes missing settings in one durable write and preserves custom data', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'codebuddy-desktop-migration-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { default: defaultModel } = await import('./fixtures/legacy-models.json', { with: { type: 'json' } });
  const source = (await openStore(dir, { defaultModel })).read();
  const custom = { ...source.providers[0], id: 'custom_local_test' };
  source.providers.push(custom);
  source.defaults = { providerId: custom.id, modelId: custom.models[0] };
  source.extensions.push({ configKey: 'developer', enabled: false });
  source.sessions.push({ id: 'archive', updates: [{ text: 'x'.repeat(1100000) }] });
  await writeFile(path.join(dir, 'state.json'), JSON.stringify(source));
  let writes = 0;
  const boot = async () => {
    const store = await openStore(dir, {
      desktopBoot: true, prepareExtensions: RuntimeSettings.ensureBuiltinExtensions,
      replaceFile: async (from, to) => { await rename(from, to); writes++; },
    });
    await new RuntimeSettings(store).initialize();
    await new CodeProRuns(store).initialize();
    await new CodeProReviews(store, {}).initialize();
    return store;
  };
  await boot();
  assert.equal(writes, 1);
  const restored = (await boot()).read();
  assert.equal(writes, 1);
  assert.deepEqual(restored.providers, [custom]);
  assert.deepEqual(restored.defaults, source.defaults);
  assert.deepEqual(restored.sessions, source.sessions);
  assert.deepEqual(restored.extensions.filter(x => x.configKey === 'developer'), source.extensions);
  assert.ok(restored.extensions.some(x => x.configKey === 'git'));
});

test('restarting a healthy profile does not rewrite history; interrupted reviews still recover once', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'codebuddy-startup-recovery-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let writes = 0;
  const boot = async () => {
    const store = await openStore(directory, { replaceFile: async (from, to) => {
      await rename(from, to);
      writes++;
    } });
    await new RuntimeSettings(store).initialize();
    await new CodeProRuns(store).initialize();
    await new CodeProReviews(store, {}).initialize();
    return store;
  };
  const initial = await boot();
  await initial.update(state => {
    state.sessions.push({ id: 'existing', title: 'Saved conversation' });
    state.reviews.records.previous = { result: { status: 'running', revision: 1 } };
  });
  writes = 0;
  const recovered = await boot();
  assert.equal(writes, 1);
  assert.equal(recovered.read(['reviews']).reviews.records.previous.result.status, 'interrupted');
  writes = 0;
  const clean = await boot();
  assert.equal(writes, 0);
  assert.equal(clean.readSession('existing').title, 'Saved conversation');
  assert.equal(clean.read(['reviews']).reviews.records.previous.result.revision, 2);
});

test('the real server import graph can boot its lazily loaded native driver', { timeout: 15000 }, async () => {
  const script = `
    await import('./runtime/server.mjs');
    const { createHarnessDriver } = await import('./runtime/harness/index.mjs');
    const { mkdtemp } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dataDir = await mkdtemp(join(tmpdir(), 'codebuddy-server-contract-'));
    const driver = await createHarnessDriver({ dataDir });
    await driver.close();
    console.log('SERVER_NATIVE_BOOT_OK');
  `;
  const { stdout } = await run(process.execPath, ['--input-type=module', '-e', script], {
    cwd: new URL('../../', import.meta.url), timeout: 12000,
  });
  assert.match(stdout, /SERVER_NATIVE_BOOT_OK/);
});

test('failed recovery releases its lease and permits a complete native server restart', { timeout: 20000 }, async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'codebuddy-startup-native-cleanup-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const journal = path.join(dataDir, 'transcript-journal');
  await mkdir(journal);
  const broken = path.join(journal, `${'a'.repeat(64)}.ndjson`);
  await writeFile(broken, 'broken committed journal record\n');
  await assert.rejects(createCompatServer({ dataDir, secret: 'isolated-native-startup-cleanup' }), SyntaxError);
  const lease = await acquireProfileLock(dataDir);
  lease.close();
  await rm(broken);
  const app = await createCompatServer({ dataDir, secret: 'isolated-native-startup-cleanup' });
  try {
    const url = await app.listen();
    assert.match(url, /^http:/);
  } finally { await app.close(); }
});


test('startup leaves product recipe parsers unloaded until first use', async () => {
  const script = `
    const { createRequire } = await import('node:module');
    const { default: assert } = await import('node:assert/strict');
    const runtimeRequire = createRequire(new URL('./runtime/recipe-execution.mjs', import.meta.url));
    const desktopRequire = createRequire(new URL('./ui/desktop/package.json', import.meta.url));
    await import('./runtime/compat.mjs');
    assert.equal(runtimeRequire.cache[runtimeRequire.resolve('nunjucks')], undefined);
    assert.equal(desktopRequire.cache[desktopRequire.resolve('yaml')], undefined);
    const { renderRecipeTemplate } = await import('./runtime/recipe-execution.mjs');
    assert.equal(renderRecipeTemplate('Hello {{name | upper}}', { name: 'world' }), 'Hello WORLD');
    assert.throws(() => renderRecipeTemplate('{{name.constructor}}', { name: 'world' }));
    assert.ok(runtimeRequire.cache[runtimeRequire.resolve('nunjucks')]);
    console.log('LAZY_RECIPE_PARSERS_OK');
  `;
  const { stdout } = await run(process.execPath, ['--input-type=module', '-e', script], {
    cwd: new URL('../../', import.meta.url), timeout: 12000,
  });
  assert.match(stdout, /LAZY_RECIPE_PARSERS_OK/);
});
