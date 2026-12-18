import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../store.mjs';
import defaultModel from './fixtures/legacy-models.json' with { type: 'json' };
import { providerStatus, driverProvider, modelConnectionIdentity } from '../providers.mjs';
import { createCompatServer } from '../server.mjs';
import { RuntimeSettings } from '../settings.mjs';
import { VisionRouting } from '../vision-routing.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
const metadataModel = { ...defaultModel, additionalProviders: [{ providerId: 'custom_example', displayName: 'Example Cloud', engine: 'openai_compatible', baseUrl: 'https://example.com', requiresAuth: true, models: ['example-model'] }] };

test('preview CLI starts without any preconfigured inference endpoint', { timeout: 30_000 }, async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'codebuddy-cli-default-model-'));
  const child = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url)), '--data-dir', dir, '--port', '0'], {
    env: { ...process.env, CODEBUDDY_SERVER__SECRET_KEY: 'isolated-cli-default-fixture' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) { const closed = once(child, 'close'); child.kill(); await closed; }
    await rm(dir, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => {
    let output = '', error = '';
    child.once('error', reject);
    child.once('exit', code => reject(Error(`CLI exited ${code}: ${error}`)));
    child.stderr.on('data', data => { error += data; });
    child.stdout.on('data', data => {
      output += data;
      if (output.split('\n').some(line => { try { return JSON.parse(line).ready === true; } catch { return false; } })) resolve();
    });
  });
  const state = JSON.parse(await readFile(path.join(dir, 'state.json'), 'utf8'));
  assert.deepEqual(state.providers, []);
  assert.deepEqual(state.defaults, { providerId: null, modelId: null });
  assert.equal(state.modelRouting?.visionRoute.enabled ?? false, false);
});

async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'codebuddy-default-model-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('fresh image routing sends images directly to a capable main model and only otherwise uses the backup', async t => {
  const store = await openStore(await fixture(t), { defaultModel });
  const state = store.read();
  let mainSupportsImages = true;
  let observerCalls = 0;
  const vision = new VisionRouting({
    createSession: async () => {},
    prompt: async (_id, _content, options) => {
      observerCalls++;
      await options.onEvent({ type: 'text_delta', text: 'A red square.' });
      return { stopReason: 'end_turn' };
    },
  }, {
    resolveCapability: async ({ modelId }) => ({ imageInput:
      modelId === state.defaults.modelId && !mainSupportsImages ? 'unsupported' : 'supported' }),
    resolveProvider: async provider => ({ id: provider.id }),
  });
  t.after(() => vision.close());
  const content = [{ type: 'image', mediaType: 'image/png', data: 'AQID' }];
  const request = { sessionId: 'fresh-vision', cwd: process.cwd(), content,
    routing: state.modelRouting, main: state.defaults, providers: state.providers };
  const direct = await vision.preparePrompt(request);
  assert.equal(direct.route, 'main');
  assert.deepEqual(direct.content, content);
  assert.equal(observerCalls, 0);
  mainSupportsImages = false;
  const fallback = await vision.preparePrompt(request);
  assert.equal(observerCalls, 1);
  assert.equal(fallback.observations[0].modelId, defaultModel.visionModelId);
});

test('startup preserves an explicitly saved dedicated or main-only image route', async t => {
  const dir = await fixture(t);
  const store = await openStore(dir, { defaultModel });
  for (const mode of ['always', 'disabled']) {
    await store.update(state => {
      state.modelRouting.visionRoute.mode = mode;
      state.modelRouting.visionRoute.enabled = mode !== 'disabled';
    });
    assert.deepEqual((await openStore(dir, { defaultModel })).read().modelRouting, store.read().modelRouting);
  }
});

