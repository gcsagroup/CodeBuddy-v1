import test from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, realpath, readFile, writeFile, glob, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { openStore } from '../store.mjs';
import { Compat } from '../compat.mjs';
import { createConversationDriver } from '../conversation-driver.mjs';
import { createHarnessDriver } from '../harness/index.mjs';
import { agentMemberBinding } from '../agent-members.mjs';
import { withAgentCatalog } from '../agent-configurations.mjs';
import { agentInputConfiguration } from '../agent-profiles.mjs';
import { workspaceIdentity } from '../workspaces.mjs';
import { replyToNoActionReview } from '../harness/test/review-fixture.mjs';
import { answerTitleRequest } from './fixtures/title-request.mjs';

const text = message => typeof message.content === 'string' ? message.content :
  (message.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n');
const quote = value => "'" + value.replaceAll("'", process.platform === 'win32' ? "''" : "'\\''") + "'";
function bounded(promise, description, timeout = 20000) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error(description + ' timed out')), timeout);
  })]).finally(() => clearTimeout(timer));
}
async function journal(root, id) {
  const files = [];
  for await (const file of glob(join(root, 'native', 'sessions/**', id, 'session.v4.jsonl').replaceAll('\\', '/'))) files.push(file);
  assert.equal(files.length, 1, `One original native journal must exist for ${id}`);
  const raw = await readFile(files[0], 'utf8');
  return { raw, events: raw.trim().split(/\r?\n/).map(JSON.parse) };
}

