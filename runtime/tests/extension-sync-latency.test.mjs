import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../store.mjs';
import { RuntimeSettings } from '../settings.mjs';

test('desktop extension reconciliation skips unchanged writes and preserves transcript identity', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'codebuddy-extension-sync-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const timings = [];
  const store = await openStore(directory, { onTiming: event => timings.push(event) });
  const history = { id: 'history', updates: [{ content: { type: 'text', text: 'saved receipt '.repeat(100_000) } }] };
  await store.insertSession(() => history);
  const version = store.sessionVersion('history');
  let changes = 0;
  const settings = new RuntimeSettings(store, { changed: () => changes++ });
  const extension = { type: 'builtin', name: 'developer', description: 'Official tools' };
  timings.length = 0;
  await settings.saveExtension({ extension, enabled: true });
  await settings.saveExtension({ extension, enabled: true });
  await settings.saveExtension({ extension, enabled: true });
  assert.deepEqual(timings.filter(item => item.operation === 'commit').map(item => [item.roots, item.committed]), [
    [['extensions', 'retiredExtensions'], true],
    [['extensions', 'retiredExtensions'], false],
    [['extensions', 'retiredExtensions'], false],
  ]);
  assert.equal(store.sessionVersion('history'), version);
  assert.equal(changes, 1);
  await settings.saveExtension({ extension, enabled: false });
  assert.equal(changes, 2);
  assert.equal(store.read(['extensions']).extensions[0].enabled, false);
  assert.deepEqual((await openStore(directory)).readSession('history'), history);
});
