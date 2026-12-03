import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, realpath, readFile, writeFile, access, glob, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { openStore } from '../store.mjs';
import { Compat } from '../compat.mjs';
import { createConversationDriver } from '../conversation-driver.mjs';
import { createHarnessDriver } from '../harness/index.mjs';
import { agentMemberBinding, agentMemberAdoption } from '../agent-members.mjs';
import { withAgentCatalog } from '../agent-configurations.mjs';
import { workspaceIdentity } from '../workspaces.mjs';
import { replyToNoActionReview } from '../harness/test/review-fixture.mjs';
import { answerTitleRequest } from './fixtures/title-request.mjs';

const text = message => typeof message?.content === 'string' ? message.content :
  (message?.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n');
const quote = value => "'" + value.replaceAll("'", process.platform === 'win32' ? "''" : "'\\''") + "'";
function bounded(promise, description, timeout = 15000) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error(description + ' timed out')), timeout);
  })]).finally(() => clearTimeout(timer));
}
const notices = (history, childId) => history.events.flatMap(event => event.type === 'agent/inbox/spliced' ? event.data.inserted : [])
  .filter(message => message.source?.kind === 'subagent-settled' && message.source.senderSessionId === childId);
const admissions = (history, id) => history.events.filter(event => event.type === 'user/message' && event.data.id === id);
const terminal = history => history.events.findLast(event => event.type === 'turn/end');
async function journal(root, id) {
  const files = [];
  for await (const file of glob(join(root, 'native', 'sessions/**', id, 'session.v4.jsonl').replaceAll('\\', '/'))) files.push(file);
  assert.equal(files.length, 1, 'The isolated original parent must have exactly one journal');
  return (await readFile(files[0], 'utf8')).trim().split(/\r?\n/).map(JSON.parse);
}
function pendingNotice(events, id) {
  const queues = { 'next-step': [], 'next-turn': [] }, removed = [];
  for (const event of events) {
    if (event.type !== 'agent/inbox/spliced') continue;
    const splice = event.data, queue = queues[splice.target];
    assert.ok(queue, 'Only the native inbox projection targets are replayed');
    const discarded = queue.splice(splice.start, splice.removedCount ?? 0, ...splice.inserted);
    if (discarded.some(message => message.id === id)) removed.push({ seq: event.seq, target: splice.target,
      start: splice.start, removedCount: splice.removedCount, outcome: splice.outcome, removedId: id });
  }
  return { pending: Object.values(queues).flat().some(message => message.id === id), removed };
}

