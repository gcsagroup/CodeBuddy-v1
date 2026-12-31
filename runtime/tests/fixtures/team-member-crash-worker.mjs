import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { openStore } from '../../store.mjs';
import { Compat } from '../../compat.mjs';
import { createConversationDriver } from '../../conversation-driver.mjs';
import { createHarnessDriver } from '../../harness/index.mjs';
import { agentMemberBinding } from '../../agent-members.mjs';
import { withAgentCatalog } from '../../agent-configurations.mjs';

const input = JSON.parse(await readFile(process.argv[2], 'utf8'));
const deadline = setTimeout(() => {
  process.stderr.write('Team crash worker did not reach its native boundary within 25 seconds\n');
  process.exit(1);
}, 25000);
process.once('disconnect', () => process.exit(2));

async function main() {
  const store = await openStore(join(input.root, 'host'));
  const native = await createHarnessDriver({ dataDir: join(input.root, 'native'), cwd: input.root });
  const host = new Compat(store, createConversationDriver(native, store));
  // This regression targets pre-catalog v2 snapshots, matching the legacy member fixture.
  const prepare = host.prepareAgentConfiguration.bind(host);
  host.prepareAgentConfiguration = (session, configuration) => prepare(session, withAgentCatalog(configuration, undefined));
  await host.initialize();
  await store.update(state => {
    state.providers = [{ id: 'fixture', displayName: 'Isolated crash fixture', engine: 'openai_compatible',
      apiUrl: input.apiUrl, models: ['parent-model', 'member-model'], requiresAuth: false }];
    state.defaults = { providerId: 'fixture', modelId: 'parent-model' };
    state.toolPermissions = { [input.shellName]: 'always_allow' };
  });
  const connection = { notify() {}, async ask() { throw Error('The isolated crash fixture must not ask for approval'); } };
  const request = (method, params) => host.request(method, params, connection);
  const saveRole = (name, modelId, tools) => request('_codebuddy/agents/save', { profile: {
    name, avatar: '🔬', prompt: `Keep the assigned ${name} responsibility.`,
    capabilities: 'selected', skills: [], tools, mcpServers: [],
    inference: { model: { providerId: 'fixture', modelId }, thinkingEffort: modelId === 'member-model' ? 'low' : 'none' },
  } });
  const { profile: mainRole } = await saveRole('Crash coordinator', 'parent-model', ['read']);
  const { profile: memberRole } = await saveRole('Crash member', 'member-model', ['read', input.shellName]);
  const { teams: [team] } = await request('_codebuddy/teams/save-batch', { operationId: input.operationId, teams: [{
    id: input.teamId, revision: 0, name: 'Native crash boundary', avatar: '🔬',
    main: { id: 'main', role: { id: mainRole.id, revision: mainRole.revision } },
    members: [{ id: 'worker', role: { id: memberRole.id, revision: memberRole.revision } }],
  }] });
  const { sessionId } = await request('session/new', { cwd: input.root, mcpServers: [], _meta: { enabledExtensions: ['developer'] } });
  // The child has to write the isolated ledger before crash recovery is testable.
  await request('session/set_mode', { sessionId, modeId: 'workspace-write' });
  await request('_codebuddy/teams/select', { sessionId, id: team.id, revision: team.revision, expectedRevision: 0 });
  const parentId = host.driver.nativeSessionId(sessionId);
  const harnessRequire = createRequire(new URL('../../harness/package.json', import.meta.url));
  const { SubagentRuntime } = await import(pathToFileURL(harnessRequire.resolve('@deepseek-ai/dsh-subagent')).href);
  const startActivation = SubagentRuntime.prototype.startActivation, captured = Promise.withResolvers();
  SubagentRuntime.prototype.startActivation = async function(spec) {
    const activation = await startActivation.call(this, spec);
    if (spec.request.parent.id !== parentId) return activation;
    const child = spec.request.parent.ctx.agents.get(activation.childId);
    assert.equal(child?.session.header.origin, 'subagent');
    assert.equal(child.session.header.parentSession, parentId);
    assert.equal(spec.request.parent.ctx.agents.isOwnedBy(child.id, spec.request.parent), true);
    const binding = agentMemberBinding(store, activation.childId);
    if (binding.version !== 2) {
      const error = new Error(`Crash fixture expected a legacy v2 binding, received v${binding.version}`);
      captured.reject(error);
      throw error;
    }
    assert.equal(binding.parentSessionId, parentId);
    assert.equal(binding.sourceKey, `team:${team.id}:${team.revision}`);
    assert.equal(binding.slotId, 'worker');
    captured.resolve({ activation, binding, parent: spec.request.parent });
    // Hold only the fulfilled public creation ACK, after native acceptance.
    // The test parent kills this process; no synchronous mutator is replaced.
    if (input.phase === 'creation-ack') await new Promise((_, reject) => {
      spec.signal.addEventListener('abort', () => reject(spec.signal.reason), { once: true });
      spec.signal.throwIfAborted();
    });
    return activation;
  };
  const running = request('session/prompt', { sessionId, prompt: [{ type: 'text', text: input.markers.start }],
    _meta: { 'codeagentpro/source-message-id': input.originalInputId } });
  const premature = running.then(() => { throw Error('The parent settled before the crash boundary'); });
  const { activation, binding, parent } = await Promise.race([captured.promise, premature]);
  if (input.phase === 'pending-notice') await Promise.race([activation.result, premature]);
  let parentEvents, childEvents, notice;
  for (;;) {
    const [parent, child] = await Promise.all([native.history(parentId), native.history(activation.childId)]);
    parentEvents = parent.events; childEvents = child.events;
    const effectResult = childEvents.find(event => event.type === 'tool/result' && event.data.message.toolCallId === input.effectCallId);
    const ack = parentEvents.find(event => event.type === 'tool/result' && event.data.message.toolCallId === binding.toolCallId);
    const end = childEvents.findLast(event => event.type === 'turn/end');
    notice = parentEvents.flatMap(event => event.type === 'agent/inbox/spliced' ? event.data.inserted : [])
      .find(message => message.source?.kind === 'subagent-settled' && message.source.senderSessionId === activation.childId);
    if (effectResult?.data.message.isError === false && (input.phase === 'creation-ack'
      ? !ack && !end
      : ack?.data.message.isError === false && end?.data.reason.kind === 'completed' && notice)) break;
    await Promise.race([delay(20), premature]);
  }
  if (notice) {
    assert.equal(parentEvents.some(event => event.type === 'user/message' && event.data.id === notice.id), false);
    // Native settlement steers to next-step while this parent HTTP is held.
    assert.ok(parent.inbox.nextStep.some(message => message.id === notice.id), 'the original native notice must still be pending at the next step, not only historical');
  }
  assert.equal(childEvents.filter(event => event.type === 'tool/call' && event.data.name === input.shellName).length, 1);
  assert.equal(childEvents.filter(event => event.type === 'user/message' && event.data.id === activation.messageId).length, 1);
  await Promise.all([native.exportSessionLog(parentId), native.exportSessionLog(activation.childId)]);
  await new Promise((resolve, reject) => process.send({ stage: 'native-crash-boundary', phase: input.phase, pid: process.pid,
    sessionId, parentId, childId: activation.childId, initialMessageId: activation.messageId,
    delegationCallId: binding.toolCallId, noticeId: notice?.id,
    noticePending: notice ? parent.inbox.nextStep.some(message => message.id === notice.id) : false }, error => error ? reject(error) : resolve()));
  await premature;
}

main().catch(error => {
  clearTimeout(deadline);
  process.stderr.write((error.stack ?? String(error)) + '\n');
  process.exit(1);
});
