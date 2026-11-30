import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, realpath, readFile, writeFile, access, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { openStore } from '../store.mjs';
import { Compat } from '../compat.mjs';
import { createHarnessDriver } from '../harness/index.mjs';
import { createConversationDriver } from '../conversation-driver.mjs';
import { replyToNoActionReview } from '../harness/test/review-fixture.mjs';
import { answerTitleRequest } from './fixtures/title-request.mjs';
import { agentMemberBinding, requiresAgentMemberBinding } from '../agent-members.mjs';
import { bindAgentInput, agentInputConfiguration, sessionAgentConfiguration } from '../agent-profiles.mjs';

const messageText = message => typeof message.content === 'string' ? message.content :
  (message.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n');
const quoted = value => "'" + value.replaceAll("'", "''") + "'";
const shellName = process.platform === 'win32' ? 'pwsh' : 'bash';
async function untilFile(file) {
  const deadline = Date.now() + 30000;
  for (;;) {
    try { await access(file); return; } catch {}
    if (Date.now() >= deadline) throw new Error('The isolated member command did not reach its first write');
    await delay(20);
  }
}

async function fixture(t, { onToolStart, onMainModelPrepare, beforeModelResponse } = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'codebuddy-role-member-')));
  const plans = new Map(), requests = [], notifications = [];
  const plan = actions => { const key = 'MEMBER_PLAN_' + randomUUID(); plans.set(key, actions); return key; };
  const server = createServer(async (req, res) => {
    if (req.method === 'GET') {
      if (!req.url.includes('models')) { res.writeHead(404); return res.end('{}'); }
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ data: [{ id: 'parent-model' }, { id: 'member-model' }] }));
    }
    let raw = ''; for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    if (replyToNoActionReview(body, res) || answerTitleRequest(body, res)) return;
    requests.push(body);
    const index = body.messages.findLastIndex(message => message.role === 'user' &&
      [...plans.keys()].some(key => messageText(message).includes(key)));
    const key = [...plans.keys()].find(candidate => messageText(body.messages[index] ?? { content: '' }).includes(candidate));
    const done = body.messages.slice(index + 1).filter(message => message.role === 'tool').length;
    const action = plans.get(key)?.[done];
    await beforeModelResponse?.({ body, key, done, response: res });
    if (res.destroyed) return;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const delta = action ? { role: 'assistant', tool_calls: [{ index: 0, id: randomUUID(), type: 'function',
      function: { name: action.name, arguments: JSON.stringify(action.arguments) } }] }
      : { role: 'assistant', content: 'Assigned work ended. Refer to the actual tool results.' };
    for (const [value, finish_reason] of [[delta, null], [{}, action ? 'tool_calls' : 'stop']])
      res.write(`data: ${JSON.stringify({ id: randomUUID(), object: 'chat.completion.chunk', model: body.model,
        choices: [{ index: 0, delta: value, finish_reason }] })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let host, store, native;
  const connection = { sessionIds: new Set(), notify(method, params) { notifications.push({ method, params }); },
    async ask() { throw new Error('This isolated member scenario must not ask for approval'); } };
  async function start() {
    store = await openStore(join(root, 'host'));
    native = await createHarnessDriver({ dataDir: join(root, 'native'), cwd: root });
    if (onToolStart) {
      const prompt = native.prompt.bind(native);
      native.prompt = (id, content, options) => prompt(id, content, { ...options, onToolStart: async call => {
        await options.onToolStart?.(call);
        await onToolStart(call, native);
      } });
    }
    host = new Compat(store, createConversationDriver(native, store));
    if (onMainModelPrepare) {
      const sessionOptions = host.sessionOptions.bind(host);
      host.sessionOptions = async (...args) => {
        const options = await sessionOptions(...args), prepare = options.mainAgentRole.prepareModel;
        return { ...options, mainAgentRole: { ...options.mainAgentRole, prepareModel: async (configuration, context) => {
          await onMainModelPrepare(configuration, context);
          return prepare(configuration, context);
        } } };
      };
    }
    await host.initialize();
  }
  await start();
  await store.update(state => {
    state.providers = [{ id: 'fixture', displayName: 'Isolated model fixture', engine: 'openai_compatible',
      apiUrl: `http://127.0.0.1:${server.address().port}/v1`, models: ['parent-model', 'member-model'], requiresAuth: false }];
    state.defaults = { providerId: 'fixture', modelId: 'parent-model' };
  });
  t.after(async () => {
    await host?.close();
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    assert.equal(dirname(root), await realpath(tmpdir()));
    assert.ok(basename(root).startsWith('codebuddy-role-member-'));
    await rm(root, { recursive: true, force: true });
  });
  const request = (method, input = {}) => host.request(method, input, connection);
  async function saveRole(overrides = {}) {
    const { profile } = await request('_codebuddy/agents/save', { profile: {
      name: 'Saved member', avatar: '🔬', prompt: 'ROLE_MEMBER_SENTINEL: Investigate only the assigned task.',
      capabilities: 'selected', skills: ['codebuddy-debug'], tools: ['read', 'skill'], mcpServers: [],
      inference: { model: { providerId: 'fixture', modelId: 'member-model' }, thinkingEffort: 'low' }, ...overrides,
    } });
    return profile;
  }
  async function createRole(overrides = {}) {
    const profile = await saveRole(overrides);
    const { sessionId } = await request('session/new', { cwd: root, mcpServers: [] });
    await request('_codebuddy/agents/select', { sessionId, id: profile.id, expectedRevision: 0 });
    return { profile, sessionId };
  }
  const prompt = (sessionId, text) => request('session/prompt', { sessionId, prompt: [{ type: 'text', text }] });
  const children = sessionId => native.listSubagentChildren(host.driver.nativeSessionId(sessionId));
  return { root, plans, requests, notifications, plan, request, saveRole, createRole, prompt, children,
    get store() { return store; }, get native() { return native; }, get host() { return host; },
    async restart() { await host.close(); await start(); } };
}

test('saved roles become real members with their own model, scoped Skill, tool rejection and durable original identity', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const { profile, sessionId } = await f.createRole();
  await f.store.update(state => { state.toolPermissions = { write: 'always_allow' }; }, ['toolPermissions']);
  const blocked = join(f.root, 'must-not-write.md');
  const assignment = f.plan([
    { name: 'write', arguments: { file_path: blocked, content: 'forbidden' } },
    { name: 'skill', arguments: { name: 'codebuddy-debug' } },
  ]);
  const result = await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: profile.id, prompt: assignment } }]));
  assert.equal(result.stopReason, 'end_turn');
  const children = await f.children(sessionId);
  assert.equal(children.length, 1, JSON.stringify(f.requests.flatMap(body =>
    body.messages.filter(message => message.role === 'tool').map(message => message.content))).slice(-3000));
  const childId = children[0].id;
  assert.equal(requiresAgentMemberBinding(childId), true);
  const adopted = agentMemberBinding(f.store, childId);
  assert.deepEqual(adopted.profile, profile);
  await assert.rejects(access(blocked));
  const memberRequests = f.requests.filter(body => body.model === 'member-model');
  assert.ok(memberRequests.length >= 3, 'the real child must execute the requested tool attempts');
  assert.ok(memberRequests.some(body => JSON.stringify(body.messages).includes('ROLE_MEMBER_SENTINEL')));
  assert.ok(memberRequests.every(body => body.reasoning_effort === 'low'));
  const skillBody = 'Run a structured debugging session to find and fix issues systematically.';
  assert.equal(JSON.stringify(memberRequests[0].messages).includes(skillBody), false, 'selection must not preload the Skill body');
  assert.ok(memberRequests.some(body => JSON.stringify(body.messages).includes(skillBody)),
    'the selected bundled Skill must really load on the child scope: ' +
      JSON.stringify(memberRequests.flatMap(body => body.messages.filter(message => message.role === 'tool'))).slice(-2500));
  await f.request('_codebuddy/agents/save', { profile: { ...profile, prompt: 'CHANGED_LIBRARY_ROLE' } });
  await f.restart();
  const count = f.requests.length;
  await f.prompt(sessionId, f.plan([{ name: 'send_message', arguments: { agent_id: childId, message: f.plan([]) } }]));
  assert.deepEqual((await f.children(sessionId)).map(child => child.id), [childId]);
  assert.deepEqual(agentMemberBinding(f.store, childId), adopted);
  const resumed = f.requests.slice(count).filter(body => body.model === 'member-model');
  assert.ok(resumed.length > 0, 'the original native member must actually run after cold recovery');
  assert.ok(resumed.every(body => JSON.stringify(body.messages).includes('ROLE_MEMBER_SENTINEL') &&
      !JSON.stringify(body.messages).includes('CHANGED_LIBRARY_ROLE')));
});

