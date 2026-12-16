import assert from 'node:assert/strict';
import test from 'node:test';
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { protectSecret, revealSecret, withoutCredentialPrompts } from '../secrets.mjs';
import { Compat } from '../compat.mjs';
import { RuntimeSettings } from '../settings.mjs';
import { ModelInventory } from '../model-inventory.mjs';

// Keep real artifact verification and IPC framing, but never prompt for the
// user's password or open the production keychain item in this test.
test('macOS upgrade with protected providers and MCP entries', { skip: process.platform !== 'darwin' }, async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw Error('Unexpected network access'); });
  const calls = [];
  let active = 0, peak = 0, deny = false;
  const original = cp.spawn;
  t.after(() => { cp.spawn = original; syncBuiltinESMExports(); });
  cp.spawn = (file, args) => {
    assert.ok(file.endsWith('/codebuddy-credentials'));
    assert.equal(args[0], '--batch');
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
    });
    peak = Math.max(peak, ++active);
    child.stdin.once('data', data => {
      const { action, values } = JSON.parse(data);
      const background = args.includes('--background');
      calls.push({ action, background, size: values.length });
      setImmediate(() => {
        const denied = deny || background;
        if (!denied) child.stdout.end(JSON.stringify(values.map(v => v === 'bad' ? null : v)));
        active--;
        child.emit('close', denied ? 77 : 0);
      });
    });
    return child;
  };
  syncBuiltinESMExports();
  const envelope = ciphertext => ({ kind: 'macos-keychain-aesgcm-v1', ciphertext });
  const extensions = Array.from({ length: 5 }, (_, i) => ({ configKey: 'fixture' + i, enabled: true,
    protected: envelope(JSON.stringify({ type: 'mcp', server: { name: 'fixture' + i } })) }));
  const state = { extensions, providers: [{ id: 'demo', displayName: 'Demo', apiUrl: 'https://fixture.invalid',
    engine: 'openai_compatible', requiresAuth: true, secret: envelope('key'), models: ['m'] }],
    defaults: { providerId: 'demo', modelId: 'm' } };
  const store = { read: () => state };
  const settings = new RuntimeSettings(store);
  const modelInventory = new ModelInventory(store);
  const host = { store, modelInventory, settings, warmStartup: Compat.prototype.warmStartup,
    handleRequest: (method, params) => settings.request(method.slice('_goose/unstable/'.length), params) };
  const list = background => Compat.prototype.request.call(host, '_goose/unstable/config/extensions/list',
    background ? { _meta: { background: true } } : {});
  await Promise.all([Compat.prototype.prepareStartup.call(host), assert.rejects(list(true), { code: 'KEYCHAIN_ACCESS_UNAVAILABLE' })]);
  const display = await Compat.prototype.request.call(host, '_goose/unstable/model-settings/read',
    { providerId: 'demo', modelId: 'm', refresh: false });
  assert.equal(display.modelId, 'm');
  assert.ok(calls.some(c => c.size === 5));
  assert.ok(calls.every(c => c.background));
  assert.deepEqual(modelInventory.status(), []);
  const attempts = calls.length;
  await Promise.all([assert.rejects(list(true)), list(false).then(result => assert.equal(result.extensions.length, 5))]);
  assert.deepEqual(calls.slice(attempts).map(c => c.background), [true, false]);
  const results = await Promise.allSettled(['a', 'bad', 'b', 'a'].map(value => revealSecret(envelope(value))));
  assert.deepEqual(results.map(r => r.value), ['a', undefined, 'b', 'a']);
  assert.equal(results[1].status, 'rejected');
  assert.equal(calls.at(-1).size, 3);
  assert.equal((await protectSecret('save')).ciphertext, 'save');
  deny = true;
  const before = calls.length;
  await Promise.all([assert.rejects(revealSecret(envelope('a'))), assert.rejects(protectSecret('another'))]);
  await assert.rejects(revealSecret(envelope('retry')), { code: 'KEYCHAIN_ACCESS_UNAVAILABLE' });
  assert.equal(calls.length - before, 1);
  await assert.rejects(withoutCredentialPrompts(() => revealSecret(envelope('quiet'))));
  assert.ok(calls.at(-1).background);
  const clock = performance.now();
  const now = t.mock.method(performance, 'now', () => clock + 15000);
  await assert.rejects(revealSecret(envelope('still denied')), { code: 'KEYCHAIN_ACCESS_UNAVAILABLE' });
  assert.equal(calls.length, before + 2, 'retries during cooldown do not spawn another prompt');
  deny = false;
  now.mock.mockImplementation(() => clock + 31000);
  assert.equal(await revealSecret(envelope('retry')), 'retry');
  assert.equal(calls.at(-1).background, false);
  assert.equal(peak, 1);
});
