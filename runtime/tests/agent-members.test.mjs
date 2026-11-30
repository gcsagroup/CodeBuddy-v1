import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { openStore } from '../store.mjs';
import { DEFAULT_AGENT_PRESETS } from '../agent-presets.mjs';
import { agentMemberBinding, bindAgentMember, createAgentMemberId, requiresAgentMemberBinding } from '../agent-members.mjs';

test('native member configuration is durable and cannot be rebound after role changes or a lost acknowledgement', async t => {
  const root = await mkdtemp(join(tmpdir(), 'agent-member-binding-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = await openStore(root);
  const input = { childId: createAgentMemberId(), parentSessionId: randomUUID(), inputId: 'native-input',
    toolCallId: 'delegation-call', profile: structuredClone(DEFAULT_AGENT_PRESETS[0].profile) };
  const first = await bindAgentMember(store, input);
  assert.deepEqual(agentMemberBinding({ read: keys => store.read(keys) }, input.childId), first,
    'read-only legacy Store stubs remain compatible');
  const reopened = await openStore(root);
  assert.deepEqual(agentMemberBinding(reopened, input.childId), first);
  assert.deepEqual(await bindAgentMember(reopened, input), first, 'retrying the same binding must preserve its original identity');
  await assert.rejects(bindAgentMember(reopened, { ...input, profile: { ...input.profile, prompt: 'Changed without a revision' } }),
    /different configuration binding/);
  await assert.rejects(bindAgentMember(reopened, { ...input, parentSessionId: randomUUID() }), /different configuration binding/);
  assert.deepEqual(agentMemberBinding(reopened, input.childId), first);
  assert.equal(Object.hasOwn(first, 'status'), false, 'a saved binding does not prove a native member exists');
});

test('missing new member bindings remain distinguishable from legacy native children', async t => {
  const root = await mkdtemp(join(tmpdir(), 'agent-member-binding-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = await openStore(root);
  const missing = createAgentMemberId(), legacy = randomUUID();
  assert.equal(requiresAgentMemberBinding(missing), true);
  assert.equal(agentMemberBinding(store, missing), undefined);
  assert.equal(requiresAgentMemberBinding(legacy), false);
  assert.equal(agentMemberBinding(store, legacy), undefined);
  await store.update(state => { state.agentMembers = { [missing]: { version: 99 } }; }, ['agentMembers']);
  assert.throws(() => agentMemberBinding(store, missing), /Invalid agent member configuration binding/);
});