for (const phase of ['creation-ack', 'pending-notice']) test(`v2 team crash recovery preserves ${phase} without replaying the dispatched member action`, { timeout: 60000 }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'codebuddy-team-crash-')));
  const suffix = randomUUID(), effect = join(root, 'effect-count.txt');
  const markers = Object.fromEntries(['start', 'child', 'recover', 'follow', 'childFollow', 'again'].map(key => [key, `TEAM_CRASH_${key}_${suffix}`]));
  const shellName = process.platform === 'win32' ? 'pwsh' : 'bash';
  const command = process.platform === 'win32'
    ? `Add-Content -LiteralPath ${quote(effect)} -Value TEAM_EFFECT_ONCE; Write-Output TEAM_EFFECT_RECORDED`
    : `printf 'TEAM_EFFECT_ONCE\n' >> ${quote(effect)}; printf TEAM_EFFECT_RECORDED`;
  const effectCallId = 'effect-' + suffix, delegationCallId = 'delegate-' + suffix;
  const requests = [], failures = [], held = new Set(), parentAfterAck = Promise.withResolvers(), childAfterEffect = Promise.withResolvers();
  let worker, host, native, store, barrier;
  const endpoint = createServer(async (req, res) => {
    try {
      if (req.method === 'GET') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'parent-model' }, { id: 'member-model' }] }));
      let raw = ''; for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      if (replyToNoActionReview(body, res) || answerTitleRequest(body, res)) return;
      const index = body.messages.findLastIndex(message => message.role === 'user' && Object.values(markers).some(marker => text(message).includes(marker)));
      const key = Object.keys(markers).find(candidate => text(body.messages[index] ?? {}).includes(markers[candidate]));
      assert.ok(key, 'every non-review fixture request must belong to an explicit test assignment');
      const done = body.messages.slice(index + 1).filter(message => message.role === 'tool');
      requests.push({ key, body });
      const reply = (content, call) => {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const delta = call ? { role: 'assistant', tool_calls: [{ index: 0, id: call.id, type: 'function',
          function: { name: call.name, arguments: JSON.stringify(call.args) } }] } : { role: 'assistant', content };
        for (const [value, finish_reason] of [[delta, null], [{}, call ? 'tool_calls' : 'stop']])
          res.write(`data: ${JSON.stringify({ id: randomUUID(), object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta: value, finish_reason }] })}\n\n`);
        res.end('data: [DONE]\n\n');
      };
      const hold = () => { held.add(res); res.once('close', () => held.delete(res)); };
      if (key === 'start') {
        assert.equal(body.model, 'parent-model');
        if (!done.length) return reply('', { id: delegationCallId, name: 'subagent', args: { member: 'worker', prompt: markers.child } });
        hold(); parentAfterAck.resolve(); return;
      }
      if (key === 'child') {
        assert.equal(body.model, 'member-model');
        assert.equal(body.reasoning_effort, 'low');
        // Wait for the actual effect within the worker's crash deadline.
        // A short shell timeout can promote the command before the barrier.
        if (!done.length) return reply('', { id: effectCallId, name: shellName, args: { command, description: 'Append one isolated crash evidence line' } });
        assert.equal(done.length, 1, 'the original child action must have exactly one actual tool receipt');
        childAfterEffect.resolve();
        if (phase === 'creation-ack') { hold(); return; }
        await bounded(Promise.race([parentAfterAck.promise, new Promise(resolve => res.once('close', resolve))]), 'parent ACK response');
        if (!res.destroyed) reply('CONFIRMED_TEAM_CRASH_RESULT');
        return;
      }
      if (key === 'follow') {
        if (!done.length) return reply('', { id: 'follow-' + suffix, name: 'send_message', args: { agent_id: barrier.childId, message: markers.childFollow } });
        return reply('The original member was explicitly continued for a new check.');
      }
      if (key === 'childFollow') {
        assert.equal(body.model, 'member-model');
        assert.equal(body.reasoning_effort, 'low');
        if (!done.length) return reply('', { id: 'read-' + suffix, name: 'read', args: { file_path: effect } });
        return reply('CHILD_RESUMED_WITH_RECEIPT');
      }
      reply('RECOVERY_CHECK_ONLY: preserve confirmed effects and do not repeat the earlier action.');
    } catch (error) { failures.push(error); res.destroy(error); }
  });
  await new Promise(resolve => endpoint.listen(0, '127.0.0.1', resolve));
  const stopWorker = async () => {
    if (worker && worker.exitCode === null && !worker.signalCode) {
      const exited = once(worker, 'exit');
      assert.equal(worker.kill('SIGKILL'), true);
      await bounded(exited, 'isolated worker termination', 5000);
    }
  };
  const abort = () => { for (const response of held) response.destroy(); if (worker?.exitCode === null && !worker.signalCode) worker.kill('SIGKILL'); };
  t.signal.addEventListener('abort', abort, { once: true });
  t.after(async () => {
    t.signal.removeEventListener('abort', abort);
    parentAfterAck.resolve();
    for (const response of held) response.destroy();
    const cleanup = await Promise.allSettled([stopWorker(), bounded(Promise.resolve(host?.close()), 'restored Host cleanup', 10000)]);
    endpoint.closeAllConnections(); await new Promise(resolve => endpoint.close(resolve));
    assert.equal(dirname(root), await realpath(tmpdir()));
    assert.ok(basename(root).startsWith('codebuddy-team-crash-'));
    await rm(root, { recursive: true, force: true });
    for (const result of cleanup) if (result.status === 'rejected') throw result.reason;
  });
  const input = { phase, root, markers, shellName, effectCallId, teamId: randomUUID(), operationId: randomUUID(), originalInputId: randomUUID(),
    apiUrl: `http://127.0.0.1:${endpoint.address().port}/v1` };
  const inputFile = join(root, 'worker-input.json'); await writeFile(inputFile, JSON.stringify(input));
  worker = fork(new URL('./fixtures/team-member-crash-worker.mjs', import.meta.url), [inputFile], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true });
  let stderr = ''; worker.stderr.on('data', bytes => { stderr = (stderr + bytes).slice(-12000); });
  const exitedBeforeBarrier = once(worker, 'exit').then(([code, signal]) => { throw Error(`Worker exited before boundary (${code}/${signal}): ${stderr}`); });
  const aborted = new Promise((_, reject) => t.signal.addEventListener('abort', () => reject(t.signal.reason), { once: true }));
  barrier = await bounded(Promise.race([once(worker, 'message').then(([value]) => value), exitedBeforeBarrier, aborted]), 'native crash barrier', 30000);
  assert.equal(barrier.stage, 'native-crash-boundary'); assert.equal(barrier.phase, phase); assert.equal(barrier.pid, worker.pid);
  await bounded(Promise.race([childAfterEffect.promise, exitedBeforeBarrier, aborted]), 'actual child request after the committed effect');
  const parentPrefix = await journal(root, barrier.parentId), childPrefix = await journal(root, barrier.childId);
  const parentCall = parentPrefix.events.filter(event => event.type === 'tool/call' && event.data.callId === barrier.delegationCallId);
  assert.equal(parentCall.length, 1); assert.equal(parentCall[0].data.name, 'subagent');
  assert.equal(barrier.delegationCallId, delegationCallId);
  const acknowledgements = parentPrefix.events.filter(event => event.type === 'tool/result' && event.data.message.toolCallId === delegationCallId);
  assert.equal(acknowledgements.length, phase === 'creation-ack' ? 0 : 1);
  if (acknowledgements.length) assert.equal(acknowledgements[0].data.message.isError, false);
  const effectReceipts = childPrefix.events.filter(event => event.type === 'tool/result' && event.data.message.toolCallId === effectCallId);
  assert.equal(effectReceipts.length, 1); assert.equal(effectReceipts[0].data.message.isError, false);
  assert.equal(childPrefix.events.filter(event => event.type === 'tool/call' && event.data.callId === effectCallId).length, 1);
  assert.equal(childPrefix.events.filter(event => event.type === 'user/message' && event.data.id === barrier.initialMessageId).length, 1);
  const countEffects = async () => (await readFile(effect, 'utf8')).trim().split(/\r?\n/).filter(Boolean);
  assert.match(JSON.stringify(effectReceipts[0].data.message.content), /TEAM_EFFECT_RECORDED/);
  assert.deepEqual(await countEffects(), ['TEAM_EFFECT_ONCE']);
  const notices = parentPrefix.events.flatMap(event => event.type === 'agent/inbox/spliced' ? event.data.inserted : [])
    .filter(message => message.source?.kind === 'subagent-settled' && message.source.senderSessionId === barrier.childId);
  const childEnds = childPrefix.events.filter(event => event.type === 'turn/end');
  if (phase === 'creation-ack') { assert.equal(childEnds.length, 0); assert.deepEqual(notices, []); }
  else {
    assert.equal(childEnds.length, 1); assert.equal(childEnds[0].data.reason.kind, 'completed');
    assert.ok(childPrefix.events.some(event => event.type === 'assistant/message' && JSON.stringify(event.data).includes('CONFIRMED_TEAM_CRASH_RESULT')));
    assert.equal(notices.length, 1); assert.equal(notices[0].id, barrier.noticeId);
    assert.equal(barrier.noticePending, true);
    const insertion = parentPrefix.events.find(event => event.type === 'agent/inbox/spliced' && event.data.inserted.some(message => message.id === barrier.noticeId));
    assert.equal(insertion.data.target, 'next-step', 'settlement while the parent is running must be parked at its native step boundary');
    assert.equal(parentPrefix.events.filter(event => event.type === 'user/message' && event.data.id === barrier.noticeId).length, 0);
  }
  const beforeCrash = requests.length, originalChildRequests = requests.filter(request => request.key === 'child').length;
  assert.equal(originalChildRequests, 2, 'the original child dispatched its action then entered exactly one subsequent request');
  assert.equal(requests.filter(request => request.key === 'start').length, phase === 'creation-ack' ? 1 : 2);
  t.diagnostic(JSON.stringify({ boundary: 'flushed native prefix before SIGKILL', phase, parentId: barrier.parentId,
    childId: barrier.childId, initialMessageId: barrier.initialMessageId, delegationCallId,
    parentCallSeq: parentCall[0].seq, parentAckSeq: acknowledgements[0]?.seq,
    effectCallId, effectResultSeq: effectReceipts[0].seq, childTerminal: childEnds[0]?.data.reason.kind,
    noticeId: barrier.noticeId, noticePendingAt: barrier.noticePending ? 'next-step' : undefined,
    noticeAdmissions: parentPrefix.events.filter(event => event.type === 'user/message' && event.data.id === barrier.noticeId).length,
    originalChildRequests, effects: (await countEffects()).length }));
  assert.equal(worker.exitCode, null); assert.equal(worker.signalCode, null);
  await stopWorker();
  t.diagnostic(JSON.stringify({ boundary: 'SIGKILL observed', phase, pid: worker.pid, signal: worker.signalCode, exitCode: worker.exitCode }));
  assert.deepEqual(failures, []);
  store = await openStore(join(root, 'host'));
  const binding = agentMemberBinding(store, barrier.childId);
  assert.equal(binding.version, 2); assert.equal(binding.parentSessionId, barrier.parentId);
  assert.equal(binding.sourceKey, `team:${input.teamId}:1`); assert.equal(binding.slotId, 'worker');
  assert.equal(binding.inputId, input.originalInputId); assert.equal(binding.toolCallId, delegationCallId);
  const adopted = agentInputConfiguration(store.readSession(barrier.sessionId), input.originalInputId);
  assert.equal(adopted.key, binding.adoptionKey);
  const connection = { notify() {}, async ask() { throw Error('Recovery must not ask for approval'); } };
  const open = async () => {
    store = await openStore(join(root, 'host'));
    native = await createHarnessDriver({ dataDir: join(root, 'native'), cwd: root });
    host = new Compat(store, createConversationDriver(native, store));
    const prepare = host.prepareAgentConfiguration.bind(host);
    host.prepareAgentConfiguration = (session, configuration) => prepare(session, withAgentCatalog(configuration, undefined));
    await host.initialize();
    const lease = await host.request('_goose/unstable/workspace/lease/acquire', {
      requestedPath: root, expectedState: 'non-empty-directory', expectedIdentity: workspaceIdentity(root),
    }, connection);
    await host.request('session/load', { sessionId: barrier.sessionId, cwd: root, mcpServers: [], _meta: { workspaceLeaseId: lease.leaseId } }, connection);
  };
  const prompt = marker => bounded(host.request('session/prompt', { sessionId: barrier.sessionId, prompt: [{ type: 'text', text: marker }],
    _meta: { 'codeagentpro/source-message-id': randomUUID() } }, connection), 'explicit recovery input');
  await open();
  assert.equal(requests.length, beforeCrash, 'cold load must not infer or wake an old assignment');
  assert.deepEqual(agentMemberBinding(store, barrier.childId), binding);
  assert.equal((await prompt(markers.recover)).stopReason, 'end_turn');
  const recoveryRequests = requests.slice(beforeCrash);
  assert.equal(recoveryRequests.length, 1, 'the first explicit recovery must enter exactly one model request, including its parked notice');
  assert.equal(recoveryRequests[0].key, 'recover');
  const recovered = await native.history(barrier.parentId);
  const returned = recovered.events.filter(event => event.type === 'tool/result' && event.data.message.toolCallId === delegationCallId);
  assert.equal(returned.length, 1);
  if (phase === 'creation-ack') { assert.equal(returned[0].data.message.isError, true); assert.equal(returned[0].data.error.code, 'TOOL_OUTCOME_UNKNOWN'); }
  else {
    assert.deepEqual(returned[0], acknowledgements[0]);
    const delivered = recovered.events.filter(event => event.type === 'user/message' && event.data.id === barrier.noticeId);
    assert.equal(delivered.length, 1); assert.deepEqual(delivered[0].data, notices[0]);
    const firstRecovery = recoveryRequests[0];
    const blocks = notices[0].content.filter(block => block.type === 'text').map(block => block.text);
    assert.equal(blocks.at(-1), 'CONFIRMED_TEAM_CRASH_RESULT');
    const wireNotice = firstRecovery.body.messages.filter(message => message.role === 'user').map(text)
      .find(content => content.includes(blocks[0]));
    assert.ok(wireNotice, 'the first recovery HTTP must contain the original full settlement content, not its truncated display summary');
    let position = 0;
    for (const block of blocks) {
      const index = wireNotice.indexOf(block, position);
      assert.ok(index >= position, 'all original notice text blocks must reach the actual model in order');
      position = index + block.length;
    }
    assert.ok(firstRecovery.body.messages.some(message => message.role === 'user' && text(message).includes(markers.recover)));
  }
  assert.equal(requests.filter(request => request.key === 'child').length, originalChildRequests, 'recovery must not replay the dispatched child task');
  assert.deepEqual(await countEffects(), ['TEAM_EFFECT_ONCE']);
  assert.deepEqual((await native.listSubagentChildren(barrier.parentId)).map(child => child.id), [barrier.childId]);
  assert.equal((await prompt(markers.follow)).stopReason, 'end_turn');
  const childHistory = await native.history(barrier.childId);
  const readCall = childHistory.events.find(event => event.type === 'tool/call' && event.data.callId === 'read-' + suffix);
  assert.equal(readCall?.data.name, 'read');
  const readResult = childHistory.events.find(event => event.type === 'tool/result' && event.data.message.toolCallId === readCall.data.callId)?.data.message;
  assert.equal(readResult?.isError, false); assert.match(JSON.stringify(readResult), /TEAM_EFFECT_ONCE/);
  assert.deepEqual(await countEffects(), ['TEAM_EFFECT_ONCE']);
  assert.equal(requests.filter(request => request.key === 'child').length, originalChildRequests);
  assert.deepEqual(agentMemberBinding(store, barrier.childId), binding);
  assert.ok((await native.exportSessionLog(barrier.parentId)).startsWith(parentPrefix.raw));
  assert.ok((await native.exportSessionLog(barrier.childId)).startsWith(childPrefix.raw));
  const beforeReopen = requests.length;
  await host.close(); host = undefined;
  await open();
  assert.equal(requests.length, beforeReopen, 'a second cold load cannot replay completed work or notifications');
  assert.equal((await prompt(markers.again)).stopReason, 'end_turn');
  if (phase === 'pending-notice') assert.equal((await native.history(barrier.parentId)).events.filter(event => event.type === 'user/message' && event.data.id === barrier.noticeId).length, 1);
  assert.equal(requests.filter(request => request.key === 'child').length, originalChildRequests);
  assert.deepEqual(await countEffects(), ['TEAM_EFFECT_ONCE']);
  assert.deepEqual((await native.listSubagentChildren(barrier.parentId)).map(child => child.id), [barrier.childId]);
  assert.deepEqual(failures, []);
  t.diagnostic(JSON.stringify({ phase, parentId: barrier.parentId, childId: barrier.childId, bindingVersion: binding.version,
    sourceKey: binding.sourceKey, originalInputId: binding.inputId, delegationCallId, effectCallId,
    explicitReadCallId: readCall.data.callId, noticeId: barrier.noticeId, preCrashAcknowledgements: acknowledgements.length,
    recoveredAcknowledgement: phase === 'creation-ack' ? 'TOOL_OUTCOME_UNKNOWN' : 'original success',
    originalChildRequests, effects: 1, noticesAdmitted: phase === 'pending-notice' ? 1 : undefined, sameOriginalChild: true }));
});