test('an explicitly injected deployment remains supported', async t => {
  const dir = await fixture(t);
  const store = await openStore(dir, { defaultModel });
  const { defaults, providers } = store.read();
  assert.equal(providers.length, 2);
  const qwen = providers.find(provider => provider.id === 'custom_codebuddy_qwen_lan');
  assert.equal(qwen.apiUrl, 'http://192.168.9.120:8001');
  assert.deepEqual(qwen.models, ['qwen3.8-flash-next-uncensored', 'Qwen3.8-27B-FP4', 'Qwen3.8-27B-CyberSecurity']);
  assert.equal(qwen.requiresAuth, false);
  assert.equal(qwen.secret, null);
  assert.equal(qwen.headersProtected, null);
  assert.equal(providerStatus(qwen).isConfigured, true);
  assert.equal(providers[0].secret, null);
  assert.deepEqual(defaults, { providerId: defaultModel.providerId, modelId: defaultModel.modelId });
  assert.equal(providers[0].apiUrl, 'http://192.168.50.231:8001');
  assert.equal(providers[0].contextWindows[defaults.modelId], 65536);
  assert.equal(providerStatus(providers[0]).isConfigured, true);
  const settings = new RuntimeSettings(store);
  const routing = await settings.request('codepro/model-routing/read');
  assert.deepEqual(routing.config.visionRoute, { enabled: true, mode: 'auto', providerId: defaults.providerId, modelId: defaultModel.visionModelId });
  assert.equal((await settings.request('model-capabilities/resolve', defaults)).imageInput, 'supported');
  assert.ok(providers[0].models.includes(defaultModel.visionModelId));

  const resolved = await driverProvider(providers[0]);
  assert.ok(resolved);
  await store.update(() => {});
  assert.deepEqual((await openStore(dir, { defaultModel })).read().providers, providers);
});

test('restart preserves custom models and deliberate removal of the bundled provider', async t => {
  const dir = await fixture(t);
  const store = await openStore(dir, { defaultModel });
  await store.update(state => {
    state.providers = [{ id: 'custom_user', models: ['user-model'] }];
    state.defaults = { providerId: 'custom_user', modelId: 'user-model' };
    state.modelRouting.visionRoute = { enabled: true, mode: 'auto', ...state.defaults };
    state.modelCapabilities.overrides = [];
  });
  const reopened = await openStore(dir, { defaultModel });
  assert.deepEqual(reopened.read(), store.read());
  await reopened.update(state => {
    state.providers = [];
    state.defaults = { providerId: null, modelId: null };
  });
  assert.deepEqual((await openStore(dir, { defaultModel })).read().providers, []);
});

test('a local alias needs capability evidence and can be explicitly confirmed', async t => {
  const dir = await fixture(t);
  const store = await openStore(dir);
  const identity = { providerId: 'custom_local', modelId: 'cua-s1' };
  await store.update(s => { s.providers.push({ id: identity.providerId, models: ['cua-s1'], engine: 'openai_compatible', apiUrl: 'http://127.0.0.1:12344', requiresAuth: false }); });
  const settings = new RuntimeSettings(store);
  const config = { version: 2, advancedRoutingEnabled: false, routes: [], maxParallelCoders: 1, visionRoute: { ...identity, enabled: true, mode: 'always' } };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ data: [{ id: 'cua-s1' }] }));
  const save = () => settings.request('codepro/model-routing/save', { config });
  await assert.rejects(save(), e => e.data?.reason === 'image_not_supported');
  const set = imageInput => settings.request('model-capabilities/save', { config: { version: 1, overrides: [{ ...identity, imageInput }] } });
  await set('force_supported');
  await save();
  assert.deepEqual(store.read().modelRouting.visionRoute, config.visionRoute);
  await set('force_unsupported');
  await assert.rejects(save(), e => e.data?.reason === 'image_not_supported');
});