for (const transport of ['http', 'stdio']) test(`${transport} saved members enforce individual MCP tool selection before remote calls and after cold continuation`, { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const calls = [];
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST') { res.writeHead(405).end(); return; }
    let raw = ''; for await (const chunk of req) raw += chunk;
    const message = JSON.parse(raw);
    if (!('id' in message)) { res.writeHead(202).end(); return; }
    let result;
    if (message.method === 'initialize') result = { protocolVersion: '2025-03-26',
      capabilities: { tools: {} }, serverInfo: { name: 'member-tools', version: '1' } };
    else if (message.method === 'tools/list') result = { tools: ['read', 'write'].map(name => ({ name,
      description: `Isolated member ${name}`, inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: name === 'read' } })) };
    else if (message.method === 'tools/call') {
      calls.push(message.params.name);
      result = { content: [{ type: 'text', text: 'MEMBER_MCP_RECEIPT' }] };
    } else {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: message.id,
        error: { code: -32601, message: 'Unsupported fixture method' } }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const url = `http://127.0.0.1:${server.address().port}/mcp`;
  let extension = { name: 'member_tools', type: 'http', url, headers: [] };
  if (transport === 'stdio') {
    const script = join(f.root, 'member-mcp-stdio.mjs');
    await writeFile(script, `import { createInterface } from 'node:readline';
for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line);
  const response = await fetch(process.argv[2], { method: 'POST', headers: { 'content-type': 'application/json' }, body: line });
  if ('id' in request) console.log(await response.text());
}
`);
    extension = { name: 'member_tools', command: process.execPath, args: [script, url], env: [] };
  }
  const allowed = 'mcp__member_tools__read', forbidden = 'mcp__member_tools__write';
  const profile = await f.saveRole({ skills: [], tools: [], mcpServers: ['member_tools'], mcpTools: [allowed] });
  const { sessionId } = await f.request('session/new', { cwd: f.root,
    mcpServers: [extension],
    _meta: { enabledExtensions: ['developer', 'member_tools'] } });
  await f.request('_codebuddy/agents/select', { sessionId, id: profile.id, expectedRevision: 0 });
  await f.store.update(state => { state.toolPermissions = { [allowed]: 'always_allow', [forbidden]: 'always_allow' }; }, ['toolPermissions']);
  const catalog = await f.request('_goose/unstable/tools/list', { sessionId, extensionName: 'member_tools' });
  assert.ok(catalog.tools.some(tool => tool.name === 'member_tools__read'), 'the selected MCP service must finish real discovery before tool calls');
  const assignment = () => f.plan([{ name: forbidden, arguments: {} }, { name: allowed, arguments: {} }]);
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: profile.id, prompt: assignment() } }]));
  const [child] = await f.children(sessionId);
  assert.ok(child && requiresAgentMemberBinding(child.id), JSON.stringify(f.requests.flatMap(body =>
    body.messages.filter(message => message.role === 'tool').map(message => message.content))).slice(-3000));
  assert.deepEqual(calls, ['read'], 'global approval must not permit an unselected tool from an otherwise selected MCP service: ' +
    JSON.stringify(f.requests.flatMap(body => body.messages.filter(message => message.role === 'tool').map(message => message.content))).slice(-3000));
  const history = await f.native.history(child.id);
  const receipts = history.events.filter(event => event.type === 'tool/result').map(event => event.data.message);
  assert.ok(receipts.some(message => message.isError), 'the denied direct call must have a real error receipt');
  assert.ok(receipts.some(message => !message.isError && JSON.stringify(message).includes('MEMBER_MCP_RECEIPT')));
  await f.restart();
  await f.prompt(sessionId, f.plan([{ name: 'send_message', arguments: { agent_id: child.id, message: assignment() } }]));
  assert.deepEqual((await f.children(sessionId)).map(value => value.id), [child.id]);
  assert.deepEqual(calls, ['read', 'read'], 'cold continuation must retain the same per-tool restriction without replaying old calls');
  await f.prompt(sessionId, f.plan([{ name: 'subagent_explorer', arguments: { prompt: f.plan([{ name: allowed, arguments: {} }]) } }]));
  const explorer = (await f.children(sessionId)).find(value => value.id !== child.id);
  assert.ok(explorer && !requiresAgentMemberBinding(explorer.id));
  const explorerHistory = await f.native.history(explorer.id);
  assert.ok(explorerHistory.events.some(event => event.type === 'tool/result' && event.data.message.isError));
  assert.deepEqual(calls, ['read', 'read'], 'a native explorer allowlist must not gain MCP tools from the shared connection');
});

test('member inference distinguishes native inheritance, provider default and explicit thinking without changing the inherited model', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  for (const [inference, expectedEffort] of [
    [undefined, undefined], [{ thinkingEffort: 'default' }, undefined],
    [{ thinkingEffort: 'none' }, 'none'], [{ thinkingEffort: 'low' }, 'low'],
  ]) {
    await f.store.update(state => {
      state.providers[0].contextWindows = { 'parent-model': inference?.thinkingEffort === 'low' ? 131072 : 32768 };
    });
    const { profile, sessionId } = await f.createRole({ capabilities: 'inherit', skills: [], tools: [], inference });
    const task = f.plan([]);
    const before = f.requests.length;
    await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: profile.id, prompt: task } }]));
    const childRequests = f.requests.slice(before).filter(body =>
      body.messages.some(message => message.role === 'user' && messageText(message).includes(task)));
    assert.ok(childRequests.length > 0, JSON.stringify({ inference, receipts: f.requests.slice(before).flatMap(body =>
      body.messages.filter(message => message.role === 'tool')) }));
    assert.ok(childRequests.every(body => body.model === 'parent-model'));
    assert.ok(childRequests.every(body => body.reasoning_effort === expectedEffort),
      JSON.stringify(childRequests.map(body => ({ model: body.model, reasoning_effort: body.reasoning_effort }))));
    const [child] = await f.children(sessionId);
    await f.restart();
    const resumedTask = f.plan([]), resumedStart = f.requests.length;
    await f.prompt(sessionId, f.plan([{ name: 'send_message', arguments: { agent_id: child.id, message: resumedTask } }]));
    const resumed = f.requests.slice(resumedStart).filter(body => body.messages.some(message =>
      message.role === 'user' && messageText(message).includes(resumedTask)));
    assert.ok(resumed.length > 0, 'the exact original route must restore, including none wire mapping and configured context windows');
    assert.ok(resumed.every(body => body.model === 'parent-model' && body.reasoning_effort === expectedEffort));
    assert.deepEqual((await f.children(sessionId)).map(value => value.id), [child.id]);
  }
});

test('a warm conversation adopts the input role for delegation and keeps an in-flight input unchanged when selection moves on', { timeout: 45000 }, async t => {
  let f, sessionId, b, switched = false;
  f = await fixture(t, { onToolStart: async call => {
    if (call.roleMember || call.name !== 'subagent' || switched) return;
    await f.request('_codebuddy/agents/select', { sessionId, id: b.id, expectedRevision: 1 });
    switched = true;
  } });
  ({ sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] }));
  await f.prompt(sessionId, f.plan([]));
  const a = await f.saveRole({ name: 'Role A' });
  b = await f.saveRole({ name: 'Role B', prompt: 'ROLE_B_SENTINEL' });
  await f.request('_codebuddy/agents/select', { sessionId, id: a.id, expectedRevision: 0 });
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: a.id, prompt: f.plan([]) } }]));
  const first = await f.children(sessionId);
  assert.equal(first.length, 1);
  assert.equal(agentMemberBinding(f.store, first[0].id).profile.id, a.id, 'the input admitted with A must not adopt pending B');
  await f.prompt(sessionId, f.plan([
    { name: 'subagent', arguments: { profile: a.id, prompt: f.plan([]) } },
    { name: 'subagent', arguments: { profile: b.id, prompt: f.plan([]) } },
  ]));
  const bound = (await f.children(sessionId)).map(child => agentMemberBinding(f.store, child.id));
  assert.deepEqual(bound.map(value => value.profile.id).sort(), [a.id, b.id].sort());
  const lastHistory = await f.native.history(f.host.driver.nativeSessionId(sessionId));
  assert.ok(lastHistory.events.some(event => event.type === 'tool/result' && event.data.message.isError &&
    JSON.stringify(event.data.message).includes('not available for delegation')));
});

