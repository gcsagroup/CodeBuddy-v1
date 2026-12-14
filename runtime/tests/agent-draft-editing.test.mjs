import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { openStore } from '../store.mjs';
import { agentDraftTools } from '../agent-draft-tools.mjs';
import { agentTeamRequest } from '../agent-teams.mjs';
import { agentAllowsTool } from '../agent-profile-schema.mjs';

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'codebuddy-draft-edit-')));
  t.after(async () => {
    assert.equal(dirname(root), await realpath(tmpdir()));
    assert.ok(basename(root).startsWith('codebuddy-draft-edit-'));
    await rm(root, { recursive: true, force: true });
  });
  const store = await openStore(root), sessionId = randomUUID();
  const catalog = { agents: [], skills: [{ name: 'review' }], tools: [], mcpServers: [], models: [] };
  let catalogFailure = false;
  const tools = agentDraftTools({ session: { id: sessionId }, store, catalog: async () => {
    if (catalogFailure) throw Error('catalog unavailable');
    return catalog;
  } });
  const context = () => {
    const controller = new AbortController();
    const origin = { nativeSessionId: sessionId, eventSeq: 12, callId: randomUUID(), eventType: 'tool/call' };
    return { sessionId, signal: controller.signal, controller, prepareAgentDraft: async () => ({
      origin, assertCurrent: () => controller.signal.throwIfAborted(),
    }) };
  };
  const call = async (name, input, ctx = context()) => {
    const tool = tools.find(value => value.name === name);
    assert.ok(tool, `The ${name} tool must be available`);
    return tool.execute(input, ctx);
  };
  const host = { store, agentDraftCatalog: async () => catalog };
  return { store, sessionId, catalog, context, call, host, failCatalog: () => { catalogFailure = true; } };
}

test('a clear custom-agent request produces a usable inherited draft without configuring internal tools', async t => {
  const f = await fixture(t);
  const receipt = await f.call('propose_custom_agent', { profile: {
    name: '代码审查助手', description: '指出代码问题并说明影响。', prompt: '按实际证据报告代码问题、位置和影响。', skills: ['review'],
  } });
  const { draft } = await agentTeamRequest(f.host, 'draft', { id: receipt.candidateId, source: receipt.source });
  assert.equal(draft.profiles[0].description, '指出代码问题并说明影响。');
  assert.equal(draft.profiles[0].capabilities, 'inherit');
  assert.equal(agentAllowsTool(draft.profiles[0], 'read'), true);
  assert.equal(draft.profiles[0].inference, undefined, 'creating a role does not pin the creator model');
  assert.equal(f.store.read(['agentProfiles']).agentProfiles, undefined);
  await assert.rejects(f.call('propose_custom_agent', { profile: {
    name: 'Invalid', prompt: 'Review', tools: ['write'], capabilities: 'selected',
  } }), /field|Invalid/i);
});

test('chat edits keep draft identity, preserve untouched fields, and replay their own immutable receipt', async t => {
  const f = await fixture(t), created = await f.call('propose_custom_agent', { profile: {
    name: 'Original', prompt: 'Do not change this instruction.', tags: ['审查'],
    inference: { thinkingEffort: 'high' },
  } });
  const original = await f.call('read_agent_draft', { id: created.candidateId });
  const originalSourceKey = f.store.read(['agentConfigurationDrafts']).agentConfigurationDrafts[0].sourceKey;
  const ctx = f.context(), input = { id: created.candidateId, expectedRevision: 1, changes: { name: 'A' } };
  const first = await f.call('update_agent_draft', input, ctx);
  await f.call('update_agent_draft', { id: input.id, expectedRevision: 2, changes: { name: 'B' } });
  assert.deepEqual(await f.call('update_agent_draft', input, ctx), first, 'retry A cannot be reported as later edit B');
  const current = await f.call('read_agent_draft', { id: input.id });
  assert.equal(current.revision, 3);
  assert.equal(current.profile.name, 'B');
  assert.equal(current.profile.prompt, original.profile.prompt);
  assert.deepEqual(current.profile.tags, ['审查']);
  const stored = f.store.read(['agentConfigurationDrafts']).agentConfigurationDrafts[0];
  assert.equal(stored.profiles[0].id, original.profile.id);
  assert.equal(stored.profiles[0].revision, 0);
  assert.equal(stored.sourceKey, originalSourceKey);
  assert.equal(f.store.read(['agentProfiles']).agentProfiles, undefined);
  f.failCatalog();
  assert.deepEqual(await f.call('update_agent_draft', input, ctx), first, 'a successful edit receipt must recover without an available catalog');
});