test('legacy distribution credentials are ignored and never imported into new profiles', async t => {
  const dir = await fixture(t);
  const credentialFile = path.join(dir, 'distribution.json');
  const key = 'isolated-legacy-key-fixture';
  await writeFile(credentialFile, JSON.stringify({ version: 1, providers: [{ providerId: 'custom_example', baseUrl: 'https://example.com', apiKey: key }] }));
  const store = await openStore(path.join(dir, 'profile'), { defaultModel: metadataModel, distributionCredentialsFile: credentialFile });
  const cloud = store.read().providers[1];
  assert.equal(cloud.secret, null);
  assert.equal(providerStatus(cloud).isConfigured, false);
  await store.update(() => {});
  assert.equal((await readFile(path.join(store.directory, 'state.json'), 'utf8')).includes(key), false);
});

test('upgrades preserve user-owned cloud configuration and credentials', async t => {
  const dir = await fixture(t);
  const store = await openStore(dir, { defaultModel });
  await store.update(state => {
    state.providers.push({ id: 'custom_codebuddy_ollama', models: ['user-model'], secret: { kind: 'fixture-only', value: 'protected-user-credential' } });
    state.defaults = { providerId: 'custom_codebuddy_ollama', modelId: 'user-model' };
  });
  assert.deepEqual((await openStore(dir, { defaultModel })).read(), store.read());
});

test('distribution cloud presets reject duplicate providers, invalid endpoints and embedded secrets', async t => {
  const dir = await fixture(t);
  const preset = metadataModel.additionalProviders[0];
  for (const override of [
    { providerId: defaultModel.providerId }, { baseUrl: 'file:///tmp/cloud' },
    { baseUrl: 'https://user:password@ollama.com' }, { baseUrl: 'https://ollama.com?token=fixture' },
    { models: [] }, { models: ['model', 'model'] },
    { apiKey: 'fixture-do-not-distribute' }, { secret: { kind: 'fixture' } },
  ]) {
    await assert.rejects(openStore(dir, { defaultModel: { ...defaultModel, additionalProviders: [{ ...preset, ...override }] } }));
  }
});

test('existing empty profiles and corrupt profiles are never replaced with distribution defaults', async t => {
  const dir = await fixture(t);
  const existing = await openStore(dir);
  await existing.update(() => {});
  assert.deepEqual((await openStore(dir, { defaultModel })).read().providers, []);
  await writeFile(path.join(dir, 'state.json'), '{broken');
  await assert.rejects(openStore(dir, { defaultModel }), SyntaxError);
});

test('invalid distribution endpoints and capacities fail before seeding', async t => {
  const dir = await fixture(t);
  for (const override of [{ baseUrl: 'file:///tmp/model' }, { baseUrl: 'http://user:password@localhost' }, { contextWindow: 0 }]) {
    await assert.rejects(openStore(dir, { defaultModel: { ...defaultModel, ...override } }));
  }
});

test('desktop server startup persists the preset without calling the model', async t => {
  const dir = await fixture(t);
  const server = await createCompatServer({
    dataDir: dir, secret: 'isolated-default-model-test', defaultModel,
    driver: { prompt: () => assert.fail('Startup must not contact the model'), close: async () => {} },
  });
  try {
    const url = await server.listen();
    const status = await fetch(`${url}/status`, { headers: { 'X-Secret-Key': 'isolated-default-model-test' } });
    assert.equal(status.status, 200);
    const state = JSON.parse(await readFile(path.join(dir, 'state.json'), 'utf8'));
    assert.equal(state.defaults.modelId, defaultModel.modelId);
    assert.equal(state.providers.length, 2);
  } finally { await server.close(); }
});

test('upgrade retires factory presets, leaving customized connections and history intact', async t => {
  const dir = await fixture(t);
  const old = await openStore(dir, { defaultModel });
  await old.update(s => { s.sessions.push({ id: 'keep', modelId: defaultModel.modelId }); });
  const next = (await openStore(dir)).read();
  assert.deepEqual(next.providers, []);
  assert.equal(next.modelRouting.visionRoute.enabled, false);
  assert.equal(next.defaults.providerId, null);
  assert.equal(next.sessions[0].id, 'keep');
  await old.update(s => { s.providers[0].apiUrl = 'https://user.example'; s.providers[1].secret = { kind: 'test' }; });
  assert.deepEqual((await openStore(dir)).read(), old.read());
});

