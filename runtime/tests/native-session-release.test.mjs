import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { replyToNoActionReview } from '../harness/test/review-fixture.mjs';
import { openStore } from '../store.mjs';
import { createCompatServer } from '../server.mjs';

// Observe actual native ownership without exposing a production debug API.
const observer = Symbol.for('codebuddy.test.native-session-release');
const hook = registerHooks({ load(url, context, next) {
  const result = next(url, context);
  if (!url.endsWith('/runtime/harness/driver.mjs')) return result;
  const source = Buffer.from(result.source).toString().replaceAll('\r\n', '\n');
  const seam = '  return driver;\n}';
  assert.equal(source.split(seam).length, 2);
  return { ...result, source: source.replace(seam, `  globalThis[Symbol.for('codebuddy.test.native-session-release')] = { ctx, configurationQueues, contextSources };\n${seam}`) };
} });
const { createHarnessDriver } = await import('../harness/index.mjs');
hook.deregister();

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-native-release-'));
  const project = path.join(root, 'project'); await mkdir(project);
  let gate, entered, toolFile, content = 'Verified fixture response.';
  const model = createServer(async (request, response) => {
    let raw = ''; for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);
    if (replyToNoActionReview(body, response)) return;
    if (gate) { entered.resolve(); await gate.promise; }
    const call = toolFile && !body.messages.some(message => message.role === 'tool');
    const delta = call ? { tool_calls: [{ index: 0, id: randomUUID(), type: 'function', function: {
      name: 'read', arguments: JSON.stringify({ file_path: toolFile }),
    } }] } : { content };
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.end('data: ' + JSON.stringify({ id: randomUUID(), model: body.model,
      choices: [{ index: 0, delta, finish_reason: call ? 'tool_calls' : 'stop' }] }) + '\n\ndata: [DONE]\n\n');
  });
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
  const driver = await createHarnessDriver({ dataDir: path.join(root, 'native'), cwd: project });
  const probe = globalThis[observer]; delete globalThis[observer];
  t.after(async () => { gate?.resolve(); await driver.close(); model.closeAllConnections(); await new Promise(resolve => model.close(resolve)); });
  const create = async (id = randomUUID()) => {
    await driver.createSession({ sessionId: id, cwd: project,
      provider: { id: 'fixture', baseUrl: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'fixture-only', protocol: 'openai-completions' }, model: 'fixture' });
    return id;
  };
  const release = async id => { await driver.releaseNativeSessionCapabilities(id); await driver.releaseDeletedNativeSession(id); };
  return { driver, ...probe, create, release, project,
    block() { gate = Promise.withResolvers(); entered = Promise.withResolvers(); return entered.promise; },
    unblock() { gate?.resolve(); gate = undefined; },
    content(text) { content = text; },
    tool(file) { toolFile = file; },
  };
}

test('native owner releases deleted histories, preserves disk recovery and repeated release', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const survivor = await f.create();
  f.content('Large native receipt '.repeat(15000));
  for (let index = 0; index < 12; index++) {
    const id = await f.create();
    if (index === 0) {
      const file = path.join(f.project, 'large-tool-receipt.txt');
      await writeFile(file, ('Native tool receipt '.repeat(20) + '\n').repeat(1000));
      f.tool(file);
    }
    await f.driver.prompt(id, 'Read the fixture if supplied and explain it without changing anything.');
    f.tool(undefined);
    const before = await f.driver.history(id);
    assert.ok(before.events.length > 0);
    if (index === 0) {
      assert.ok(before.events.some(event => event.type === 'tool/result' && JSON.stringify(event.data).length > 1000));
      const fork = await f.driver.fork(id);
      assert.ok(f.ctx.agents.get(fork.sessionId));
      await f.release(fork.sessionId);
      assert.equal(f.ctx.agents.get(fork.sessionId), undefined, 'fork handles remain with the same native owner');
    }
    await f.release(id); await f.release(id);
    assert.equal(f.ctx.agents.get(id), undefined);
    assert.equal(f.ctx.sessions.get(id), undefined);
    assert.equal(f.contextSources.has(id), false);
    await f.create(id);
    const restored = await f.driver.history(id);
    assert.deepEqual(restored.events.slice(0, before.events.length), before.events, 'release preserves the native persisted transcript');
    await f.release(id);
    assert.deepEqual(f.ctx.agents.list().map(a => a.id), [survivor]);
    if (global.gc && index % 4 === 3) {
      global.gc();
      t.diagnostic(JSON.stringify({ releasedHistories: index + 1, heapUsed: process.memoryUsage().heapUsed, nativeAgents: f.ctx.agents.list().length }));
    }
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.configurationQueues.size, 0, 'settled configuration chains do not retain every former session');
  await f.release(survivor);
});