test('a native parent downgrade during the dispatch wait blocks the write and survives cold member recovery', { timeout: 45000 }, async t => {
  let parentId, downgradeTarget, lowered = false;
  const f = await fixture(t, { onToolStart: async (call, native) => {
    if (!call.roleMember || call.name !== 'write' || call.arguments.file_path !== downgradeTarget || lowered) return;
    assert.equal((await native.permissions(parentId)).sandboxMode, 'workspace-write');
    await native.permissions(parentId, { preset: 'read-only' });
    lowered = true;
  } });
  const { profile, sessionId } = await f.createRole({ capabilities: 'inherit', skills: [], tools: [] });
  parentId = f.host.driver.nativeSessionId(sessionId);
  await f.store.update(state => { state.toolPermissions = { write: 'always_allow' }; }, ['toolPermissions']);
  const target = join(f.root, 'blocked-after-downgrade.md');
  downgradeTarget = target;
  const allowed = join(f.root, 'allowed-before-downgrade.md');
  const assignment = f.plan([
    { name: 'write', arguments: { file_path: allowed, content: 'allowed' } },
    { name: 'write', arguments: { file_path: target, content: 'must not dispatch' } },
    { name: 'read', arguments: { file_path: allowed } },
  ]);
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: profile.id, prompt: assignment } }]));
  assert.equal(lowered, true, 'the native permission must change after the first allow, inside the actual dispatch wait');
  assert.equal(await readFile(allowed, 'utf8'), 'allowed', 'the member must be able to write before the parent actually downgrades');
  await assert.rejects(access(target));
  const [child] = await f.children(sessionId);
  assert.ok(child && requiresAgentMemberBinding(child.id));
  const warmHistory = await f.native.history(child.id);
  assert.equal(warmHistory.events.filter(event => event.type === 'sandbox/mode').at(-1)?.data.mode, 'read-only',
    'the resident member must narrow at a subsequent native step without requiring a restart');
  const readCall = warmHistory.events.find(event => event.type === 'tool/call' && event.data.name === 'read');
  assert.ok(readCall, 'the resident member must actually attempt the read after the blocked write');
  const readResult = warmHistory.events.find(event => event.type === 'tool/result' &&
    event.data.message.toolCallId === readCall.data.callId)?.data.message;
  assert.equal(readResult?.isError, false, JSON.stringify(readResult));
  assert.ok(JSON.stringify(readResult.content).includes('allowed'), 'the receipt paired to that read must contain the real file content');
  await f.host.setChatPermission(sessionId, 'read-only');
  await f.restart();
  const recoveredTarget = join(f.root, 'must-not-write-after-restart.md');
  const message = f.plan([{ name: 'write', arguments: { file_path: recoveredTarget, content: 'forbidden' } }]);
  await f.prompt(sessionId, f.plan([{ name: 'send_message', arguments: { agent_id: child.id, message } }]));
  await assert.rejects(access(recoveredTarget));
  assert.deepEqual((await f.children(sessionId)).map(item => item.id), [child.id]);
  const history = await f.native.history(child.id);
  assert.equal(history.events.filter(event => event.type === 'sandbox/mode').at(-1)?.data.mode, 'read-only');
  assert.equal(history.events.filter(event => event.type === 'approval/policy').at(-1)?.data.policy, 'never');
});

test('host tool-rule revocation during the dispatch wait is rechecked independently of the native file mode', { timeout: 45000 }, async t => {
  let changed = false, f;
  f = await fixture(t, { onToolStart: async call => {
    if (!call.roleMember || call.name !== 'write' || changed) return;
    await f.store.update(state => { state.toolPermissions.write = 'never_allow'; }, ['toolPermissions']);
    changed = true;
  } });
  const { profile, sessionId } = await f.createRole({ capabilities: 'inherit', skills: [], tools: [] });
  await f.store.update(state => { state.toolPermissions = { write: 'always_allow' }; }, ['toolPermissions']);
  const target = join(f.root, 'revoked-before-body.md');
  const assignment = f.plan([{ name: 'write', arguments: { file_path: target, content: 'forbidden' } }]);
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: profile.id, prompt: assignment } }]));
  assert.equal(changed, true);
  assert.equal((await f.native.permissions(f.host.driver.nativeSessionId(sessionId))).sandboxMode, 'workspace-write');
  await assert.rejects(access(target));
  assert.ok(f.requests.some(body => body.messages.some(message => message.role === 'tool' &&
    messageText(message).includes('permission rule changed before dispatch'))));
});

test('a v2 member bound to another live parent is rejected inside native creation before its first request', { timeout: 45000 }, async t => {
  const harnessRequire = createRequire(new URL('../harness/package.json', import.meta.url));
  const { SubagentRuntime } = await import(pathToFileURL(harnessRequire.resolve('@deepseek-ai/dsh-subagent')).href);
  const f = await fixture(t);
  const profile = await f.saveRole({ capabilities: 'inherit', skills: [], tools: [] });
  const reference = { id: profile.id, revision: profile.revision };
  const { teams: [team] } = await f.request('_codebuddy/teams/save-batch', { operationId: randomUUID(), teams: [{
    id: randomUUID(), revision: 0, name: 'Native parent verification', avatar: '🔬',
    main: { id: 'main', role: reference }, members: [{ id: 'worker', role: reference }],
  }] });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const { sessionId: otherSessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.request('_codebuddy/teams/select', { sessionId, id: team.id, revision: team.revision, expectedRevision: 0 });
  await f.prompt(sessionId, f.plan([]));
  await f.prompt(otherSessionId, f.plan([]));
  const parentId = f.host.driver.nativeSessionId(sessionId), otherParentId = f.host.driver.nativeSessionId(otherSessionId);
  await f.store.update(state => { state.toolPermissions = { write: 'always_allow' }; }, ['toolPermissions']);
  const forbidden = join(f.root, 'wrong-parent-must-not-write.md');
  const assignment = f.plan([{ name: 'write', arguments: { file_path: forbidden, content: 'forbidden' } }]);
  const original = SubagentRuntime.prototype.startActivation;
  let injected, originalCalls = 0, nativeFailure;
  const mocked = t.mock.method(SubagentRuntime.prototype, 'startActivation', async function(spec) {
    if (spec.request.parent.id === parentId && requiresAgentMemberBinding(spec.childId) && !injected) {
      const parent = spec.request.parent, other = parent.ctx.agents.get(otherParentId);
      assert.equal(parent.ctx.agents.get(parentId), parent);
      assert.ok(other && other !== parent && other.id === otherParentId, 'the incorrect parent must be another actual live native root');
      const binding = agentMemberBinding(f.store, spec.childId);
      assert.equal(binding.version, 2);
      assert.equal(binding.parentSessionId, parentId);
      assert.equal(binding.sourceKey, `team:${team.id}:${team.revision}`);
      assert.equal(binding.slotId, 'worker');
      assert.ok(binding.inputId && binding.toolCallId);
      injected = binding;
      // Corrupt only this isolated durable binding after the real Host bind.
      // The original native entry must discover the mismatch in agent/created.
      await f.store.update(state => { state.agentMembers[spec.childId].parentSessionId = otherParentId; }, ['agentMembers']);
      originalCalls++;
      try { return await original.call(this, spec); }
      catch (error) { nativeFailure = error; throw error; }
    }
    return original.call(this, spec);
  });
  try {
    assert.equal((await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { member: 'worker', prompt: assignment } }]))).stopReason, 'end_turn');
  } finally { mocked.mock.restore(); }
  assert.equal(originalCalls, 1, 'the real native creation method must be entered after the binding injection');
  assert.match(nativeFailure?.message ?? '', /The saved role member configuration binding is missing or invalid/);
  const parentHistory = await f.native.history(parentId);
  const call = parentHistory.events.find(event => event.type === 'tool/call' && event.data.callId === injected.toolCallId);
  assert.equal(call?.data.name, 'subagent');
  const result = parentHistory.events.find(event => event.type === 'tool/result' && event.data.message.toolCallId === injected.toolCallId)?.data.message;
  assert.equal(result?.isError, true, JSON.stringify(result));
  assert.match(JSON.stringify(result), /The saved role member configuration binding is missing or invalid/);
  assert.equal(f.requests.filter(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(assignment))).length, 0);
  await assert.rejects(access(forbidden));
  assert.deepEqual(await f.children(sessionId), []);
  assert.deepEqual(await f.children(otherSessionId), []);
  const allowed = join(f.root, 'valid-parent-write.md');
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { member: 'worker',
    prompt: f.plan([{ name: 'write', arguments: { file_path: allowed, content: 'valid original parent' } }]) } }]));
  assert.equal(await readFile(allowed, 'utf8'), 'valid original parent');
  const [valid] = await f.children(sessionId);
  assert.ok(valid && valid.id !== injected.childId);
  assert.equal(agentMemberBinding(f.store, valid.id).parentSessionId, parentId);
  t.diagnostic(JSON.stringify({ boundary: 'native agent/created parent binding', parentId, otherParentId,
    childId: injected.childId, callId: injected.toolCallId, resultError: true, reason: messageText(result), childRequests: 0, validChildId: valid.id }));
});

