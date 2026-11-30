import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, realpath, readFile, access, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { openStore } from '../store.mjs';
import { Compat } from '../compat.mjs';
import { createHarnessDriver } from '../harness/index.mjs';
import { createConversationDriver } from '../conversation-driver.mjs';
import { replyToNoActionReview } from '../harness/test/review-fixture.mjs';
import { answerTitleRequest } from './fixtures/title-request.mjs';
import { agentMemberBinding, requiresAgentMemberBinding } from '../agent-members.mjs';
import { bindAgentInput } from '../agent-profiles.mjs';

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

async function fixture(t, { onToolStart } = {}) {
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

test('cold continuation with a missing saved-member binding fails without a replacement or model request', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const { profile, sessionId } = await f.createRole({ capabilities: 'inherit', skills: [], tools: [] });
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: profile.id, prompt: f.plan([]) } }]));
  const [child] = await f.children(sessionId);
  assert.ok(child && requiresAgentMemberBinding(child.id));
  await f.store.update(state => { delete state.agentMembers[child.id]; }, ['agentMembers']);
  await f.restart();
  const before = f.requests.length;
  await f.prompt(sessionId, f.plan([{ name: 'send_message', arguments: { agent_id: child.id, message: f.plan([]) } }]));
  assert.equal(f.requests.slice(before).filter(body => body.model === 'member-model').length, 0);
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