test('in-flight child materialization rejects release before its handle is published', { timeout: 15000 }, async t => {
  const f = await fixture(t), id = await f.create();
  const pending = Promise.withResolvers(), entered = Promise.withResolvers();
  t.after(() => pending.resolve());
  const remove = f.ctx.subagents.registerProvider({ name: 'pending-release-fixture',
    capabilities: {}, async prepareContinuable() { entered.resolve(); await pending.promise; return {}; } });
  t.after(remove);
  const starting = f.ctx.subagents.startActivation({ provider: 'pending-release-fixture', label: 'pending fixture',
    request: { parent: f.ctx.agents.get(id), prompt: [{ type: 'text', text: 'Explain the fixture without tools.' }] },
    signal: new AbortController().signal, delivery: 'caller' });
  await entered;
  await assert.rejects(f.release(id), /materialization/);
  pending.resolve();
  const activation = await starting; await activation.result;
  await f.release(id);
  assert.equal(f.ctx.agents.list().length, 0);
});

test('active root and owned background job are rejected without cancellation', { timeout: 15000 }, async t => {
  const f = await fixture(t), id = await f.create();
  const entered = f.block();
  const running = f.driver.prompt(id, 'Explain the fixture without tools.');
  await entered;
  await assert.rejects(f.release(id), /active/);
  assert.ok(f.ctx.agents.get(id));
  f.unblock(); await running;
  const done = Promise.withResolvers(); let cancellations = 0;
  f.ctx.jobs.start({ kind: 'bash', label: 'isolated pending producer', owner: id,
    run: () => ({ cancel() { cancellations++; done.resolve({ status: 'killed' }); }, done: done.promise }) });
  await assert.rejects(f.release(id), /active/);
  assert.equal(cancellations, 0);
  done.resolve({ status: 'completed', result: 'fixture complete' });
  await new Promise(resolve => setImmediate(resolve));
  await f.driver.prompt(id, 'Acknowledge the completed fixture job.');
  await f.release(id);
  assert.equal(cancellations, 0);
});

test('active child prevents parent release; idle child drains without touching another tree', { timeout: 20000 }, async t => {
  const f = await fixture(t), id = await f.create(), other = await f.create();
  const parent = f.ctx.agents.get(id);
  const entered = f.block();
  const activation = await f.ctx.subagents.startActivation({ provider: 'spawn', label: 'release boundary fixture',
    request: { parent, prompt: [{ type: 'text', text: 'Explain a fixture concept without tools.' }] },
    signal: new AbortController().signal, delivery: 'caller' });
  await entered;
  await assert.rejects(f.release(id), /active subagents/);
  assert.ok(f.ctx.agents.get(id)); assert.ok(f.ctx.agents.get(activation.childId));
  f.unblock(); await activation.result;
  await f.release(id);
  assert.equal(f.ctx.agents.get(id), undefined);
  assert.equal(f.ctx.agents.get(activation.childId), undefined);
  assert.ok(f.ctx.agents.get(other));
  await f.release(other);
});

test('actual lazy ACP server rejects deletion of an owned job before persisting a tombstone', { timeout: 15000 }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-release-acp-'));
  const store = await openStore(path.join(root, 'backend'));
  await store.update(state => {
    state.providers = [{ id: 'custom_fixture', engine: 'openai_compatible', apiUrl: 'http://127.0.0.1:9', requiresAuth: false, models: ['fixture'] }];
    state.defaults = { providerId: 'custom_fixture', modelId: 'fixture' };
    state.preferences = { gooseMode: 'workspace-write' };
  });
  const secret = 'isolated-release-admission';
  const app = await createCompatServer({ dataDir: store.directory, secret });
  const url = await app.listen();
  const socket = new WebSocket(url.replace(/^http/, 'ws') + '/acp?token=' + secret);
  const done = Promise.withResolvers();
  t.after(async () => { done.resolve({ status: 'completed' }); socket.close(); await app.close(); delete globalThis[observer]; });
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  let seq = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data), request = pending.get(message.id);
    if (request) { pending.delete(message.id); clearTimeout(request.timer); message.error ? request.reject(new Error(message.error.message)) : request.resolve(message.result); }
  });
  const rpc = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('ACP fixture request timed out')); }, 10000);
    pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
  });
  await rpc('initialize', { protocolVersion: 1, clientCapabilities: {} });
  const { sessionId } = await rpc('session/new', { cwd: root, mcpServers: [], _meta: { enabledExtensions: ['developer'] } });
  const { ctx } = globalThis[observer];
  let cancelled = 0;
  ctx.jobs.start({ kind: 'bash', label: 'isolated active job', owner: sessionId,
    run: () => ({ done: done.promise, cancel() { cancelled++; done.resolve({ status: 'killed' }); } }) });
  await assert.rejects(rpc('session/delete', { sessionId }), /active/);
  assert.equal(cancelled, 0);
  const persisted = await openStore(store.directory);
  assert.ok(persisted.readSession(sessionId), 'busy admission must preserve visible persisted history');
  assert.equal(persisted.pendingSessionDeletions().length, 0);
});