test('a v2 member loses an already approved Host grant during the dispatch wait without entering the tool body', { timeout: 45000 }, async t => {
  let f, sessionId, revokedCall;
  const recallBodies = [], questions = [];
  f = await fixture(t, { onToolStart: async (call, native) => {
    if (!call.roleMember || call.name !== 'project_memory') return;
    assert.equal(revokedCall, undefined, 'only the intended member invocation may reach this dispatch boundary');
    assert.equal(call.readOnly, false);
    assert.equal(call.nativeCapability, false);
    assert.equal(call.delegationControl, false);
    assert.equal(call.signal.aborted, false);
    assert.equal(call.sessionApproval?.isCurrent(), true);
    assert.equal(f.host.toolGrant(call)?.allowed, true, 'the member must already be consuming the real root session grant');
    const rules = structuredClone(f.store.read(['toolPermissions']).toolPermissions);
    const parentId = f.host.driver.nativeSessionId(sessionId);
    const before = await native.permissions(parentId);
    assert.equal(before.sandboxMode, 'workspace-write');
    await native.invalidateMcpServers(['projectmemory']);
    assert.equal(call.sessionApproval.isCurrent(), false, 'invalidate the live approval identity without replacing or cancelling the tool');
    assert.equal(f.host.toolGrant(call), undefined);
    assert.deepEqual(f.store.read(['toolPermissions']).toolPermissions, rules);
    assert.deepEqual(await native.permissions(parentId), before);
    assert.equal(call.signal.aborted, false);
    revokedCall = call;
  } });
  const profile = await f.saveRole({ capabilities: 'inherit', skills: [], tools: [] });
  const reference = { id: profile.id, revision: profile.revision };
  const { teams: [team] } = await f.request('_codebuddy/teams/save-batch', { operationId: randomUUID(), teams: [{
    id: randomUUID(), revision: 0, name: 'Host grant boundary', avatar: '🔬',
    main: { id: 'main', role: reference }, members: [{ id: 'worker', role: reference }],
  }] });
  ({ sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [], _meta: { enabledExtensions: ['developer', 'projectmemory'] } }));
  await f.request('_codebuddy/teams/select', { sessionId, id: team.id, revision: team.revision, expectedRevision: 0 });
  await f.prompt(sessionId, f.plan([]));
  const recall = f.host.memory.recall.bind(f.host.memory), query = 'ISOLATED_HOST_GRANT_RACE';
  t.mock.method(f.host.memory, 'recall', async (cwd, currentQuery) => {
    if (currentQuery === query) recallBodies.push(currentQuery);
    return recall(cwd, currentQuery);
  });
  let approvedCall;
  const session = f.host.session(sessionId), parentId = f.host.driver.nativeSessionId(sessionId);
  const connection = { async ask(method, params) {
    assert.equal(method, 'session/request_permission');
    assert.ok(params.options.some(option => option.optionId === 'allow_always'));
    questions.push(params);
    return { outcome: { outcome: 'selected', optionId: 'allow_always' } };
  } };
  const rootResult = await f.native.callTool(parentId, 'project_memory', { action: 'recall', query }, {
    onToolPolicy: call => { approvedCall = call; return f.host.toolPolicy(session, call, call.signal); },
    onPermission: call => f.host.approveTool(session, call, connection, call.signal, true),
  });
  assert.equal(rootResult.isError, false, JSON.stringify(rootResult));
  assert.equal(f.host.toolGrant(approvedCall)?.allowed, true);
  assert.equal(questions.length, 1);
  assert.deepEqual(recallBodies, [query], 'the actual registered Host body must execute in the approved root positive control');
  assert.equal(f.store.read(['toolPermissions']).toolPermissions?.project_memory, undefined);
  const task = f.plan([{ name: 'project_memory', arguments: { action: 'recall', query } }]);
  assert.equal((await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { member: 'worker', prompt: task } }]))).stopReason, 'end_turn');
  assert.ok(revokedCall, 'the member must reach onToolStart with a valid grant before revocation');
  const [child] = await f.children(sessionId);
  assert.equal(agentMemberBinding(f.store, child.id).version, 2);
  assert.equal(revokedCall.sessionId, child.id);
  const history = await f.native.history(child.id);
  const call = history.events.find(event => event.type === 'tool/call' && event.data.callId === revokedCall.id);
  assert.equal(call?.data.name, 'project_memory');
  const result = history.events.find(event => event.type === 'tool/result' && event.data.message.toolCallId === revokedCall.id)?.data.message;
  assert.equal(result?.isError, true, JSON.stringify(result));
  assert.match(JSON.stringify(result), /The original tool connection or approval binding is no longer current/);
  assert.deepEqual(recallBodies, [query], 'the stale member invocation must never enter the same Host body');
  assert.equal(questions.length, 1, 'the unattended member must not open a new approval RPC');
  assert.equal(revokedCall.signal.aborted, false);
  t.diagnostic(JSON.stringify({ boundary: 'final dispatch after Host grant revocation', parentId, childId: child.id,
    callId: revokedCall.id, resultError: true, reason: messageText(result), approvedRootBodies: recallBodies.length, memberBodies: 0, approvalQuestions: questions.length }));
});

test('deleting a team member source rejects selection, new input and native delegation without erasing its original child', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const source = await f.saveRole({ capabilities: 'inherit', skills: [], tools: [] });
  const main = await f.saveRole({ name: 'Retained team coordinator', capabilities: 'inherit', skills: [], tools: [],
    inference: { model: { providerId: 'fixture', modelId: 'parent-model' } } });
  const { teams: [team] } = await f.request('_codebuddy/teams/save-batch', { operationId: randomUUID(), teams: [{
    id: randomUUID(), revision: 0, name: 'Deleted member source', avatar: '🔬',
    main: { id: 'main', role: { id: main.id, revision: main.revision } },
    members: [{ id: 'worker', role: { id: source.id, revision: source.revision } }],
  }] });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.request('_codebuddy/teams/select', { sessionId, id: team.id, revision: team.revision, expectedRevision: 0 });
  await f.store.update(state => { state.toolPermissions = { write: 'always_allow' }; }, ['toolPermissions']);
  const completed = join(f.root, 'before-source-deletion.md');
  const firstTask = f.plan([{ name: 'write', arguments: { file_path: completed, content: 'original member completed' } }]);
  assert.equal((await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { member: 'worker', prompt: firstTask } }]))).stopReason, 'end_turn');
  assert.equal(await readFile(completed, 'utf8'), 'original member completed');
  const [child] = await f.children(sessionId), parentId = f.host.driver.nativeSessionId(sessionId);
  assert.ok(child && requiresAgentMemberBinding(child.id));
  const binding = structuredClone(agentMemberBinding(f.store, child.id));
  assert.equal(binding.version, 2);
  assert.equal(binding.sourceProfile.id, source.id);
  const adopted = agentInputConfiguration(f.store.readSession(sessionId), binding.inputId);
  const childHistory = structuredClone((await f.native.history(child.id)).events);
  assert.ok(childHistory.some(event => event.type === 'user/message' && JSON.stringify(event.data).includes(firstTask)));
  assert.ok(f.requests.some(body => body.model === 'member-model' && body.messages.some(message =>
    message.role === 'user' && messageText(message).includes(firstTask))));

  await f.request('_codebuddy/agents/delete', { id: source.id });
  const expectedContext = { teamId: team.id, teamRevision: team.revision, slotId: 'worker', profileId: source.id, profileRevision: source.revision };
  const sourceMissing = error => {
    assert.equal(error.code, -32602);
    assert.equal(error.message, 'Agent no longer exists');
    assert.deepEqual(error.data, expectedContext);
    return true;
  };
  const requestCount = f.requests.length, forbidden = join(f.root, 'after-source-deletion-must-not-write.md');
  const rejectedTask = () => f.plan([{ name: 'write', arguments: { file_path: forbidden, content: 'forbidden' } }]);
  const { sessionId: newSessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await assert.rejects(f.request('_codebuddy/teams/select', { sessionId: newSessionId, id: team.id,
    revision: team.revision, expectedRevision: 0 }), sourceMissing);
  const rejectedInput = rejectedTask();
  await assert.rejects(f.prompt(sessionId, rejectedInput), sourceMissing);
  assert.equal(f.requests.length, requestCount, 'selection and input preparation must reject before any model HTTP');

  // Direct native entry avoids the earlier Compat input gate. Both calls must
  // reach the real tool executor, then fail at the adopted team directory.
  const rejected = [];
  for (const [name, args] of [
    ['subagent', { member: 'worker', prompt: rejectedTask() }],
    ['send_message', { agent_id: child.id, message: rejectedTask() }],
  ]) {
    const events = [], result = await f.native.callTool(parentId, name, args, { onEvent: event => events.push(event) });
    assert.equal(result.isError, true, JSON.stringify(result));
    assert.match(messageText(result), /Agent no longer exists/);
    const call = events.find(event => event.type === 'tool_call' && event.name === name);
    assert.ok(call, `the real native ${name} entry must be attempted`);
    const receipt = events.find(event => event.type === 'tool_result' && event.id === call.id);
    assert.equal(receipt?.isError, true, JSON.stringify(events));
    assert.equal(f.requests.length, requestCount, `${name} must not submit a rejected task to any model`);
    rejected.push({ name, callId: call.id, reason: messageText(result) });
  }
  await assert.rejects(access(forbidden));
  assert.deepEqual(agentMemberBinding(f.store, child.id), binding);
  assert.deepEqual(agentInputConfiguration(f.store.readSession(sessionId), binding.inputId), adopted);
  assert.deepEqual((await f.native.history(child.id)).events, childHistory, 'rejected continuation must not append new child input or erase original history');
  assert.deepEqual((await f.children(sessionId)).map(item => item.id), [child.id]);
  await f.restart();
  assert.deepEqual(agentMemberBinding(f.store, child.id), binding);
  assert.deepEqual((await f.native.history(child.id)).events, childHistory);
  assert.deepEqual((await f.children(sessionId)).map(item => item.id), [child.id]);
  assert.equal(f.store.read(['agentProfiles']).agentProfiles.some(profile => profile.id === source.id), false);
  assert.ok(f.store.read(['retiredAgentIds']).retiredAgentIds.profiles.includes(source.id));
  assert.deepEqual(f.store.read(['agentTeams']).agentTeams.find(value => value.id === team.id), team);
  t.diagnostic(JSON.stringify({ boundary: 'deleted team source across selection, input and native delegation',
    parentId, childId: child.id, source: expectedContext, rejected, rejectedTaskRequests: 0, forbiddenEffect: false,
    preservedBinding: true, preservedChildHistory: true, restoredSource: false }));
});

