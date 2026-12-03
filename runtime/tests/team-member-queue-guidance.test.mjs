import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, realpath, writeFile, readFile, access, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { openStore } from '../store.mjs';
import { Compat } from '../compat.mjs';
import { createHarnessDriver } from '../harness/index.mjs';
import { createConversationDriver } from '../conversation-driver.mjs';
import { agentInputConfiguration } from '../agent-profiles.mjs';
import { agentMemberBinding } from '../agent-members.mjs';
import { replyToNoActionReview } from '../harness/test/review-fixture.mjs';
import { answerTitleRequest } from './fixtures/title-request.mjs';

const text = message => typeof message.content === 'string' ? message.content
  : (message.content ?? []).map(block => block.text ?? '').join('\n');
const calls = body => body.messages.flatMap(message => (message.tool_calls ?? []).map(call => ({
  name: call.function.name, arguments: JSON.parse(call.function.arguments),
})));
const quote = value => "'" + value.replaceAll("'", process.platform === 'win32' ? "''" : "'\\''") + "'";
const shell = process.platform === 'win32' ? 'pwsh' : 'bash';
async function until(check, message) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) { if (await check()) return; await delay(20); }
  throw Error(message);
}
async function exists(file) { try { await access(file); return true; } catch { return false; } }
function bounded(promise, description) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error(description + ' timed out')), 10000);
  })]).finally(() => clearTimeout(timer));
}

