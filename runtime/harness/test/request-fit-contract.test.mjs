import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));
function run(source) {
  return spawnSync(process.execPath, ['--input-type=module', '-e', source], {
    cwd, encoding: 'utf8', timeout: 30000,
  });
}

test('public driver, metadata-first, and real server imports share the checked SDK identities', () => {
  for (const entry of ['./index.mjs', './model-catalog.mjs', '../server.mjs']) {
    const child = run(`
      import assert from 'node:assert/strict';
      import { readFileSync } from 'node:fs';
      import { createHash } from 'node:crypto';
      const paths = ['@deepseek-ai/dsh-llm', '@deepseek-ai/dsh-llm-pi-ai', '@deepseek-ai/dsh-compaction-basic', '@deepseek-ai/dsh-llm-retry',
        '@deepseek-ai/dsh-session', '@deepseek-ai/dsh-token-meter', '@deepseek-ai/dsh-agent-loop', '@deepseek-ai/dsh-compaction-image-offload',
        '@earendil-works/pi-ai/api/openai-completions', '@earendil-works/pi-ai/providers/compat-schema'];
      const digest = name => createHash('sha256').update(readFileSync(new URL(import.meta.resolve(name)))).digest('hex');
      const before = paths.map(digest);
      await import(${JSON.stringify(entry)});
      const { HARNESS_VERSION, createHarnessDriver } = await import('./index.mjs');
      const { LlmRuntime, LlmError } = await import('@deepseek-ai/dsh-llm');
      assert.equal(HARNESS_VERSION, '0.2.1-alpha.2');
      assert.equal(typeof createHarnessDriver, 'function');
      assert.equal(typeof LlmRuntime.prototype.requestFitRecovery, 'function');
      assert.strictEqual(LlmError, (await import('@deepseek-ai/dsh-llm')).LlmError);
      assert.deepEqual(paths.map(digest), before, 'never patch installed dependency files');
    `);
    assert.equal(child.status, 0, `${entry}: ${child.error?.message ?? ''}\n${child.stderr}`);
  }
});

test('late SDK loading fails explicitly instead of silently using an unpatched module', () => {
  for (const name of ['@deepseek-ai/dsh-llm', '@earendil-works/pi-ai/providers/compat-schema']) {
    const child = run(`
      await import(${JSON.stringify(name)});
      await import('./sdk-budget-contract.mjs');
    `);
    assert.equal(child.status, 1, child.stderr);
    assert.ok(child.stderr.includes('Load the SDK request-fit contract before ' + name), child.stderr);
  }
});

test('metadata and exact request counting keep the HTTP client lazy; the first real stream retains its payload', () => {
  const child = run(`
    import assert from 'node:assert/strict';
    import { registerHooks } from 'node:module';
    const clientUrl = import.meta.resolve('openai');
    let clients = 0;
    const hook = registerHooks({ load(url, context, next) {
      if (url === clientUrl) clients++;
      return next(url, context);
    } });
    await import('./model-catalog.mjs');
    const { countPayload, streamSimple } = await import('@earendil-works/pi-ai/api/openai-completions');
    const model = { id: 'fixture', name: 'fixture', api: 'openai-completions', provider: 'fixture',
      baseUrl: 'http://lazy-client.invalid/v1', input: ['text'], reasoning: false,
      contextWindow: 65536, maxTokens: 32000,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      compat: { supportsDeveloperRole: false } };
    const context = { messages: [{ role: 'user', content: [{ type: 'text', text: 'fixture request' }], timestamp: 1 }] };
    const options = { apiKey: 'isolated-fixture', maxTokens: 128 };
    const counted = JSON.parse(JSON.stringify(countPayload(model, context, options)));
    assert.equal(clients, 0, 'Metadata and serialization must not load the transport SDK');
    const bodies = [];
    const fetch = async (_url, init) => {
      bodies.push(JSON.parse(init.body));
      return new Response('data: ' + JSON.stringify({ id: 'fixture', model: 'fixture', choices: [{ index: 0, delta: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }], usage: { prompt_tokens: 4, completion_tokens: 1, total_tokens: 5 } }) + '\\n\\ndata: [DONE]\\n\\n', { headers: { 'content-type': 'text/event-stream' } });
    };
    for (let i = 0; i < 2; i++) {
      const events = [];
      for await (const event of streamSimple(model, context, { ...options, fetch })) events.push(event);
      assert.equal(events.at(-1).type, 'done');
      assert.equal(events.at(-1).message.content[0].text, 'OK');
    }
    assert.equal(clients, 1, 'Repeated streams share the original SDK module');
    assert.deepEqual(bodies, [counted, counted]);
    const controller = new AbortController();
    const cancelled = streamSimple(model, context, { ...options, fetch, signal: controller.signal });
    controller.abort('caller cancelled while the client import was pending');
    const cancelledEvents = [];
    for await (const event of cancelled) cancelledEvents.push(event);
    assert.equal(cancelledEvents.at(-1).type, 'error');
    assert.equal(bodies.length, 2, 'Cancellation during asynchronous client initialization sends no request');
    hook.deregister();
  `);
  assert.equal(child.status, 0, child.stderr);
});

test('SDK and Pi helper byte drift are rejected before native loading without editing dependencies', () => {
  for (const name of ['@deepseek-ai/dsh-llm', '@earendil-works/pi-ai/api/simple-options', '@deepseek-ai/dsh-session', '@deepseek-ai/dsh-token-meter', '@deepseek-ai/dsh-compaction-image-offload', '@earendil-works/pi-ai/providers/compat-schema']) {
    const child = run(`
      import fs from 'node:fs';
      import { syncBuiltinESMExports } from 'node:module';
      const target = new URL(import.meta.resolve(${JSON.stringify(name)})).href;
      const original = fs.readFileSync;
      fs.readFileSync = function(path, ...args) {
        const result = original.call(this, path, ...args);
        return path instanceof URL && path.href === target ? result + '\\n' : result;
      };
      syncBuiltinESMExports();
      await import('./sdk-budget-contract.mjs');
    `);
    assert.equal(child.status, 1, child.stderr);
    assert.match(child.stderr, /Review the pinned (SDK request-fit contract|Pi request-fit helper|Pi empty-tools compatibility schema)/);
  }
});
