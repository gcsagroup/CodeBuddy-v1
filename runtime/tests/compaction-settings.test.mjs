import test from 'node:test';
import assert from 'node:assert/strict';
import defaults from './fixtures/legacy-models.json' with { type: 'json' };
import { resolveCompactionFallbacks, validateCompactionFallbacks, validateCompactionFallbackModel } from '../compaction-settings.mjs';

test('former LAN connections never become implicit fallbacks', async t => {
  t.mock.method(globalThis, 'fetch', () => { throw Error('Fallback configuration must not contact the network'); });
  const providers = [
    { id: 'gemma', apiUrl: defaults.baseUrl, models: [defaults.modelId], requiresAuth: false },
    { id: 'qwen', apiUrl: defaults.compactionFallback.baseUrl, models: ['qwen3.8-flash-next-uncensored'], requiresAuth: false },
  ];
  const selected = { provider: { id: 'gemma', baseUrl: defaults.baseUrl, compat: { thinkingFormat: 'chat-template' } }, model: defaults.modelId };
  assert.deepEqual(resolveCompactionFallbacks({}, providers, selected), []);
});

test('only explicitly saved compaction choices can be used', () => {
  const providers = [
    { id: 'main', models: ['chat'], requiresAuth: false },
    { id: 'user', models: ['backup'], requiresAuth: false },
    { id: 'flash', apiUrl: defaults.compactionFallback.baseUrl, models: ['qwen3.8-flash-next-uncensored'], requiresAuth: false },
  ];
  const selected = { provider: { id: 'main' }, model: 'chat' };
  const config = model => ({ compactionFallbackModel: { value: { model } } });
  const custom = { providerId: 'user', modelId: 'backup' };
  assert.deepEqual(validateCompactionFallbackModel({ model: custom }, providers), { model: custom });
  assert.equal(resolveCompactionFallbacks(config(custom), providers, selected)[0].fallbacks.length, 1);
  assert.equal(resolveCompactionFallbacks(config({ providerId: 'flash', modelId: 'qwen3.8-flash-next-uncensored' }), providers, selected)[0].fallbacks.length, 1);
  assert.equal(resolveCompactionFallbacks(config({ providerId: 'main', modelId: 'chat' }), providers, selected).length, 0);
  assert.equal(resolveCompactionFallbacks({ ...config(null), compactionFallbacks: { value: [] } }, providers, selected).length, 0);
  assert.equal(resolveCompactionFallbacks(config(custom), providers.filter(p => p.id !== 'user'), selected).length, 0);
  assert.throws(() => validateCompactionFallbackModel({ model: custom }, providers.filter(p => p.id !== 'user')));
});

test('explicit compaction routes reject missing connections and duplicate sources independently of property order', () => {
  const providers = [{ id: 'a', models: ['gemma'], requiresAuth: false }, { id: 'b', models: ['qwen'], requiresAuth: false }];
  const rule = { source: { providerId: 'a', modelId: 'gemma' }, fallback: { providerId: 'b', modelId: 'qwen' } };
  assert.deepEqual(validateCompactionFallbacks([rule], providers), [rule]);
  assert.throws(() => validateCompactionFallbacks([rule], providers.slice(0, 1)));
  assert.throws(() => validateCompactionFallbacks([rule, { ...rule, source: { modelId: 'gemma', providerId: 'a' } }], providers));
});