for (const legacyAdoption of [true, false]) test(`v${legacyAdoption ? 2 : 3} mixed members retain completed and parent-stopped facts while graceful close retires pending notices without replay`, { timeout: 60000 }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'codebuddy-team-mixed-recovery-'))), suffix = randomUUID();
  const markers = Object.fromEntries(['start', 'a', 'b', 'recover', 'again'].map(key => [key, `TEAM_MIXED_${key}_${suffix}`]));
  const aEffect = join(root, 'a-effect.txt'), bStarted = join(root, 'b-started.txt');
  const bRelease = join(root, 'b-release.txt'), forbidden = join(root, 'b-late-effect.txt');
  const shell = process.platform === 'win32' ? 'pwsh' : 'bash';
  const aCallId = 'a-effect-' + suffix, bCallId = 'b-command-' + suffix;
  const delegates = { worker_a: 'delegate-a-' + suffix, worker_b: 'delegate-b-' + suffix };
  const aResult = 'A_COMPLETED_RESULT_' + suffix;
  const aCommand = process.platform === 'win32'
    ? `Add-Content -LiteralPath ${quote(aEffect)} -Value A_EFFECT_ONCE; Write-Output A_EFFECT_RECORDED`
    : `printf 'A_EFFECT_ONCE\n' >> ${quote(aEffect)}; printf A_EFFECT_RECORDED`;
  const bCommand = process.platform === 'win32'
    ? `Add-Content -LiteralPath ${quote(bStarted)} -Value B_STARTED_ONCE; while (-not (Test-Path -LiteralPath ${quote(bRelease)})) { Start-Sleep -Milliseconds 50 }; Add-Content -LiteralPath ${quote(forbidden)} -Value B_MUST_NOT_RUN; Write-Output B_LATE_EFFECT`
    : `printf 'B_STARTED_ONCE\n' >> ${quote(bStarted)}; while [ ! -f ${quote(bRelease)} ]; do sleep 0.05; done; printf B_MUST_NOT_RUN >> ${quote(forbidden)}`;
  const requests = [], failures = [], held = new Set(), captured = new Map();
  const parentParked = Promise.withResolvers(), commandStarted = Promise.withResolvers();
  let modelPosts = 0, host, native, store, sessionId, parentId, running, originalSettled, stopIssued = false;
  const endpoint = createServer(async (req, res) => {
    try {
      if (req.method === 'GET') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'parent-model' }, { id: 'member-model' }] }));
      let raw = ''; for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw); modelPosts++;
      if (replyToNoActionReview(body, res) || answerTitleRequest(body, res, 'Mixed recovery fixture')) return;
      const users = body.messages.filter(message => message.role === 'user');
      const has = key => users.some(message => text(message).includes(markers[key]));
      const key = body.model === 'parent-model' ? has('again') ? 'again' : has('recover') ? 'recover' : has('start') ? 'start' : undefined
        : has('b') ? 'b' : has('a') ? 'a' : undefined;
      assert.ok(key, 'Every task request must belong to an explicit isolated assignment');
      requests.push({ key, body });
      const reply = (content, calls = []) => {
        if (res.destroyed) return;
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const delta = calls.length ? { role: 'assistant', tool_calls: calls.map((call, index) => ({ index, id: call.id, type: 'function',
          function: { name: call.name, arguments: JSON.stringify(call.args) } })) } : { role: 'assistant', content };
        for (const [value, finish_reason] of [[delta, null], [{}, calls.length ? 'tool_calls' : 'stop']])
          res.write(`data: ${JSON.stringify({ id: randomUUID(), object: 'chat.completion.chunk', model: body.model,
            choices: [{ index: 0, delta: value, finish_reason }] })}\n\n`);
        res.end('data: [DONE]\n\n');
      };
      if (key === 'start') {
        const results = body.messages.filter(message => message.role === 'tool');
        const acknowledged = Object.values(delegates).filter(id => results.some(message => message.tool_call_id === id));
        if (!acknowledged.length) return reply('', Object.entries(delegates).map(([member, id]) => ({ id, name: 'subagent',
          args: { member, prompt: markers[member === 'worker_a' ? 'a' : 'b'] } })));
        assert.equal(acknowledged.length, 2, 'The parked parent request must follow both genuine creation acknowledgements');
        held.add(res); res.once('close', () => held.delete(res)); parentParked.resolve(); return;
      }
      if (key === 'a' || key === 'b') {
        assert.equal(body.model, 'member-model'); assert.equal(body.reasoning_effort, 'low');
        const callId = key === 'a' ? aCallId : bCallId;
        const done = body.messages.filter(message => message.role === 'tool' && message.tool_call_id === callId);
        if (!done.length) return reply('', [{ id: callId, name: shell, args: { command: key === 'a' ? aCommand : bCommand,
          description: key === 'a' ? 'Append one isolated completed effect' : 'Wait in a real command for parent Stop', timeoutMs: 120000 } }]);
        if (key === 'b') t.diagnostic(JSON.stringify({ unexpectedCommandResultAt: Date.now(), stopIssued,
          receipts: done.map(message => text(message).slice(-1800)) }));
        assert.equal(key, 'a', `B returned an unexpected command result (explicit Stop issued: ${stopIssued}); inspect the preceding receipt before classifying it as replay`);
        assert.equal(done.length, 1);
        await bounded(Promise.all([parentParked.promise, commandStarted.promise]), 'mixed state preparation');
        return reply(aResult);
      }
      reply('SUMMARY_ONLY: keep the confirmed A result and the stopped B history; do not delegate or repeat earlier actions.');
    } catch (error) { failures.push(error); res.destroy(error); }
  });
  await new Promise(resolve => endpoint.listen(0, '127.0.0.1', resolve));
  const connection = { notify() {}, async ask() { throw Error('The isolated mixed recovery fixture must not ask for approval'); } };
  const request = (method, params) => host.request(method, params, connection);
  const open = async () => {
    store = await openStore(join(root, 'host'));
    native = await createHarnessDriver({ dataDir: join(root, 'native'), cwd: root });
    host = new Compat(store, createConversationDriver(native, store));
    if (legacyAdoption) {
      const prepare = host.prepareAgentConfiguration.bind(host);
      host.prepareAgentConfiguration = (session, configuration) => prepare(session, withAgentCatalog(configuration, undefined));
    }
    await host.initialize();
  };
  const poll = async (read, predicate, description, beforeStop = false) => {
    const deadline = Date.now() + 15000;
    for (;;) {
      t.signal.throwIfAborted();
      if (failures.length) throw failures[0];
      if (beforeStop && originalSettled !== undefined) throw Error('The original parent settled before ' + description + ': ' + JSON.stringify(originalSettled));
      const value = await read();
      if (predicate(value)) return value;
      if (Date.now() >= deadline) throw Error(description + ' timed out');
      await delay(20);
    }
  };
  const abort = () => { for (const res of held) res.destroy(); void host?.request('session/cancel', { sessionId }, connection).catch(() => {}); };
  t.signal.addEventListener('abort', abort, { once: true });
  t.after(async () => {
    t.signal.removeEventListener('abort', abort);
    parentParked.resolve(); commandStarted.resolve();
    for (const res of held) res.destroy();
    const cleanup = await Promise.allSettled([
      bounded(Promise.resolve(host?.close()), 'Host/driver cleanup', 10000),
      writeFile(bRelease, 'cleanup release'),
    ]);
    endpoint.closeAllConnections(); await new Promise(resolve => endpoint.close(resolve));
    assert.equal(dirname(root), await realpath(tmpdir())); assert.ok(basename(root).startsWith('codebuddy-team-mixed-recovery-'));
    await rm(root, { recursive: true, force: true });
    for (const result of cleanup) if (result.status === 'rejected') throw result.reason;
  });
  await open();
  await store.update(state => {
    state.providers = [{ id: 'fixture', displayName: 'Isolated mixed recovery fixture', engine: 'openai_compatible',
      apiUrl: `http://127.0.0.1:${endpoint.address().port}/v1`, models: ['parent-model', 'member-model'], requiresAuth: false }];
    state.defaults = { providerId: 'fixture', modelId: 'parent-model' };
    state.toolPermissions = { [shell]: 'always_allow' };
  });
  const saveRole = (name, modelId, tools) => request('_codebuddy/agents/save', { profile: {
    name, avatar: '🔬', prompt: `Keep the assigned ${name} responsibility.`, capabilities: 'selected', skills: [], tools, mcpServers: [],
    inference: { model: { providerId: 'fixture', modelId }, thinkingEffort: modelId === 'member-model' ? 'low' : 'none' },
  } });
  const { profile: coordinator } = await saveRole('Mixed coordinator', 'parent-model', ['read']);
  const { profile: member } = await saveRole('Mixed member', 'member-model', ['read', shell]);
  const reference = { id: member.id, revision: member.revision };
  const { teams: [team] } = await request('_codebuddy/teams/save-batch', { operationId: randomUUID(), teams: [{
    id: randomUUID(), revision: 0, name: 'Mixed completed and live members', avatar: '🔬',
    main: { id: 'main', role: { id: coordinator.id, revision: coordinator.revision } },
    members: [{ id: 'worker_a', role: reference }, { id: 'worker_b', role: reference }],
  }] });
  ({ sessionId } = await request('session/new', { cwd: root, mcpServers: [], _meta: { enabledExtensions: ['developer'] } }));
  await request('_goose/unstable/session/rename', { sessionId, title: 'Mixed recovery fixture' });
  await request('_codebuddy/teams/select', { sessionId, id: team.id, revision: team.revision, expectedRevision: 0 });
  parentId = host.driver.nativeSessionId(sessionId);
  const harnessRequire = createRequire(new URL('../harness/package.json', import.meta.url));
  const { SubagentRuntime } = await import(pathToFileURL(harnessRequire.resolve('@deepseek-ai/dsh-subagent')).href);
  const original = SubagentRuntime.prototype.startActivation;
  const observing = t.mock.method(SubagentRuntime.prototype, 'startActivation', async function(spec) {
    const activation = await original.call(this, spec);
    if (spec.request.parent.id === parentId) {
      const binding = agentMemberBinding(store, activation.childId), parent = spec.request.parent;
      const child = parent.ctx.agents.get(activation.childId);
      assert.equal(binding.version, legacyAdoption ? 2 : 3); assert.equal(binding.parentSessionId, parentId);
      assert.equal(legacyAdoption ? binding.sourceKey : agentMemberAdoption(store, binding).sourceKey, `team:${team.id}:${team.revision}`);
      assert.equal(legacyAdoption ? binding.inputId : binding.rootInputId, originalInputId); assert.equal(binding.toolCallId, delegates[binding.slotId]);
      assert.equal(child.session.header.origin, 'subagent'); assert.equal(child.session.header.parentSession, parentId);
      assert.equal(parent.ctx.agents.isOwnedBy(child.id, parent), true);
      assert.equal(captured.has(binding.slotId), false);
      captured.set(binding.slotId, { activation, binding: structuredClone(binding), parent });
      activation.result.catch(() => {});
    }
    return activation;
  });
  const originalInputId = randomUUID();
  running = request('session/prompt', { sessionId, prompt: [{ type: 'text', text: markers.start }],
    _meta: { 'codeagentpro/source-message-id': originalInputId } });
  running.then(value => { originalSettled = value; }, error => { originalSettled = { error: String(error) }; });
  await poll(() => Promise.resolve(captured.size), size => size === 2, 'two actual native children', true);
  await poll(async () => { try { return await readFile(bStarted, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return ''; throw error; } },
    value => value.trim() === 'B_STARTED_ONCE', 'B command real start', true);
  commandStarted.resolve();
  const a = captured.get('worker_a'), b = captured.get('worker_b');
  const preStop = await poll(async () => {
    const [parent, aHistory, bHistory] = await Promise.all([native.history(parentId), native.history(a.activation.childId), native.history(b.activation.childId)]);
    return { parent, aHistory, bHistory, notice: notices(parent, a.activation.childId)[0] };
  }, value => terminal(value.aHistory)?.data.reason.kind === 'completed' && value.notice &&
    a.parent.inbox.nextStep.some(message => message.id === value.notice.id), 'A completed with its original notice pending while B runs', true);
  const notice = structuredClone(preStop.notice);
  const noticeState = (history, stage) => ({ stage, noticeId: notice.id,
    admitted: admissions(history, notice.id).length,
    matchingInputs: history.events.filter(event => event.type === 'user/message' && text(event.data).includes(aResult))
      .map(event => ({ seq: event.seq, id: event.data.id, sourceKind: event.data.source?.kind })),
    tail: history.events.slice(-14).map(event => ({ seq: event.seq, type: event.type,
      ...(event.type === 'agent/inbox/spliced' ? { fields: Object.keys(event.data),
        target: event.data.target, removedCount: event.data.removedCount, outcome: event.data.outcome,
        inserted: event.data.inserted.map(message => ({ id: message.id, sourceKind: message.source?.kind, sender: message.source?.senderSessionId })) } : {}) })),
  });
  t.diagnostic(JSON.stringify({ ...noticeState(preStop.parent, 'before Stop'),
    pending: a.parent.inbox.nextStep.map(message => ({ id: message.id, kind: message.source?.kind })) }));
  assert.equal(admissions(preStop.parent, notice.id).length, 0);
  assert.equal(notices(preStop.parent, a.activation.childId).length, 1);
  assert.equal(preStop.bHistory.events.filter(event => event.type === 'tool/call' && event.data.callId === bCallId).length, 1);
  assert.equal(preStop.bHistory.events.filter(event => event.type === 'tool/result' && event.data.message.toolCallId === bCallId).length, 0);
  assert.equal(terminal(preStop.bHistory), undefined);
  const completedA = preStop.aHistory.events.find(event => event.type === 'tool/result' && event.data.message.toolCallId === aCallId)?.data.message;
  assert.equal(completedA?.isError, false, 'A must have a successful native command receipt before the mixed Stop scenario: ' + JSON.stringify(completedA));
  assert.deepEqual((await readFile(aEffect, 'utf8')).trim().split(/\r?\n/), ['A_EFFECT_ONCE']);
  const beforeStopRequests = requests.length, beforeStopPosts = modelPosts;
  stopIssued = true;
  await request('session/cancel', { sessionId });
  assert.equal((await bounded(running, 'Compat Stop settlement')).stopReason, 'cancelled');
  observing.mock.restore();
  const stoppedB = await poll(() => native.history(b.activation.childId), history => terminal(history)?.data.reason.kind === 'aborted', 'B native parent Stop settlement');
  assert.equal(terminal(stoppedB).data.reason.reason?.kind, 'parent');
  const bResult = stoppedB.events.find(event => event.type === 'tool/result' && event.data.message.toolCallId === bCallId);
  assert.equal(bResult?.data.message.isError, true, JSON.stringify(bResult));
  assert.equal(terminal(await native.history(a.activation.childId)).data.reason.kind, 'completed');
  assert.equal(modelPosts, beforeStopPosts, 'Stop and child settlement must not issue any additional model POST');
  assert.equal(requests.length, beforeStopRequests);
  const stoppedParent = await native.history(parentId), admittedAtStop = admissions(stoppedParent, notice.id).length;
  t.diagnostic(JSON.stringify({ ...noticeState(stoppedParent, 'after Stop'),
    pending: a.parent.inbox.nextStep.map(message => ({ id: message.id, kind: message.source?.kind })) }));
  assert.ok(admittedAtStop <= 1);
  await writeFile(bRelease, 'release after the command has settled');
  await delay(200);
  await assert.rejects(access(forbidden));
  await native.exportSessionLog(parentId);
  const persistedBeforeClose = await journal(root, parentId);
  const pendingBeforeClose = pendingNotice(persistedBeforeClose, notice.id);
  assert.equal(pendingBeforeClose.pending, true, 'The original A notice must still be durably pending before Host.close');
  await host.close(); host = undefined; native = undefined;
  const persistedAfterClose = await journal(root, parentId);
  const pendingAfterClose = pendingNotice(persistedAfterClose, notice.id);
  t.diagnostic(JSON.stringify({ stage: 'Host.close completed before any cold open or load', noticeId: notice.id,
    beforeLastSeq: persistedBeforeClose.at(-1).seq, afterLastSeq: persistedAfterClose.at(-1).seq,
    before: pendingBeforeClose, after: pendingAfterClose,
    addedInboxSplices: persistedAfterClose.slice(persistedBeforeClose.length).filter(event => event.type === 'agent/inbox/spliced')
      .map(event => ({ seq: event.seq, target: event.data.target, start: event.data.start,
        removedCount: event.data.removedCount, outcome: event.data.outcome, inserted: event.data.inserted.length })) }));
  assert.equal(pendingAfterClose.pending, false);
  assert.equal(pendingAfterClose.removed.length, 1);
  assert.deepEqual(pendingAfterClose.removed[0], { seq: pendingAfterClose.removed[0].seq,
    target: 'next-step', start: 0, removedCount: 1, outcome: 'canceled', removedId: notice.id },
  'graceful native disposal must account for the precise original pending notification');
  const beforeLoadPosts = modelPosts, beforeLoadRequests = requests.length;
  await open();
  const lease = await request('_goose/unstable/workspace/lease/acquire', { requestedPath: root,
    expectedState: 'non-empty-directory', expectedIdentity: workspaceIdentity(root) });
  await request('session/load', { sessionId, cwd: root, mcpServers: [], _meta: { workspaceLeaseId: lease.leaseId } });
  const coldLoadModelPosts = modelPosts - beforeLoadPosts;
  assert.equal(coldLoadModelPosts, 0, 'cold Host initialization and load must not issue any model POST, including auxiliaries');
  assert.equal(requests.length, beforeLoadRequests);
  for (const child of [a, b]) assert.deepEqual(agentMemberBinding(store, child.activation.childId), child.binding);
  const expectedChildren = [a.activation.childId, b.activation.childId].sort();
  assert.deepEqual((await native.listSubagentChildren(parentId)).map(child => child.id).sort(), expectedChildren);
  const afterLoad = await native.history(parentId);
  t.diagnostic(JSON.stringify(noticeState(afterLoad, 'after cold load')));
  assert.equal(admissions(afterLoad, notice.id).length, admittedAtStop, 'load must not consume a pending notification');
  assert.equal(terminal(await native.history(b.activation.childId)).data.reason.kind, 'aborted');
  const summary = key => request('session/prompt', { sessionId, prompt: [{ type: 'text', text: `${markers[key]} 仅总结已有结果和停止状态，不继续成员，不重做原动作。` }],
    _meta: { 'codeagentpro/source-message-id': randomUUID() } });
  assert.equal((await bounded(summary('recover'), 'explicit summary input')).stopReason, 'end_turn');
  const recovery = requests.slice(beforeLoadRequests);
  assert.equal(recovery.length, 1); assert.equal(recovery[0].key, 'recover');
  const recovered = await native.history(parentId), acceptedNotice = admissions(recovered, notice.id);
  t.diagnostic(JSON.stringify({ ...noticeState(recovered, 'after explicit summary'),
    wireAResult: recovery[0].body.messages.some(message => message.role === 'user' && text(message).includes(aResult)) }));
  assert.equal(acceptedNotice.length, 0, 'shutdown-retired notices must not be revived as new native input');
  const context = recovered.events.findLast(event => event.type === 'user/message' && event.data.source?.kind === 'runtime-context' &&
    event.data.source.sections?.some(section => section.name === 'codebuddy:subagent-turns'));
  const section = context?.data.source.sections.find(section => section.name === 'codebuddy:subagent-turns');
  assert.ok(section, 'the fresh summary must receive the existing native execution-fact projection');
  const facts = JSON.parse(section.text.slice(section.text.indexOf('\n') + 1));
  assert.equal(facts.source, 'native-subagent-turns');
  assert.deepEqual(facts.children.map(child => child.id).sort(), expectedChildren);
  const aFact = facts.children.find(child => child.id === a.activation.childId), bFact = facts.children.find(child => child.id === b.activation.childId);
  assert.equal(aFact.state, 'ended'); assert.equal(aFact.reason, 'completed');
  assert.equal(bFact.state, 'ended'); assert.equal(bFact.reason, 'aborted'); assert.equal(bFact.cause, 'parent');
  assert.ok(recovery[0].body.messages.some(message => message.role === 'user' && text(message).includes(section.text)),
    'the exact native A/B state snapshot must reach the actual summary HTTP body');
  // Native graceful disposal retires notices, while child history keeps the
  // full result. The current contract does not automatically return that body.
  assert.equal(recovery[0].body.messages.some(message => text(message).includes(aResult)), false);
  assert.ok((await native.history(a.activation.childId)).events.some(event => event.type === 'assistant/message' && text(event.data.message).includes(aResult)),
    'A full result must remain readable in its original child history');
  assert.equal((await bounded(summary('again'), 'second explicit summary input')).stopReason, 'end_turn');
  assert.equal(admissions(await native.history(parentId), notice.id).length, 0);
  assert.equal(requests.filter(request => request.key === 'a').length, 2);
  assert.equal(requests.filter(request => request.key === 'b').length, 1);
  for (const child of [a, b]) {
    const history = await native.history(child.activation.childId), callId = child === a ? aCallId : bCallId;
    assert.equal(history.events.filter(event => event.type === 'tool/call' && event.data.callId === callId).length, 1);
    assert.deepEqual(agentMemberBinding(store, child.activation.childId), child.binding);
  }
  assert.deepEqual((await native.listSubagentChildren(parentId)).map(child => child.id).sort(), expectedChildren);
  assert.deepEqual((await readFile(aEffect, 'utf8')).trim().split(/\r?\n/), ['A_EFFECT_ONCE']);
  assert.deepEqual((await readFile(bStarted, 'utf8')).trim().split(/\r?\n/), ['B_STARTED_ONCE']);
  await assert.rejects(access(forbidden)); assert.deepEqual(failures, []);
  t.diagnostic(JSON.stringify({ boundary: 'v2 mixed state Stop and full cold recovery', parentId,
    a: { childId: a.activation.childId, callId: aCallId, noticeId: notice.id, pendingBeforeStop: true,
      admittedAtStop, admittedAfterSummary: acceptedNotice.length, shutdownRetirement: pendingAfterClose.removed[0],
      modelRequests: 2, effects: 1, fullResultInChildHistory: true, fullResultAutomaticallyReturned: false },
    b: { childId: b.activation.childId, callId: bCallId, modelRequests: 1, stoppedBy: 'parent', starts: 1, lateEffects: 0 },
    coldLoadModelPosts, originalChildrenPreserved: true,
    recoveryFacts: [{ id: aFact.id, state: aFact.state, reason: aFact.reason }, { id: bFact.id, state: bFact.state, reason: bFact.reason, cause: bFact.cause }] }));
});