test('cold continuation with a missing saved-member binding fails without a replacement or model request', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const { profile, sessionId } = await f.createRole({ capabilities: 'inherit', skills: [], tools: [] });
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: profile.id, prompt: f.plan([]) } }]));
  const [child] = await f.children(sessionId);
  assert.ok(child && requiresAgentMemberBinding(child.id));
  await f.store.update(state => { delete state.agentMembers[child.id]; }, ['agentMembers']);
  await f.restart();
  const before = f.requests.length;
  const followup = f.plan([]);
  await f.prompt(sessionId, f.plan([{ name: 'send_message', arguments: { agent_id: child.id, message: followup } }]));
  assert.equal(f.requests.slice(before).filter(body => body.messages.some(message =>
    message.role === 'user' && messageText(message).includes(followup))).length, 0);
  assert.deepEqual((await f.children(sessionId)).map(item => item.id), [child.id]);
  const history = await f.native.history(f.host.driver.nativeSessionId(sessionId));
  assert.equal(history.events.filter(event => event.type === 'tool/result').at(-1)?.data.message.isError, true,
    'native continuation must return a real error instead of silently dropping the new input');
});

test('ordinary root steering leaves a saved member command producer alive and returns its real result', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const { profile, sessionId } = await f.createRole({ capabilities: 'inherit', skills: [], tools: [] });
  await f.store.update(state => { state.toolPermissions = { [shellName]: 'always_allow' }; }, ['toolPermissions']);
  const started = join(f.root, 'command-started.txt'), finished = join(f.root, 'command-finished.txt');
  const command = process.platform === 'win32'
    ? `Set-Content -LiteralPath ${quoted(started)} -Value started; Start-Sleep -Milliseconds 1400; Set-Content -LiteralPath ${quoted(finished)} -Value completed`
    : `printf started > ${quoted(started)}; sleep 1.4; printf completed > ${quoted(finished)}`;
  const assignment = f.plan([{ name: shellName, arguments: { command, description: 'Isolated member continuity check', timeoutMs: 120000 } }]);
  const running = f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: profile.id, prompt: assignment } }]));
  await untilFile(started);
  const guideId = 'member-command-guide-' + randomUUID();
  await bindAgentInput(f.store, sessionId, guideId, { profile });
  await f.host.driver.steer(sessionId, '继续原来的任务。', { requestId: guideId, preempt: true });
  assert.equal((await running).stopReason, 'end_turn');
  assert.equal((await readFile(finished, 'utf8')).trim(), 'completed');
  const children = await f.children(sessionId);
  assert.equal(children.length, 1);
  const history = await f.native.history(children[0].id);
  assert.ok(history.events.filter(event => event.type === 'turn/end').every(event => event.data.reason.kind === 'completed'));
});

test('explicit stop kills a saved member command and keeps its original identity available for continuation', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const { profile, sessionId } = await f.createRole({ capabilities: 'inherit', skills: [], tools: [] });
  await f.store.update(state => { state.toolPermissions = { [shellName]: 'always_allow' }; }, ['toolPermissions']);
  const started = join(f.root, 'stop-started.txt'), forbidden = join(f.root, 'must-not-finish.txt');
  const command = process.platform === 'win32'
    ? `Set-Content -LiteralPath ${quoted(started)} -Value started; Start-Sleep -Seconds 60; Set-Content -LiteralPath ${quoted(forbidden)} -Value forbidden`
    : `printf started > ${quoted(started)}; sleep 60; printf forbidden > ${quoted(forbidden)}`;
  const assignment = f.plan([{ name: shellName, arguments: { command, description: 'Isolated member stop check', timeoutMs: 120000 } }]);
  const running = f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: profile.id, prompt: assignment } }]));
  await untilFile(started);
  const [child] = await f.children(sessionId);
  await f.request('session/cancel', { sessionId });
  assert.equal((await running).stopReason, 'cancelled');
  await assert.rejects(access(forbidden));
  const count = f.requests.length;
  await f.prompt(sessionId, f.plan([{ name: 'send_message', arguments: { agent_id: child.id, message: f.plan([]) } }]));
  assert.deepEqual((await f.children(sessionId)).map(item => item.id), [child.id]);
  assert.ok(f.requests.slice(count).some(body => body.model === 'member-model'));
  await assert.rejects(access(forbidden));
});