test('manual staging ACK recovery returns the old operation independently from the latest candidate', async t => {
  const f = await fixture(t), created = await f.call('propose_custom_agent', { profile: { name: 'Original', prompt: 'Review' } });
  const command = { id: created.candidateId, expectedRevision: 1, source: created.source,
    operationId: randomUUID(), changes: { name: 'Manual' } };
  const staged = await agentTeamRequest(f.host, 'update-draft', command);
  await f.call('update_agent_draft', { id: command.id, expectedRevision: 2, changes: { name: 'Later chat' } });
  const loaded = await agentTeamRequest(f.host, 'draft', { id: command.id, source: created.source, operationId: command.operationId });
  assert.deepEqual(loaded.updateResult, staged);
  assert.equal(loaded.draft.profiles[0].name, 'Later chat');
  const unavailable = { ...f.host, agentDraftCatalog: async () => { throw Error('catalog unavailable'); } };
  assert.deepEqual(await agentTeamRequest(unavailable, 'update-draft', command), staged);
  await assert.rejects(agentTeamRequest(f.host, 'update-draft', { ...command, changes: { name: 'Different' } }), /different content/);
});

test('a different save cannot acknowledge an unknown frozen operation', async t => {
  const f = await fixture(t), created = await f.call('propose_custom_agent', { profile: { name: 'Original', prompt: 'Review' } });
  const { draft } = await agentTeamRequest(f.host, 'draft', { id: created.candidateId, source: created.source });
  const missingOperation = randomUUID(), savedOperation = randomUUID();
  const saved = await agentTeamRequest(f.host, 'apply-draft', { id: draft.id, source: created.source,
    operationId: savedOperation, expectedRevision: draft.revision,
    profiles: [{ ...draft.profiles[0], name: 'Saved elsewhere' }], teams: [] });
  const query = operationId => agentTeamRequest(f.host, 'draft', { id: draft.id, source: created.source, operationId });
  const unknown = await query(missingOperation);
  assert.equal(unknown.draft.status, 'applied', 'the latest candidate terminal state is still visible');
  assert.equal(unknown.result, undefined, 'another operation cannot acknowledge our uncommitted save');
  assert.deepEqual((await query(savedOperation)).result, saved);
  assert.deepEqual((await agentTeamRequest(f.host, 'draft', { id: draft.id, source: created.source })).result, saved, 'legacy queries retain their result');
});

test('stale, foreign, cancelled and saved drafts cannot be overwritten', async t => {
  const f = await fixture(t), created = await f.call('propose_custom_agent', { profile: { name: 'Role', prompt: 'Review' } });
  const input = { id: created.candidateId, expectedRevision: 1, changes: { tags: ['质量'] } };
  const foreign = agentDraftTools({ session: { id: 'another-root' }, store: f.store, catalog: async () => f.catalog });
  const read = foreign.find(tool => tool.name === 'read_agent_draft');
  assert.ok(read);
  await assert.rejects(read.execute({ id: input.id }, { ...f.context(), sessionId: 'another-root' }), /origin|belong|source/i);
  await assert.rejects(agentTeamRequest(f.host, 'draft', { id: input.id, source: { ...created.source, callId: 'wrong' } }), /origin|source/i);
  const cancelled = f.context(); cancelled.controller.abort();
  await assert.rejects(f.call('update_agent_draft', input, cancelled));
  const late = f.context();
  const delayed = agentDraftTools({ session: { id: f.sessionId }, store: f.store,
    catalog: async () => { late.controller.abort(); return f.catalog; } });
  await assert.rejects(delayed.find(tool => tool.name === 'update_agent_draft').execute(input, late));
  assert.equal((await f.call('read_agent_draft', { id: input.id })).revision, 1, 'stop during catalog lookup must not commit a late edit');
  await f.call('update_agent_draft', input);
  await assert.rejects(f.call('update_agent_draft', input), /changed|revision/i);
  const { draft } = await agentTeamRequest(f.host, 'draft', { id: input.id, source: created.source });
  const saved = await agentTeamRequest(f.host, 'apply-draft', { id: input.id, source: created.source,
    operationId: randomUUID(), expectedRevision: draft.revision, profiles: draft.profiles, teams: draft.teams });
  assert.equal(saved.profiles.length, 1);
  await assert.rejects(f.call('update_agent_draft', { ...input, expectedRevision: 3 }), /pending|saved|changed/i);
  assert.equal(f.store.read(['agentProfiles']).agentProfiles.length, 1);
});
