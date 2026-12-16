import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import crypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { RuntimeSettings } from '../settings.mjs';
import { saveProvider } from '../providers.mjs';
import { matchesVisionAnswer, visionChallenge, visionFailure } from '../vision-probe.mjs';

const selected = { providerId: 'local', modelId: 'cua-s1' };
const status = 'model-capabilities/image-status';
const verify = 'model-capabilities/verify-image';
const config = { version: 2, advancedRoutingEnabled: false, routes: [], maxParallelCoders: 1,
  visionRoute: { ...selected, mode: 'always', enabled: true } };

async function fixture(t, responses = false) {
  const random = t.mock.method(crypto, 'randomInt', () => 8163);
  syncBuiltinESMExports();
  t.after(() => { random.mock.restore(); syncBuiltinESMExports(); });
  const calls = [];
  const f = { calls, reply: '8163', error: null };
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.setHeader('content-type', 'application/json');
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: selected.modelId, ...f.metadata }] }));
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: selected.modelId }] }));
    if (req.url === '/api/show') {
      f.show = JSON.parse(Buffer.concat(chunks));
      return res.end(JSON.stringify(f.metadata));
    }
    if (req.method !== 'POST') { res.statusCode = 404; return res.end('{}'); }
    calls.push({ path: req.url, data: JSON.parse(Buffer.concat(chunks)) });
    if (f.error) {
      res.statusCode = f.error.status;
      return res.end(JSON.stringify({ error: { code: f.error.code, message: 'never-echo-test-secret' } }));
    }
    res.end(JSON.stringify(responses
      ? { status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: f.reply }] }] }
      : { choices: [{ message: { content: f.reply }, finish_reason: 'stop' }] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const provider = { id: 'local', models: ['cua-s1'], requiresAuth: false, engine: 'openai_compatible',
    apiUrl: 'http://127.0.0.1:' + server.address().port + '/v1' + (responses ? '/responses' : '') };
  f.state = { providers: [provider, { ...provider, id: 'other' }] };
  f.store = { read: () => structuredClone(f.state), update: async change => change(f.state) };
  f.changes = 0;
  f.settings = new RuntimeSettings(f.store, { changed: () => f.changes++ });
  return f;
}

for (const responses of [false, true]) test('real PNG and connection-bound result for ' + (responses ? 'Responses' : 'Chat'), async t => {
  const f = await fixture(t, responses);
  const check = (method, params = selected) => f.settings.request(method, params);
  assert.deepEqual(await check(status), { status: 'unchecked' });
  assert.equal(f.calls.length, 0);
  const [a, b] = await Promise.all([check(verify), check(verify)]);
  assert.equal(a.status, 'verified');
  assert.deepEqual(a, b);
  assert.equal(f.changes, 1);
  assert.equal(f.calls.length, 1);
  const { path, data } = f.calls[0];
  assert.equal(path, responses ? '/v1/responses' : '/v1/chat/completions');
  assert.equal(data.model, 'cua-s1');
  const content = (responses ? data.input : data.messages)[0].content;
  assert.ok(!content[0].text.includes('8163'));
  const uri = responses ? content[1].image_url : content[1].image_url.url;
  assert.equal(uri, (await visionChallenge()).url);
  assert.match(uri, /^data:image\/png;base64,iVBOR/);
  assert.equal(data.tools, undefined);
  assert.equal(f.state.modelRouting, undefined);
  assert.deepEqual(await new RuntimeSettings(f.store).request(status, selected), a);
  assert.equal((await check(status, { ...selected, providerId: 'other' })).status, 'unchecked');
  assert.equal((await check(status, { ...selected, modelId: 'another' })).status, 'unchecked');
  assert.equal((await check('model-capabilities/resolve')).source, 'probe');
  await check('codepro/model-routing/save', { config, requireImageVerification: true });
  assert.deepEqual(f.state.modelRouting, config);
  assert.equal(f.calls.length, 1);
  f.state.providers[0].apiUrl += '/new';
  assert.equal((await check(status)).status, 'unchecked');
  await assert.rejects(check('codepro/model-routing/save', { config, requireImageVerification: true }),
    error => error.data.reason === 'verification_required');
});

