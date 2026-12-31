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
    const value = await tool.execute(input, ctx);
    assert.deepEqual(value, JSON.parse(JSON.stringify(value)), name + ' must return lossless JSON');
    return value;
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
  assert.match(draft.profiles[0].avatar, /^data:image\//);
  assert.deepEqual(receipt, JSON.parse(JSON.stringify(receipt)), 'a generated avatar must not leave an undefined field in the Harness receipt');
  assert.equal('avatar' in receipt.preview, false);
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

const specialist = { name: 'Sound designer', prompt: 'Specify cues and mixing constraints.' };
const { DEFAULT_AGENT_PRESETS } = await import('../agent-presets.mjs');
const { id, revision } = DEFAULT_AGENT_PRESETS[0].profile;
const lead = { id: 'lead', role: { id, revision }, duty: 'Coordinate delivery' };
const teamInput = () => ({ profiles: [{ key: 'sound', profile: specialist }],
  team: { name: 'Game studio', main: lead, members: [{ id: 'audio', role: { key: 'sound' }, duty: 'Plan audio' }] } });

test('team-only inference on a reused role survives a partial edit and save without changing its profile', async t => {
  const f = await fixture(t), model = { providerId: 'fixture', modelId: 'role-model' };
  f.catalog.models.push({ providerId: model.providerId, modelIds: [model.modelId] });
  const input = teamInput();
  input.team.main = { ...lead, overrides: { inference: { model, thinkingEffort: 'low' } } };
  const { candidateId: id, source } = await f.call('propose_agent_configuration', input);
  const patch = inference => f.call('update_agent_draft', { id, expectedRevision: 1,
    changes: { team: { positions: [{ id: lead.id, inference }] } } });
  await assert.rejects(patch({ model: { ...model, modelId: 'missing' } }), /unavailable model/);
  await patch({ thinkingEffort: 'high' });
  const read = await f.call('read_agent_draft', { id });
  assert.deepEqual(read.team.main.inference, { model, thinkingEffort: 'high' });
  const { draft } = await agentTeamRequest(f.host, 'draft', { id });
  const result = await agentTeamRequest(f.host, 'apply-draft', { id, source, operationId: randomUUID(),
    expectedRevision: 2, profiles: draft.profiles, teams: draft.teams });
  assert.deepEqual(result.teams[0].main.overrides.inference, read.team.main.inference);
  assert.deepEqual(result.teams[0].main.profile.inference, DEFAULT_AGENT_PRESETS[0].profile.inference);
});

test('mixed team stays one draft through manual and AI edits, replay and atomic save', async t => {
  const f = await fixture(t);
  const created = await f.call('propose_agent_configuration', teamInput());
  const id = created.candidateId;
  const read = () => f.call('read_agent_draft', { id });
  const original = await read();
  assert.deepEqual(original, JSON.parse(JSON.stringify(original)), 'unnamed positions must round trip through the same tool channel');
  assert.equal(original.team.main.role.id, lead.role.id);
  assert.equal(original.profiles[0].name, specialist.name);
  const { draft } = await agentTeamRequest(f.host, 'draft', { id });
  draft.teams[0].description = 'Manual edit';
  const sync = { id, expectedRevision: 1, operationId: randomUUID(), source: created.source,
    changes: { profiles: draft.profiles, teams: draft.teams } };
  const synced = await agentTeamRequest(f.host, 'update-draft', sync);
  assert.deepEqual(await agentTeamRequest(f.host, 'update-draft', sync), synced);
  const change = { id, expectedRevision: 2, changes: { team: { positions: [
    { id: 'audio', duty: 'Mix' }, { id: 'art', duty: 'Sketch', newProfile: { name: 'Artist', prompt: 'Draw assets' } },
  ] } } };
  const ctx = f.context();
  const updated = await f.call('update_agent_draft', change, ctx);
  assert.deepEqual(await f.call('update_agent_draft', change, ctx), updated);
  assert.equal(updated.newAgents, 2);
  assert.equal(updated.newTeams, 1);
  await assert.rejects(f.call('update_agent_draft', change), /changed/);
  const after = await read();
  assert.equal(after.team.description, 'Manual edit');
  assert.equal(after.team.members[0].duty, 'Mix');
  assert.equal(after.profiles[0].id, original.profiles[0].id);
  await f.call('update_agent_draft', { id, expectedRevision: 3, changes: { team: { positions: [{ id: 'art', remove: true }] } } });
  const { draft: latest } = await agentTeamRequest(f.host, 'draft', { id });
  assert.equal(latest.profiles.length, 1);
  latest.teams[0].members[0].role = lead.role;
  const save = { id, source: created.source, operationId: randomUUID(), expectedRevision: 4, profiles: latest.profiles, teams: latest.teams };
  const result = await agentTeamRequest(f.host, 'apply-draft', save);
  assert.deepEqual(await agentTeamRequest(f.host, 'apply-draft', save), result);
  assert.equal(result.profiles.length, 0);
  const savedCard = await agentTeamRequest(f.host, 'draft', { id, source: created.source });
  assert.equal(savedCard.draft.profiles.length, 0);
  assert.equal(savedCard.draft.teams[0].members[0].role.id, lead.role.id);
  assert.equal(result.teams.length, 1);
  assert.equal(f.store.read(['agentProfiles']).agentProfiles?.length ?? 0, 0);
});

test('team proposal and patches reject orphan roles, permission settings, forged and unavailable references', async t => {
  const f = await fixture(t);
  const input = teamInput();
  input.team.main = { ...lead, overrides: { tools: ['write'] } };
  await assert.rejects(f.call('propose_agent_configuration', input));
  input.team.main = lead;
  input.team.members[0].role = lead.role;
  await assert.rejects(f.call('propose_agent_configuration', input));
  input.profiles = [];
  const { candidateId } = await f.call('propose_agent_configuration', input);
  for (const team of [{ positions: [{ id: 'lead', remove: true }] },
    { positions: [{ id: 'audio', duty: ' ' }] },
    { positions: [{ id: 'audio', role: { id: randomUUID(), revision: 1 } }] },
    { profiles: [{ id: lead.role.id, changes: { name: 'Hijacked' } }] },
    { positions: [{ id: 'audio', newProfile: { ...specialist, tools: ['write'] } }] }])
    await assert.rejects(f.call('update_agent_draft', { id: candidateId, expectedRevision: 1, changes: { team } }));
  assert.equal((await f.call('read_agent_draft', { id: candidateId })).revision, 1);
});

test('a complete new team publishes only on confirmation and keeps the right role on each slot', async t => {
  const f = await fixture(t), input = teamInput();
  input.profiles.push({ key: 'director', profile: { name: 'Audio director', prompt: 'Coordinate recording' } });
  input.team.main = { ...lead, role: { key: 'director' } };
  await assert.rejects(f.call('propose_agent_configuration', { ...input, team: { ...input.team, members: [] } }));
  const receipt = await f.call('propose_agent_configuration', input);
  const { draft } = await agentTeamRequest(f.host, 'draft', { id: receipt.candidateId });
  assert.equal(f.store.read(['agentProfiles']).agentProfiles?.length ?? 0, 0);
  const saved = await agentTeamRequest(f.host, 'apply-draft', { id: draft.id, source: receipt.source,
    operationId: randomUUID(), expectedRevision: 1, profiles: draft.profiles, teams: draft.teams });
  assert.equal(saved.profiles.length, 2);
  assert.equal(saved.teams[0].main.profile.name, 'Audio director');
  assert.equal(saved.teams[0].members[0].profile.name, specialist.name);
});

test('role recommendations are reviewed, restricted and saved without granting other services', async t => {
  const f = await fixture(t);
  f.catalog.mcpServers = [{ name: 'charts', description: 'Graphs', command: 'private' },
    { name: 'offline', disabled: true }, { name: 'time' }];
  const directory = await f.call('read_agent_catalog', {});
  assert.deepEqual(directory.mcpServers.map(item => item.name), ['charts', 'time']);
  assert.equal('command' in directory.mcpServers[0], false);
  const legacy = await f.call('propose_agent_configuration', {
    profiles: [{ key: 'single', profile: { ...specialist, name: 'Editor', mcpSelection: ['time'] } }],
  });
  assert.deepEqual((await f.call('read_agent_draft', { id: legacy.candidateId })).profile.mcpSelection, ['time']);
  const propose = mcpSelection => f.call('propose_custom_agent', {
    profile: { ...specialist, skills: ['review'], mcpSelection },
  });
  for (const name of ['offline', 'unknown']) await assert.rejects(propose([name]), /unavailable/);
  const { candidateId: id, source } = await propose(['charts']);
  const read = () => f.call('read_agent_draft', { id });
  assert.deepEqual((await read()).profile.mcpSelection, ['charts']);
  const original = (await agentTeamRequest(f.host, 'draft', { id })).draft.profiles[0];
  assert.equal(agentAllowsTool(original, 'mcp__charts__render'), true);
  assert.equal(agentAllowsTool(original, 'mcp__time__now'), false);
  assert.equal(agentAllowsTool(original, 'read'), true);
  await f.call('update_agent_draft', { id, expectedRevision: 1, changes: { name: 'Designer' } });
  assert.deepEqual((await read()).profile.mcpSelection, ['charts']);
  await agentTeamRequest(f.host, 'update-draft', { id, source, expectedRevision: 2,
    operationId: randomUUID(), changes: { mcpSelection: [], disabledSkills: ['sample'] } });
  const { draft } = await agentTeamRequest(f.host, 'draft', { id });
  const saved = await agentTeamRequest(f.host, 'apply-draft', { id, source, operationId: randomUUID(),
    expectedRevision: 3, profiles: draft.profiles, teams: [] });
  assert.deepEqual(saved.profiles[0].disabledSkills, ['sample']);
  assert.equal(agentAllowsTool(saved.profiles[0], 'mcp__charts__render'), false);
  assert.equal(agentAllowsTool(saved.profiles[0], 'read'), true);
});

test('team proposals scope skills and MCP by position and preserve legacy empty selectors', async t => {
  const f = await fixture(t);
  f.catalog.mcpServers = [{ name: 'charts' }, { name: 'time' }];
  const input = teamInput();
  input.profiles[0].profile = { ...specialist, mcpServers: [] };
  input.team.main = { ...lead, overrides: { skills: ['review'], mcpSelection: ['time'] } };
  const { candidateId: id, source } = await f.call('propose_agent_configuration', input);
  const read = await f.call('read_agent_draft', { id });
  assert.deepEqual(read.team.main.mcpSelection, ['time']);
  assert.deepEqual(read.team.main.skills, ['review']);
  assert.equal(read.profiles[0].mcpSelection, undefined);
  const patch = mcpSelection => f.call('update_agent_draft', { id, expectedRevision: 1,
    changes: { team: { positions: [{ id: 'audio', mcpSelection }] } } });
  await assert.rejects(patch(['missing']), /unavailable/);
  await patch(['charts']);
  const { draft } = await agentTeamRequest(f.host, 'draft', { id });
  const saved = await agentTeamRequest(f.host, 'apply-draft', { id, source, operationId: randomUUID(),
    expectedRevision: 2, profiles: draft.profiles, teams: draft.teams });
  const { effectiveTeamSlot } = await import('../agent-team-schema.mjs');
  const main = effectiveTeamSlot(saved.teams[0].main);
  const member = effectiveTeamSlot(saved.teams[0].members[0]);
  assert.deepEqual(main.skills, ['review']);
  assert.deepEqual(saved.teams[0].main.profile.skills, DEFAULT_AGENT_PRESETS[0].profile.skills);
  assert.equal(agentAllowsTool(main, 'mcp__time__now'), true);
  assert.equal(agentAllowsTool(main, 'mcp__charts__render'), false);
  assert.equal(agentAllowsTool(member, 'mcp__time__now'), false);
  assert.equal(agentAllowsTool(member, 'mcp__charts__render'), true);
});