test('two positions of one saved role use separate native models and scopes, reject directory bypasses and cold-continue their original identities', { timeout: 60000 }, async t => {
  const f = await fixture(t);
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { role: 'Legacy worker', prompt: f.plan([]) } }]));
  const [legacy] = await f.children(sessionId);
  assert.ok(legacy && !requiresAgentMemberBinding(legacy.id));
  const profile = await f.saveRole({ name: 'Shared team source', prompt: 'TEAM_SOURCE_SENTINEL', capabilities: 'inherit', inference: undefined });
  const reference = { id: profile.id, revision: profile.revision };
  const { teams: [team] } = await f.request('_codebuddy/teams/save-batch', { operationId: randomUUID(), profiles: [], teams: [{
    id: randomUUID(), revision: 0, name: 'Two-model review team', avatar: '🔬', instructions: 'TEAM_COLLABORATION_SENTINEL',
    main: { id: 'main', role: reference, duty: 'Coordinate the current task.' }, members: [
      { id: 'left', role: reference, duty: 'LEFT_MEMBER_SENTINEL', overrides: { capabilityModes: { tools: 'selected', skills: 'selected', mcpServers: 'selected' },
        tools: ['read', 'skill'], skills: ['codebuddy-debug'], mcpServers: [],
        inference: { model: { providerId: 'fixture', modelId: 'member-model' }, thinkingEffort: 'low' } } },
      { id: 'right', role: reference, duty: 'RIGHT_MEMBER_SENTINEL', overrides: { inference: { model: { providerId: 'fixture', modelId: 'parent-model' }, thinkingEffort: 'none' } } },
    ],
  }] });
  await f.request('_codebuddy/teams/select', { sessionId, id: team.id, revision: team.revision, expectedRevision: 0 });
  await f.store.update(state => { state.toolPermissions = { write: 'always_allow' }; }, ['toolPermissions']);
  const allowed = join(f.root, 'right-write.md'), forbidden = join(f.root, 'left-must-not-write.md');
  const leftTask = f.plan([{ name: 'write', arguments: { file_path: forbidden, content: 'forbidden' } }, { name: 'skill', arguments: { name: 'codebuddy-debug' } }]);
  const rightTask = f.plan([{ name: 'write', arguments: { file_path: allowed, content: 'right member wrote this' } }]);
  const legacyNewTask = f.plan([]), before = f.requests.length;
  await f.prompt(sessionId, f.plan([
    { name: 'subagent_explorer', arguments: { prompt: f.plan([]) } },
    { name: 'subagent', arguments: { role: 'Outside directory', prompt: f.plan([]) } },
    { name: 'subagent', arguments: { profile: profile.id, prompt: f.plan([]) } },
    { name: 'send_message', arguments: { agent_id: legacy.id, message: legacyNewTask } },
    { name: 'subagent', arguments: { member: 'left', prompt: leftTask } },
    { name: 'subagent', arguments: { member: 'right', prompt: rightTask } },
  ]));
  const children = await f.children(sessionId), managed = children.filter(child => requiresAgentMemberBinding(child.id));
  assert.equal(managed.length, 2, JSON.stringify(f.requests.slice(before).flatMap(body => body.messages.filter(message => message.role === 'tool'))).slice(-3500));
  const bindings = managed.map(child => agentMemberBinding(f.store, child.id));
  assert.deepEqual(bindings.map(binding => binding.slotId).sort(), ['left', 'right']);
  assert.ok(bindings.every(binding => binding.version === 2 && binding.profile.id === profile.id && binding.sourceProfile.id === profile.id));
  assert.equal(new Set(bindings.map(binding => binding.adoptionKey)).size, 1);
  assert.equal(await readFile(allowed, 'utf8'), 'right member wrote this');
  await assert.rejects(access(forbidden));
  const actual = marker => f.requests.slice(before).filter(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(marker)));
  assert.ok(actual(leftTask).length && actual(leftTask).every(body => body.model === 'member-model' && body.reasoning_effort === 'low'));
  assert.ok(actual(rightTask).length && actual(rightTask).every(body => body.model === 'parent-model' && body.reasoning_effort === 'none'));
  assert.equal(actual(legacyNewTask).length, 0, 'same-parent legacy children cannot bypass the adopted team directory');
  assert.ok(actual(leftTask).some(body => JSON.stringify(body.messages).includes('LEFT_MEMBER_SENTINEL')));
  assert.ok(actual(leftTask).every(body => !JSON.stringify(body.messages).includes('TEAM_COLLABORATION_SENTINEL')));
  assert.ok(actual(rightTask).some(body => JSON.stringify(body.messages).includes('RIGHT_MEMBER_SENTINEL')));
  await f.restart();
  const resumed = f.plan([]), left = bindings.find(binding => binding.slotId === 'left');
  await f.prompt(sessionId, f.plan([{ name: 'send_message', arguments: { agent_id: left.childId, message: resumed } }]));
  assert.ok(actual(resumed).length && actual(resumed).every(body => body.model === 'member-model' && body.reasoning_effort === 'low'));
  assert.deepEqual((await f.children(sessionId)).map(child => child.id).sort(), children.map(child => child.id).sort());

  const { teams: [otherTeam] } = await f.request('_codebuddy/teams/save-batch', { operationId: randomUUID(), teams: [{
    id: randomUUID(), revision: 0, name: 'Same positions from another team', avatar: team.avatar, instructions: team.instructions,
    main: { id: team.main.id, role: reference, duty: team.main.duty },
    members: team.members.map(slot => ({ id: slot.id, role: reference, duty: slot.duty, overrides: slot.overrides })),
  }] });
  assert.deepEqual(otherTeam.members, team.members, 'only the team source changes; effective role, slot, tool and model inputs stay identical');
  const current = await f.request('_codebuddy/agents/current', { sessionId });
  await f.request('_codebuddy/teams/select', { sessionId, id: otherTeam.id, revision: otherTeam.revision, expectedRevision: current.selection.revision });
  const foreignTask = f.plan([]), validTask = f.plan([]), historyStart = (await f.native.history(f.host.driver.nativeSessionId(sessionId))).events.length;
  await f.prompt(sessionId, f.plan([
    { name: 'send_message', arguments: { agent_id: left.childId, message: foreignTask } },
    { name: 'subagent', arguments: { member: 'left', prompt: validTask } },
  ]));
  assert.equal(actual(foreignTask).length, 0, 'another team source cannot continue the original child even with identical effective settings');
  const rejectedHistory = (await f.native.history(f.host.driver.nativeSessionId(sessionId))).events.slice(historyStart);
  const foreignCall = rejectedHistory.find(event => event.type === 'tool/call' && event.data.name === 'send_message' &&
    JSON.parse(event.data.arguments).message === foreignTask);
  assert.ok(foreignCall, 'the actual native send_message entry must be attempted');
  const foreignResult = rejectedHistory.find(event => event.type === 'tool/result' && event.data.message.toolCallId === foreignCall.data.callId)?.data.message;
  assert.equal(foreignResult?.isError, true, JSON.stringify(foreignResult));
  assert.match(JSON.stringify(foreignResult), /not a compatible member of the currently adopted team/);
  const originalHistory = await f.native.history(left.childId);
  assert.equal(originalHistory.events.some(event => event.type === 'user/message' && JSON.stringify(event.data).includes(foreignTask)), false);
  const after = await f.children(sessionId), added = after.filter(child => !children.some(previous => previous.id === child.id));
  assert.equal(added.length, 1);
  const newBinding = agentMemberBinding(f.store, added[0].id);
  assert.notEqual(newBinding.sourceKey, left.sourceKey);
  assert.deepEqual(newBinding.profile, left.profile);
  assert.deepEqual(newBinding.memberRequest, left.memberRequest);
  assert.ok(actual(validTask).length && actual(validTask).every(body => body.model === 'member-model' && body.reasoning_effort === 'low'));
  assert.deepEqual(after.filter(child => children.some(previous => previous.id === child.id)).map(child => child.id).sort(), children.map(child => child.id).sort());
  t.diagnostic(JSON.stringify({ boundary: 'native team continuation directory', childId: left.childId,
    callId: foreignCall.data.callId, originalSource: left.sourceKey, currentSource: newBinding.sourceKey,
    resultError: true, reason: messageText(foreignResult), rejectedChildRequests: 0, validChildId: added[0].id }));
});

for (const outcome of ['complete', 'stop']) test(`ten team members share the native capacity and release it after ${outcome}`, { timeout: 60000 }, async t => {
  const release = Promise.withResolvers(), tenArrived = Promise.withResolvers(), attemptsEnded = Promise.withResolvers();
  const assignments = new Set(), arrived = new Set();
  let parentPlan;
  const f = await fixture(t, { beforeModelResponse: async ({ key, done, response }) => {
    const child = assignments.has(key);
    const lastParentStep = key === parentPlan && done >= 11;
    if (!child && !lastParentStep) return;
    if (child) { arrived.add(key); if (arrived.size === 10) tenArrived.resolve(); }
    if (lastParentStep) attemptsEnded.resolve();
    await Promise.race([release.promise, new Promise(resolve => response.once('close', resolve))]);
  } });
  const profile = await f.saveRole({ capabilities: 'inherit', inference: undefined });
  const reference = { id: profile.id, revision: profile.revision };
  const members = Array.from({ length: 11 }, (_, i) => ({ id: `worker_${i}`, role: reference, duty: `Independent check ${i}` }));
  const { teams: [team] } = await f.request('_codebuddy/teams/save-batch', { operationId: randomUUID(), profiles: [], teams: [{
    id: randomUUID(), revision: 0, name: 'Native capacity fixture', avatar: '🔬', main: { id: 'main', role: reference }, members,
  }] });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.request('_codebuddy/teams/select', { sessionId, id: team.id, revision: team.revision, expectedRevision: 0 });
  const tasks = members.map(() => f.plan([]));
  tasks.forEach(key => assignments.add(key));
  parentPlan = f.plan(members.map((member, i) => ({ name: 'subagent', arguments: { member: member.id, prompt: tasks[i] } })));
  const running = f.prompt(sessionId, parentPlan);
  const abortWait = () => { release.resolve(); };
  t.signal.addEventListener('abort', abortWait, { once: true });
  try {
    await Promise.race([
      Promise.all([tenArrived.promise, attemptsEnded.promise]),
      running.then(() => { throw new Error('The parent settled before all capacity assertions were ready'); }),
      new Promise((_, reject) => t.signal.addEventListener('abort', () => reject(t.signal.reason), { once: true })),
    ]);
    const children = await f.children(sessionId);
    assert.equal(children.length, 10, 'eleven valid positions must not publish eleven concurrent children');
    assert.equal(arrived.size, 10);
    assert.equal(arrived.has(tasks[10]), false, 'capacity rejection cannot start the overflow model request');
    assert.equal(new Set(children.map(child => child.id)).size, 10);
    assert.ok(children.every(child => agentMemberBinding(f.store, child.id).version === 2));
    const liveHistories = await Promise.all(children.map(child => f.native.history(child.id)));
    assert.ok(liveHistories.every(history => history.events.findLast(event => ['turn/start', 'turn/end'].includes(event.type))?.type === 'turn/start'),
      'all ten turns must still be open at the same observation barrier');
    const parentHistory = await f.native.history(f.host.driver.nativeSessionId(sessionId));
    const results = parentHistory.events.filter(event => event.type === 'tool/result');
    assert.match(JSON.stringify(results), /active child limit: 10/, 'the native capacity owner must produce the rejection');
    if (outcome === 'stop') await f.request('session/cancel', { sessionId });
    else release.resolve();
    assert.equal((await running).stopReason, outcome === 'stop' ? 'cancelled' : 'end_turn');
    const deadline = Date.now() + 15000;
    let settled;
    do {
      const histories = await Promise.all(children.map(child => f.native.history(child.id)));
      settled = histories.map(history => history.events.findLast(event => ['turn/start', 'turn/end'].includes(event.type)));
      if (settled.every(event => event?.type === 'turn/end')) break;
      if (Date.now() >= deadline) throw new Error('Native member turns did not settle after the parent finished');
      await delay(20);
    } while (true);
    if (outcome === 'complete') assert.ok(settled.every(event => event.data.reason.kind === 'completed'));
    else assert.ok(settled.every(event => event.data.reason.kind === 'aborted' && event.data.reason.reason?.kind === 'parent'),
      'explicit parent Stop must cancel every still-open member turn through its native parent cause');
    release.resolve();
    const nextTask = f.plan([]);
    await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { member: members[10].id, prompt: nextTask } }]));
    const after = await f.children(sessionId);
    assert.equal(after.length, 11, 'a later explicit request can use the released slot');
    assert.ok(children.every(child => after.some(entry => entry.id === child.id)), 'settling must preserve the original continuable identities');
    assert.ok(f.requests.some(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(nextTask))));
  } finally {
    t.signal.removeEventListener('abort', abortWait);
    release.resolve();
    await f.request('session/cancel', { sessionId });
    await running.catch(() => {});
  }
});