test('product queue guides freeze the active team and reach both original members without stopping their command producers', { timeout: 60000 }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'codebuddy-team-queue-guides-')));
  const gate = join(root, 'release-producers');
  const requests = [], failures = [], held = new Set();
  const marker = { left: 'LEFT_QUEUE_GUIDE_' + randomUUID(), right: 'RIGHT_QUEUE_GUIDE_' + randomUUID() };
  const guide = { left: 'GUIDE_LEFT_' + randomUUID(), right: 'GUIDE_RIGHT_' + randomUUID() };
  let host, native, store, parentId;
  const server = createServer(async (req, res) => {
    try {
      if (req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ data: [{ id: 'queue-model' }] }));
      }
      let raw = ''; for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      if (replyToNoActionReview(body, res) || answerTitleRequest(body, res)) return;
      const side = Object.keys(marker).find(name => body.messages.some(message => message.role === 'user' && text(message).includes(marker[name])));
      requests.push({ side: side ?? 'parent', body });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const emit = (delta, finish_reason = null) => res.write(`data: ${JSON.stringify({ id: randomUUID(), model: body.model,
        choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
      const tool = (name, args) => { emit({ role: 'assistant', tool_calls: [{ index: 0, id: randomUUID(), type: 'function', function: { name, arguments: JSON.stringify(args) } }] }); emit({}, 'tool_calls'); res.end('data: [DONE]\n\n'); };
      const finish = content => { emit({ role: 'assistant', content }); emit({}, 'stop'); res.end('data: [DONE]\n\n'); };
      if (side) {
        if (!body.messages.some(message => message.role === 'tool')) {
          const started = join(root, side + '-started'), finished = join(root, side + '-finished');
          const command = process.platform === 'win32'
            ? `Set-Content -LiteralPath ${quote(started)} -Value started; while (-not (Test-Path -LiteralPath ${quote(gate)})) { Start-Sleep -Milliseconds 40 }; Set-Content -LiteralPath ${quote(finished)} -Value completed`
            : `printf started > ${quote(started)}; while [ ! -f ${quote(gate)} ]; do sleep 0.04; done; printf completed > ${quote(finished)}`;
          return tool(shell, { command, description: 'Isolated original member producer', timeoutMs: 120000 });
        }
        return finish(`${side.toUpperCase()}_FINISHED_WITH_ORIGINAL_GUIDANCE`);
      }
      const previous = calls(body);
      for (const member of ['left', 'right']) if (!previous.some(call => call.name === 'subagent' && call.arguments.member === member))
        return tool('subagent', { member, prompt: marker[member] });
      for (const member of ['left', 'right']) {
        if (body.messages.some(message => message.role === 'user' && text(message).includes(guide[member])) &&
            !previous.some(call => call.name === 'send_message' && call.arguments.message === guide[member])) {
          const children = await native.listSubagentChildren(parentId);
          const child = children.find(child => agentMemberBinding(store, child.id).slotId === member);
          assert.ok(child, 'a guide must target an already existing native child');
          return tool('send_message', { agent_id: child.id, message: guide[member] });
        }
      }
      if (Object.values(guide).every(value => previous.some(call => call.name === 'send_message' && call.arguments.message === value)))
        return finish('Both guides relayed. Original producers remain responsible for their real outcomes.');
      emit({ role: 'assistant', content: 'The two original members are working.' });
      held.add(res); res.once('close', () => held.delete(res));
    } catch (error) { failures.push(error); res.destroy(error); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    for (const response of held) response.destroy();
    const cleanup = await Promise.allSettled([
      bounded(Promise.resolve(host?.close()), 'Host cleanup'), writeFile(gate, 'cleanup release'),
    ]);
    server.closeAllConnections();
    cleanup.push(...await Promise.allSettled([bounded(new Promise(resolve => server.close(resolve)), 'HTTP fixture cleanup')]));
    assert.equal(dirname(root), await realpath(tmpdir()));
    assert.ok(basename(root).startsWith('codebuddy-team-queue-guides-'));
    cleanup.push(...await Promise.allSettled([rm(root, { recursive: true, force: true })]));
    const errors = cleanup.filter(result => result.status === 'rejected').map(result => result.reason);
    if (errors.length) throw new AggregateError(errors, 'Isolated team queue fixture cleanup failed');
  });
  store = await openStore(join(root, 'host'));
  native = await createHarnessDriver({ dataDir: join(root, 'native'), cwd: root });
  host = new Compat(store, createConversationDriver(native, store));
  await host.initialize();
  await store.update(state => {
    state.providers = [{ id: 'fixture', displayName: 'Local queue guide fixture', engine: 'openai_compatible',
      apiUrl: `http://127.0.0.1:${server.address().port}/v1`, models: ['queue-model'], requiresAuth: false }];
    state.defaults = { providerId: 'fixture', modelId: 'queue-model' };
    state.toolPermissions = { [shell]: 'always_allow' };
  });
  const approvals = [];
  const connection = { sessionIds: new Set(), notify() {}, async ask(method, params) {
    assert.equal(method, 'session/request_permission');
    const option = params.options.find(option => option.optionId === 'allow_once');
    assert.ok(option, 'supplement review must use the existing one-time approval channel');
    approvals.push(params.toolCall?.title ?? params.toolCall?.kind);
    return { outcome: { outcome: 'selected', optionId: option.optionId } };
  } };
  const request = (method, data = {}) => host.request(method, data, connection);
  const { profile } = await request('_codebuddy/agents/save', { profile: {
    name: 'Queue guidance role', avatar: '🔬', prompt: 'Handle only the explicitly assigned isolated task.',
    capabilities: 'inherit', skills: [], tools: [], mcpServers: [],
  } });
  const reference = { id: profile.id, revision: profile.revision };
  const { teams: [team] } = await request('_codebuddy/teams/save-batch', { operationId: randomUUID(), profiles: [], teams: [{
    id: randomUUID(), revision: 0, name: 'Queue guide two member team', avatar: '🔬', description: '', instructions: '', tags: [], examples: [],
    main: { id: 'main', role: reference, duty: 'Coordinate the original members.' },
    members: ['left', 'right'].map(id => ({ id, role: reference, duty: `Only the ${id} assignment.`, overrides: {
      capabilityModes: { tools: 'selected', skills: 'selected', mcpServers: 'selected' }, tools: [shell], skills: [], mcpServers: [],
    } })),
  }] });
  const { sessionId } = await request('session/new', { cwd: root, mcpServers: [] });
  parentId = host.driver.nativeSessionId(sessionId);
  await request('_codebuddy/teams/select', { sessionId, id: team.id, revision: team.revision, expectedRevision: 0 });
  const initialId = randomUUID();
  let settled = false;
  const running = request('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'Run the two original assignments.' }],
    _meta: { 'codeagentpro/source-message-id': initialId } });
  running.then(() => { settled = true; }, () => { settled = true; });
  try {
    await until(async () => await exists(join(root, 'left-started')) && await exists(join(root, 'right-started')) && held.size > 0,
      'Both native command producers and the parent model wait must be active');
  } catch (error) {
    t.diagnostic(JSON.stringify({ producerBoundaryAt: Date.now(), leftStarted: await exists(join(root, 'left-started')),
      rightStarted: await exists(join(root, 'right-started')), heldParents: held.size,
      latestReceipts: ['left', 'right'].map(side => ({ side, receipts: requests.findLast(entry => entry.side === side)?.body.messages
        .filter(message => message.role === 'tool').map(message => text(message).slice(-1800)) ?? [] })) }));
    throw error;
  }
  const initialConfiguration = agentInputConfiguration(store.readSession(sessionId), initialId);
  const childrenBefore = await native.listSubagentChildren(parentId);
  assert.equal(childrenBefore.length, 2);
  // A UI selection change is pending for future input; it cannot rename the running team.
  await request('_codebuddy/agents/select', { sessionId, id: profile.id, expectedRevision: store.readSession(sessionId).agentSelection.revision });
  const before = await request('_codebuddy/session/input-queue', { sessionId, action: 'get' });
  assert.ok(before.activeRunId);
  const items = ['left', 'right'].map(side => ({ id: randomUUID(), content: guide[side], images: [], mode: 'steer' }));
  const commands = items.map(item => ({ sessionId, action: 'enqueue', commandId: randomUUID(), expectedRunId: before.activeRunId, items: [item] }));
  await request('_codebuddy/session/input-queue', commands[0]);
  await request('_codebuddy/session/input-queue', commands[0]);
  const leftChild = childrenBefore.find(child => agentMemberBinding(store, child.id).slotId === 'left');
  await until(async () => (await native.history(leftChild.id)).events.some(event => event.type === 'agent/inbox/spliced' &&
    JSON.stringify(event.data.inserted).includes(guide.left)), 'The first guide must reach its original member before the separate second submission');
  await request('_codebuddy/session/input-queue', commands[1]);
  await until(() => requests.some(entry => entry.side === 'parent' && Object.values(guide).every(value => calls(entry.body).some(call => call.name === 'send_message' && call.arguments.message === value))),
    'The real parent must have executed both explicit member relays');
  assert.equal(settled, false, 'A parent acknowledgement cannot settle running member producers');
  const parent = await native.history(parentId);
  for (const item of items) {
    assert.equal(parent.events.filter(event => event.type === 'user/message' && event.data.source?.rpcId === item.id).length, 1,
      'Retrying a product queue command cannot duplicate a human input');
    assert.deepEqual(agentInputConfiguration(store.readSession(sessionId), item.id), initialConfiguration,
      'Product queue input binds the actual active team, not the newer UI choice');
  }
  for (const child of childrenBefore) {
    const binding = agentMemberBinding(store, child.id), side = binding.slotId;
    assert.equal(binding.adoptionKey, initialConfiguration.key);
    assert.equal(await exists(join(root, side + '-finished')), false);
    const history = await native.history(child.id);
    assert.equal(history.events.some(event => event.type === 'tool/result'), false, 'Guidance must leave the dispatched producer running');
    assert.ok(history.events.some(event => event.type === 'agent/inbox/spliced' && JSON.stringify(event.data.inserted).includes(guide[side])),
      'The relay must actually enter its original child inbox before the command finishes: ' + JSON.stringify({ side,
        parentResults: requests.filter(entry => entry.side === 'parent').at(-1)?.body.messages.filter(message => message.role === 'tool'),
        inbox: history.events.filter(event => event.type === 'agent/inbox/spliced'),
      }));
  }
  await writeFile(gate, 'release');
  assert.equal((await running).stopReason, 'end_turn');
  assert.deepEqual((await native.listSubagentChildren(parentId)).map(child => child.id).sort(), childrenBefore.map(child => child.id).sort());
  for (const child of childrenBefore) {
    const side = agentMemberBinding(store, child.id).slotId;
    assert.equal((await readFile(join(root, side + '-finished'), 'utf8')).trim(), 'completed');
    const history = await native.history(child.id);
    assert.equal(history.events.filter(event => event.type === 'user/message' && text(event.data).includes(guide[side])).length, 1);
    assert.equal(history.events.filter(event => event.type === 'tool/call' && event.data.name === shell).length, 1,
      'Receiving guidance cannot replay the original command');
    assert.ok(history.events.filter(event => event.type === 'turn/end').every(event => event.data.reason.kind === 'completed'));
    const wire = requests.filter(entry => entry.side === side);
    assert.equal(wire.length, 2, 'The original child starts one producer then continues with its real result');
    assert.ok(JSON.stringify(wire[1].body.messages).includes(guide[side]), 'Child next-step guidance must reach its actual model request');
    const other = side === 'left' ? 'right' : 'left';
    assert.equal(JSON.stringify(wire[1].body.messages).includes(guide[other]), false, 'Explicit per-member relays cannot cross into the other child');
  }
  const finalQueue = await request('_codebuddy/session/input-queue', { sessionId, action: 'get' });
  assert.equal(finalQueue.items.length, 0);
  t.diagnostic(JSON.stringify({ originalMembers: 2, independentEnqueueCommands: 2, guides: 2, retriedCommandDeduplicated: true,
    explicitRelays: 2, supplementalApprovalsObserved: approvals.length }));
  assert.deepEqual(failures, []);
});