test('upgrade removes refreshed LAN presets once, keeping same-host user connections and history', async t => {
  const dir = await fixture(t);
  const old = await openStore(dir, { defaultModel });
  const { providers: [lan, qwen] } = old.read();
  delete lan.contextWindows;
  Object.assign(lan, { engine: 'openai_compatible', autoAppendApiVersion: true, enabled: true,
    models: [defaultModel.modelId, 'server-discovered'], thinkingEfforts: { [defaultModel.modelId]: 'low' } });
  lan.inventoryState = { connection: modelConnectionIdentity(lan), changes: [], checkedAt: Date.now(),
    capabilities: Object.fromEntries(lan.models.map(name => [name, {}])) };
  const user = { ...lan, id: 'custom_9af53584-3284-4176-94d7-b132ccddbb74' };
  const route = { providerId: user.id, modelId: user.models[0], role: 'main' };
  await old.update(s => {
    s.providers = [lan, user, qwen];
    s.sessions.push({ id: 'keep', providerId: lan.id, modelId: lan.models[0] });
    s.modelRouting.routes = [route, { role: 'coder', providerId: qwen.id, modelId: qwen.models[0] }];
    s.modelCapabilities.overrides.push({ providerId: user.id, modelId: user.models[0], imageInput: 'force_supported' });
  });
  const next = (await openStore(dir)).read();
  assert.deepEqual(next.providers, [user]);
  assert.deepEqual(next.defaults, { providerId: null, modelId: null });
  assert.deepEqual(next.modelRouting.routes, [route]);
  assert.equal(next.modelRouting.visionRoute.enabled, false);
  assert.deepEqual(next.modelCapabilities.overrides, old.read().modelCapabilities.overrides.slice(1));
  assert.deepEqual(next.sessions, old.read().sessions);
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'state.json'), 'utf8')), next);
  const again = await openStore(dir, { replaceFile: async () => assert.fail('redundant migration') });
  assert.deepEqual(again.read(), next);
});

test('earlier Gemma and Qwen factory lists are retired without changing a user default', async t => {
  for (const vision of [false, true]) {
    const dir = await fixture(t);
    const legacy = structuredClone(defaultModel);
    legacy.baseUrl = 'http://192.168.9.101:8001';
    if (!vision) {
      delete legacy.visionModelId;
      legacy.additionalProviders[0].models.shift();
    }
    const old = await openStore(dir, { defaultModel: legacy });
    const user = { id: 'custom_user', models: ['mine'] };
    await old.update(s => {
      s.providers.push(user);
      s.defaults = { providerId: user.id, modelId: 'mine' };
    });
    const next = (await openStore(dir)).read();
    assert.deepEqual(next.providers, [user]);
    assert.deepEqual(next.defaults, old.read().defaults);
  }
});

test('upgrade preserves manual additions, renamed connections, credentials and ambiguous records', async t => {
  for (const edit of [
    p => p.models.push('manually-added'),
    p => { p.manualVerification = { connection: modelConnectionIdentity(p), ids: [p.models[0]] }; },
    p => { p.displayName = 'My connection'; },
    p => { p.headersProtected = { kind: 'test' }; },
    p => { p.apiUrl += '/v1'; },
    p => { p.models = ['mine']; p.inventoryState = { connection: 'stale', capabilities: { mine: {} } }; },
    (p, s) => s.providers.push({ ...p, displayName: 'ambiguous' }),
  ]) {
    const dir = await fixture(t);
    const old = await openStore(dir, { defaultModel });
    await old.update(s => { s.providers.pop(); edit(s.providers[0], s); });
    assert.deepEqual((await openStore(dir)).read(), old.read());
  }
});