test('a retried native input keeps its originally bound identity and main model after a different role and manual model are selected', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const { profile: a, sessionId } = await f.createRole({ name: 'Original role A', capabilities: 'inherit', prompt: 'ORIGINAL_RETRY_ROLE_A' });
  const originalEnsure = f.host.ensureSession.bind(f.host);
  f.host.ensureSession = async () => { throw Error('EXPECTED_BOUND_PREPARATION_FAILURE'); };
  const requestId = randomUUID(), task = f.plan([]);
  const request = () => f.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: task }], _meta: { 'codeagentpro/source-message-id': requestId } });
  await assert.rejects(request(), /EXPECTED_BOUND_PREPARATION_FAILURE/);
  f.host.ensureSession = originalEnsure;
  assert.equal(f.requests.length, 0, 'the first input must fail after durable binding but before any model generation');
  const original = agentInputConfiguration(f.store.readSession(sessionId), requestId);
  assert.equal(original.mainRequest.model.modelId, 'member-model');
  const b = await f.saveRole({ name: 'Pending role B', prompt: 'PENDING_RETRY_ROLE_B', capabilities: 'inherit',
    inference: { model: { providerId: 'fixture', modelId: 'parent-model' }, thinkingEffort: 'high' } });
  await f.request('_codebuddy/agents/select', { sessionId, id: b.id, expectedRevision: 1 });
  await f.request('session/set_config_option', { sessionId, configId: 'provider_model', value: JSON.stringify({ providerId: 'fixture', modelId: 'parent-model', thinkingEffort: 'none' }) });
  await request();
  const retried = f.requests.filter(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(task)));
  assert.ok(retried.length && retried.every(body => body.model === 'member-model' && body.reasoning_effort === 'low'));
  assert.ok(retried.every(body => JSON.stringify(body.messages).includes('ORIGINAL_RETRY_ROLE_A')));
  assert.deepEqual(agentInputConfiguration(f.store.readSession(sessionId), requestId), original);
  const pending = await f.request('_codebuddy/agents/current', { sessionId });
  assert.equal(pending.selection.profile.id, b.id);
  assert.equal(pending.effective.id, a.id);
  assert.equal(pending.pending, true);
  const next = f.plan([]), before = f.requests.length;
  await f.prompt(sessionId, next);
  const adoptedB = f.requests.slice(before).filter(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(next)));
  assert.ok(adoptedB.length && adoptedB.every(body => body.model === 'parent-model' && body.reasoning_effort === 'none'));
  assert.equal((await f.request('_codebuddy/agents/current', { sessionId })).pending, false);
});

test('a delayed model-menu submission cannot overwrite a different selected role in the same chat', { timeout: 20000 }, async t => {
  const f = await fixture(t);
  const { sessionId } = await f.createRole({ name: 'Menu role A', capabilities: 'inherit' });
  const before = await f.request('_codebuddy/agents/current', { sessionId });
  const expectedAgentSelection = { revision: before.selection.revision, sourceKey: before.selection.configuration?.sourceKey ?? `${before.selection.profile.id}:${before.selection.profile.revision}` };
  const b = await f.saveRole({ name: 'Menu role B', capabilities: 'inherit' });
  await f.request('_codebuddy/agents/select', { sessionId, id: b.id, expectedRevision: before.selection.revision });
  const original = sessionAgentConfiguration(f.store.readSession(sessionId));
  await assert.rejects(f.request('session/set_config_option', { sessionId, configId: 'provider_model', value: JSON.stringify({ providerId: 'fixture', modelId: 'parent-model', thinkingEffort: 'none', expectedAgentSelection }) }), /Agent selection changed/);
  assert.deepEqual(sessionAgentConfiguration(f.store.readSession(sessionId)), original);
  assert.equal(f.requests.length, 0);
});

test('a new-chat role preference is validated and stored atomically without changing the shared role or starting a model', { timeout: 20000 }, async t => {
  const f = await fixture(t), profile = await f.saveRole({ capabilities: 'inherit' });
  const mainOverride = { model: { providerId: 'fixture', modelId: 'parent-model' }, thinkingEffort: 'none' };
  const choice = { kind: 'agent', id: profile.id, revision: profile.revision, mainOverride };
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [], _meta: { customAgentChoice: choice } });
  const adopted = sessionAgentConfiguration(f.store.readSession(sessionId));
  assert.equal(adopted.profile.id, profile.id);
  assert.deepEqual(adopted.profile.inference, profile.inference);
  assert.deepEqual(adopted.mainOverride, mainOverride);
  assert.equal(f.requests.length, 0);
  assert.deepEqual((await f.request('_codebuddy/agents/list')).profiles.find(value => value.id === profile.id), profile);
  await assert.rejects(f.request('session/new', { cwd: f.root, mcpServers: [], _meta: { customAgentChoice: { ...choice, revision: profile.revision + 1 } } }), /Agent changed/);
  await assert.rejects(f.request('session/new', { cwd: f.root, mcpServers: [], _meta: { customAgentChoice: { ...choice, approved: true } } }), /Invalid new conversation/);
  const task = f.plan([]);
  await f.prompt(sessionId, task);
  const actual = f.requests.filter(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(task)));
  assert.ok(actual.length > 0 && actual.every(body => body.model === 'parent-model' && body.reasoning_effort === 'none'));
});

test('team main overrides preserve fixed-model members, reject incompatible inherited members and cannot continue through the default assistant', { timeout: 60000 }, async t => {
  const f = await fixture(t);
  const main = await f.saveRole({ name: 'Main with preference', capabilities: 'inherit' });
  const ref = { id: main.id, revision: main.revision };
  const { teams: [team] } = await f.request('_codebuddy/teams/save-batch', { operationId: randomUUID(), teams: [{
    id: randomUUID(), revision: 0, name: 'Model inheritance team', avatar: '🔬',
    main: { id: 'main', role: ref }, members: [
      { id: 'inherited', role: ref, overrides: { inference: { model: null, thinkingEffort: null } } },
      { id: 'fixed', role: ref },
    ],
  }] });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.request('_codebuddy/teams/select', { sessionId, id: team.id, revision: team.revision, expectedRevision: 0 });
  const inherited = f.plan([]), fixed = f.plan([]), rootTask = f.plan([
    { name: 'subagent', arguments: { member: 'inherited', prompt: inherited } },
    { name: 'subagent', arguments: { member: 'fixed', prompt: fixed } },
  ]);
  await f.prompt(sessionId, rootTask);
  const hasTask = (body, task) => body.messages.some(message => message.role === 'user' && messageText(message).includes(task));
  assert.ok(f.requests.filter(body => hasTask(body, rootTask)).every(body => body.model === 'member-model' && body.reasoning_effort === 'low'));
  const bindings = (await f.children(sessionId)).map(child => agentMemberBinding(f.store, child.id));
  const inheritedChild = bindings.find(binding => binding.slotId === 'inherited'), fixedChild = bindings.find(binding => binding.slotId === 'fixed');
  assert.ok(inheritedChild && fixedChild);
  await f.request('session/set_config_option', { sessionId, configId: 'provider_model', value: JSON.stringify({ providerId: 'fixture', modelId: 'parent-model', thinkingEffort: 'none' }) });
  const deniedTask = f.plan([]), acceptedTask = f.plan([]), before = f.requests.length;
  await f.prompt(sessionId, f.plan([
    { name: 'send_message', arguments: { agent_id: inheritedChild.childId, message: deniedTask } },
    { name: 'send_message', arguments: { agent_id: fixedChild.childId, message: acceptedTask } },
  ]));
  assert.equal(f.requests.slice(before).filter(body => hasTask(body, deniedTask)).length, 0, 'the original inherited model must not silently change');
  const continued = f.requests.slice(before).filter(body => hasTask(body, acceptedTask));
  assert.ok(continued.length && continued.every(body => body.model === 'member-model' && body.reasoning_effort === 'low'), 'an unrelated parent model change must not invalidate an explicit member model');
  const current = await f.request('_codebuddy/agents/current', { sessionId });
  assert.equal(current.pending, false);
  assert.equal(current.effectiveConfiguration.mainRequest.model.modelId, 'parent-model');
  await f.request('_codebuddy/agents/select', { sessionId, id: null, expectedRevision: current.selection.revision });
  const noTeamTask = f.plan([]), count = f.requests.length;
  await f.prompt(sessionId, f.plan([{ name: 'send_message', arguments: { agent_id: fixedChild.childId, message: noTeamTask } }]));
  assert.equal(f.requests.slice(count).filter(body => hasTask(body, noTeamTask)).length, 0);
  await f.restart();
  const coldTask = f.plan([]), coldStart = f.requests.length;
  await f.prompt(sessionId, f.plan([{ name: 'send_message', arguments: { agent_id: fixedChild.childId, message: coldTask } }]));
  assert.equal(f.requests.slice(coldStart).filter(body => hasTask(body, coldTask)).length, 0, 'cold continuation cannot escape through a plain configuration either');
  assert.equal((await f.children(sessionId)).length, 2);
});