test('a text-only Ollama deployment is rejected before any image generation request', async t => {
  const f = await fixture(t);
  f.state.providers[0].engine = 'ollama_compatible';
  f.metadata = { capabilities: ['completion', 'tools', 'thinking'] };
  assert.equal((await f.settings.request(status, selected)).status, 'unchecked');
  assert.equal(f.show, undefined);
  assert.equal((await f.settings.request(verify, selected)).status, 'unsupported');
  assert.deepEqual(f.show, { model: selected.modelId });
  assert.equal((await f.settings.request(status, selected)).status, 'unsupported');
  assert.equal(f.calls.length, 0);
  assert.equal(f.state.providers[0].imageVerification, undefined);
  assert.equal(f.state.modelRouting, undefined);
});

for (const capabilities of [[], ['completion', 'vision']]) {
  test('Ollama still needs a correct image answer for capabilities ' + JSON.stringify(capabilities), async t => {
    const f = await fixture(t);
    f.state.providers[0].engine = 'ollama_compatible';
    f.metadata = { capabilities };
    f.reply = 'UNKNOWN';
    assert.equal((await f.settings.request(verify, selected)).status, 'unconfirmed');
    assert.equal(f.calls.length, 1);
    f.reply = '8163';
    assert.equal((await f.settings.request(verify, selected)).status, 'verified');
    assert.equal(f.calls.length, 2);
  });
}

test('a text-only input declaration blocks a probe on an OpenAI-compatible endpoint', async t => {
  const f = await fixture(t);
  f.metadata = { input_modalities: ['text'] };
  assert.equal((await f.settings.request(verify, selected)).status, 'unsupported');
  assert.equal(f.calls.length, 0);
});

test('ignored images, rejected inputs, credentials and rate limits stay distinct', async t => {
  const f = await fixture(t);
  const check = () => f.settings.request(verify, selected);
  assert.equal((await check()).status, 'verified');
  f.reply = 'UNKNOWN';
  assert.equal((await check()).status, 'unconfirmed');
  assert.equal(f.changes, 2);
  assert.equal((await f.settings.request(status, selected)).status, 'unchecked');
  for (const [http, code, reason] of [[400, 'image_input_not_supported', 'unsupported'],
    [400, 'invalid_request_error', 'failed'], [401, null, 'credentials'], [429, null, 'quota'], [504, null, 'timeout']]) {
    f.error = { status: http, code };
    assert.deepEqual(await check(), { status: reason });
  }
  assert.equal(visionFailure({ data: { networkCode: 'ETIMEDOUT' } }), 'timeout');
  assert.equal(matchesVisionAnswer({ choices: [{ message: { content: '8163' }, finish_reason: 'length' }] }, false, '8163'), false);
  assert.equal(matchesVisionAnswer({ output_text: '8163 or 1234' }, true, '8163'), false);
  assert.equal(f.state.modelRouting, undefined);
});

test('renaming a connection retains the probe, changing headers invalidates it', async t => {
  const f = await fixture(t);
  const provider = f.state.providers[0];
  assert.equal((await f.settings.request(verify, selected)).status, 'verified');
  const edit = { ...provider, providerId: provider.id, displayName: 'Renamed' };
  await saveProvider(f.store, edit, true);
  assert.equal((await f.settings.request(status, selected)).status, 'verified');
  f.state.providers[0].headersProtected = 'different-protected-headers';
  assert.equal((await f.settings.request(status, selected)).status, 'unchecked');
});

test('explicit disable and a mid-flight endpoint change cannot enable image input', async t => {
  const f = await fixture(t);
  f.state.modelCapabilities = { version: 1, overrides: [{ ...selected, imageInput: 'force_unsupported' }] };
  assert.equal((await f.settings.request(verify, selected)).status, 'disabled');
  assert.equal(f.calls.length, 0);
  f.state.modelCapabilities.overrides = [];
  const pending = f.settings.request(verify, selected);
  f.state.providers[0].apiUrl += '/changed';
  assert.equal((await pending).status, 'changed');
  assert.equal(f.state.providers[0].imageVerification, undefined);
});