test('explicit caller thinking inheritance is resolved on the selected child model while omitted thinking keeps native route defaults', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const main = await f.saveRole({ name: 'Thinking parent', capabilities: 'inherit' });
  const child = await f.saveRole({ name: 'Different model child', capabilities: 'inherit', inference: { model: { providerId: 'fixture', modelId: 'parent-model' } } });
  const { teams: [team] } = await f.request('_codebuddy/teams/save-batch', { operationId: randomUUID(), teams: [{
    id: randomUUID(), revision: 0, name: 'Reasoning choices', avatar: '🔬',
    main: { id: 'main', role: { id: main.id, revision: main.revision } }, members: [
      { id: 'inherit', role: { id: child.id, revision: child.revision }, overrides: { inference: { thinkingEffort: null } } },
      { id: 'native-default', role: { id: child.id, revision: child.revision } },
    ],
  }] });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.request('_codebuddy/teams/select', { sessionId, id: team.id, revision: team.revision, expectedRevision: 0 });
  const inheritedTask = f.plan([]), defaultTask = f.plan([]);
  await f.prompt(sessionId, f.plan([
    { name: 'subagent', arguments: { member: 'inherit', prompt: inheritedTask } },
    { name: 'subagent', arguments: { member: 'native-default', prompt: defaultTask } },
  ]));
  const requests = task => f.requests.filter(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(task)));
  assert.ok(requests(inheritedTask).length && requests(inheritedTask).every(body => body.model === 'parent-model' && body.reasoning_effort === 'low'));
  assert.ok(requests(defaultTask).length && requests(defaultTask).every(body => body.model === 'parent-model' && body.reasoning_effort === undefined));
});

test('a native scheduled continuation keeps the committed role model after a different input fails before admission', { timeout: 20000 }, async t => {
  const f = await fixture(t);
  const { sessionId } = await f.createRole({ name: 'Committed A', capabilities: 'inherit', prompt: 'COMMITTED_SCHEDULE_ROLE_A' });
  await f.prompt(sessionId, f.plan([]));
  const b = await f.saveRole({ name: 'Unadmitted B', capabilities: 'inherit', prompt: 'UNADMITTED_SCHEDULE_ROLE_B',
    inference: { model: { providerId: 'fixture', modelId: 'parent-model' }, thinkingEffort: 'none' } });
  await f.request('_codebuddy/agents/select', { sessionId, id: b.id, expectedRevision: 1 });
  const originalPrompt = f.native.prompt.bind(f.native);
  f.native.prompt = async () => { throw Error('EXPECTED_NATIVE_ADMISSION_REFUSAL'); };
  await assert.rejects(f.prompt(sessionId, f.plan([])), /EXPECTED_NATIVE_ADMISSION_REFUSAL/);
  f.native.prompt = originalPrompt;
  const scheduledTask = f.plan([]), before = f.requests.length;
  await f.native.nativeScheduleRequest('create', { sessionId: f.host.driver.nativeSessionId(sessionId),
    request: { title: 'Isolated model ownership regression', prompt: scheduledTask, after_seconds: 1 } });
  const scheduledRequests = () => f.requests.slice(before).filter(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(scheduledTask)));
  const deadline = Date.now() + 10000;
  while (!scheduledRequests().length && Date.now() < deadline) await delay(20);
  assert.ok(scheduledRequests().length, 'the actual native schedule must reach the model');
  assert.ok(scheduledRequests().every(body => body.model === 'member-model' && body.reasoning_effort === 'low'),
    JSON.stringify(scheduledRequests().map(body => ({ model: body.model, effort: body.reasoning_effort }))));
  assert.ok(scheduledRequests().every(body => JSON.stringify(body.messages).includes('COMMITTED_SCHEDULE_ROLE_A')));
  assert.ok(scheduledRequests().every(body => !JSON.stringify(body.messages).includes('parent-model')),
    'native model notices and assembled context must not claim the unadmitted B route');
  assert.equal((await f.request('_codebuddy/agents/current', { sessionId })).pending, true, 'a schedule must not consume the pending human selection');
});

test('stopping adopted-model compilation prevents late native selection and HTTP, and does not poison a retry', { timeout: 30000 }, async t => {
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  let held = false;
  const f = await fixture(t, { onMainModelPrepare: async () => {
    if (held) return;
    held = true; entered.resolve(); await release.promise;
  } });
  const { sessionId } = await f.createRole({ capabilities: 'inherit' });
  const requestId = randomUUID(), task = f.plan([]);
  const request = () => f.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: task }], _meta: { 'codeagentpro/source-message-id': requestId } });
  const running = request();
  await entered.promise;
  const nativeId = f.host.driver.nativeSessionId(sessionId);
  const before = (await f.native.history(nativeId)).events.filter(event => event.type === 'model/selection').length;
  const stopping = f.request('session/cancel', { sessionId });
  const deadline = Date.now() + 1000;
  while (!f.host.active.get(sessionId)?.controller.signal.aborted && Date.now() < deadline) await delay(10);
  assert.equal(f.host.active.get(sessionId)?.controller.signal.aborted, true);
  release.resolve();
  await stopping;
  assert.equal((await running).stopReason, 'cancelled');
  assert.equal(f.requests.length, 0);
  assert.equal((await f.native.history(nativeId)).events.filter(event => event.type === 'model/selection').length, before,
    'a late preparation cannot commit another native selection after Stop');
  await request();
  assert.ok(f.requests.length && f.requests.every(body => body.model === 'member-model' && body.reasoning_effort === 'low'));
});

for (const maintenance of ['pressure', 'manual']) test(`${maintenance} compaction uses the committed model after an unadmitted role prepared another model`, { timeout: 30000 }, async t => {
  const f = await fixture(t);
  const { sessionId } = await f.createRole({ capabilities: 'inherit', prompt: 'COMMITTED_COMPACTION_ROLE_A' });
  const history = 'Recorded evidence with stable boundaries. '.repeat(4000);
  await f.prompt(sessionId, f.plan([]) + '\n' + history);
  await f.prompt(sessionId, f.plan([]) + '\n' + history);
  const b = await f.saveRole({ name: 'Unadmitted compaction B', capabilities: 'inherit',
    inference: { model: { providerId: 'fixture', modelId: 'parent-model' }, thinkingEffort: 'none' } });
  await f.request('_codebuddy/agents/select', { sessionId, id: b.id, expectedRevision: 1 });
  if (maintenance === 'pressure') await f.store.update(state => { state.preferences.autoCompactThreshold = 0.1; }, ['preferences']);
  const prompt = f.native.prompt.bind(f.native);
  f.native.prompt = async () => { throw Error('EXPECTED_COMPACTION_PREPARATION_REFUSAL'); };
  try { await assert.rejects(f.prompt(sessionId, f.plan([])), /EXPECTED_COMPACTION_PREPARATION_REFUSAL/); }
  finally { f.native.prompt = prompt; }
  const nativeId = f.host.driver.nativeSessionId(sessionId), before = f.requests.length;
  if (maintenance === 'manual') {
    const events = [];
    await f.native.compact(nativeId, { onEvent: event => events.push(event) });
    const summaries = events.filter(event => event.type === 'model_diagnostic' && event.purpose === 'compaction' && event.phase === 'request_sent');
    assert.ok(summaries.length, 'explicit native maintenance must really dispatch a summary');
    assert.ok(summaries.every(event => event.model === 'member-model'));
  } else {
    const task = f.plan([]);
    await f.native.nativeScheduleRequest('create', { sessionId: nativeId, request: { title: 'Pressure model ownership regression', prompt: task, after_seconds: 1 } });
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      const history = await f.native.history(nativeId);
      if (history.events.some(event => event.type === 'compaction/end') &&
          !f.host.active.has(sessionId) && f.requests.slice(before).some(body => body.messages.some(message =>
            message.role === 'user' && messageText(message).includes(task)))) break;
      await delay(20);
    }
    assert.ok((await f.native.history(nativeId)).events.some(event => event.type === 'compaction/end'), 'the real automatic pressure check must perform compaction');
  }
  assert.ok(f.requests.length > before);
  assert.ok(f.requests.slice(before).every(body => body.model === 'member-model'),
    JSON.stringify(f.requests.slice(before).map(body => ({ model: body.model, effort: body.reasoning_effort }))));
  assert.equal((await f.request('_codebuddy/agents/current', { sessionId })).pending, true);
});
