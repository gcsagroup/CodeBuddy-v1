import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { openStore } from '../store.mjs';
import { DEFAULT_AGENT_PRESETS } from '../agent-presets.mjs';
import { DEFAULT_AGENT_TEAMS } from '../agent-team-presets.mjs';
import { saveAgentTeamBatch, effectiveTeamSlot, assertTeamSources, agentTeamRequest } from '../agent-teams.mjs';
import { agentAllowsTool, validateAgentProfile, saveAgentProfileInState, agentProfileRequest, createAgentSelection, bindAgentInput, agentInputConfiguration, sessionAgentConfiguration, currentAgentSelection, setSessionAgentMainOverride } from '../agent-profiles.mjs';
import { teamAgentConfiguration, overrideAgentConfiguration, agentConfigurationMembers, agentConfigurationProfile } from '../agent-configurations.mjs';

const role = DEFAULT_AGENT_PRESETS[0].profile;
const slot = (id, profile = role, overrides = {}) => ({ id, role: { id: profile.id, revision: profile.revision }, duty: '', overrides });
const draft = (changes = {}) => ({ id: randomUUID(), revision: 0, name: 'Test team', avatar: '🛠️',
  description: '', instructions: '', tags: [], examples: [], main: slot('main'), members: [slot('first'), slot('second')], ...changes });
async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'codebuddy-team-config-'))), store = await openStore(root);
  t.after(async () => { assert.equal(dirname(root), await realpath(tmpdir())); assert.ok(basename(root).startsWith('codebuddy-team-config-')); await rm(root, { recursive: true, force: true }); });
  const save = team => saveAgentTeamBatch(store, { operationId: randomUUID(), teams: [team] });
  return { root, store, save };
}

test('teams keep independent adopted roles and positional overrides across edits, copies, lost acknowledgements and restart', async t => {
  const f = await fixture(t);
  let custom;
  await f.store.update(state => { custom = saveAgentProfileInState(state, { ...role, id: undefined, revision: undefined,
    name: 'Custom reviewer', inference: { model: { providerId: 'unused-fixture', modelId: 'source-model' }, thinkingEffort: 'high' } }); }, ['agentProfiles']);
  const a = draft({ main: slot('main', custom), members: [slot('a', custom, { inference: { model: null, thinkingEffort: 'none' } }), slot('b', custom, { prompt: 'Independent second position' })] });
  const request = { operationId: randomUUID(), profiles: [], teams: [a] };
  const saved = await saveAgentTeamBatch(f.store, request), team = saved.teams[0];
  assert.equal(effectiveTeamSlot(team.members[0]).inference.model, null);
  assert.equal(effectiveTeamSlot(team.members[0]).inference.thinkingEffort, 'none');
  assert.equal(effectiveTeamSlot(team.members[1]).prompt, 'Independent second position');
  assert.deepEqual(f.store.read(['agentProfiles']).agentProfiles[0], custom, 'position overrides must not edit the public profile');
  await f.store.update(state => { saveAgentProfileInState(state, { ...custom, prompt: 'NEW_SOURCE_REVISION' }); }, ['agentProfiles']);
  const b = draft({ main: { ...slot('main', custom), copyFrom: { teamId: team.id, revision: team.revision, slotId: 'main' } },
    members: team.members.map(position => ({ ...slot(position.id, custom, position.overrides), copyFrom: { teamId: team.id, revision: team.revision, slotId: position.id } })) });
  const copied = (await f.save(b)).teams[0];
  assert.equal(copied.main.profile.revision, 1);
  assert.notEqual(copied.main.profile.prompt, 'NEW_SOURCE_REVISION');
  assert.deepEqual(await saveAgentTeamBatch(await openStore(f.root), request), saved, 'a lost acknowledgement must return the original result, even after source edits');
  await assert.rejects(saveAgentTeamBatch(f.store, { ...request, teams: [{ ...a, name: 'Changed request under same operation' }] }), /different content/);
  const updated = (await f.save({ ...a, revision: team.revision, name: 'Edited A' })).teams[0];
  assert.equal(updated.main.profile.revision, 1, 'ordinary edits keep their adopted version');
  assert.equal(f.store.read(['agentTeams']).agentTeams.find(value => value.id === copied.id).name, copied.name);
});

test('multi-object team saves are atomic, compare revisions, reject untrusted role snapshots and never revive deleted sources', async t => {
  const f = await fixture(t), id = randomUUID();
  const profile = { ...role, id, revision: 0, name: 'Draft agent' };
  const a = draft({ main: slot('main', { id, revision: 1 }) });
  const missing = draft({ main: slot('main', { id: randomUUID(), revision: 1 }) });
  const before = f.store.read(['agentProfiles', 'agentTeams', 'agentConfigurationOperations']);
  await assert.rejects(saveAgentTeamBatch(f.store, { operationId: randomUUID(), profiles: [profile], teams: [a, missing] }), /Agent no longer exists/);
  assert.deepEqual(f.store.read(['agentProfiles', 'agentTeams', 'agentConfigurationOperations']), before);
  const created = await saveAgentTeamBatch(f.store, { operationId: randomUUID(), profiles: [profile], teams: [a] });
  assert.equal(created.profiles[0].revision, 1);
  await assert.rejects(f.save(a), /Team changed/);
  await assert.rejects(f.save(draft({ main: { ...slot('main'), profile: { ...role, prompt: 'INJECTED' } } })), /Invalid team position/);
  await assert.rejects(f.save(draft({ members: [slot('main')] })), /Duplicate team position/);
  await f.store.update(state => { state.agentProfiles = []; }, ['agentProfiles']);
  assert.throws(() => assertTeamSources(f.store.read(['agentProfiles']), created.teams[0]), /Agent no longer exists/);
  assert.equal(f.store.read(['agentTeams']).agentTeams[0].main.profile.name, 'Draft agent', 'deletion must preserve the recorded definition for history');
});

test('read-only default teams reuse shipped profiles without seeding the library and copy through canonical references', async t => {
  const f = await fixture(t);
  const list = await agentTeamRequest({ store: f.store }, 'list', {});
  assert.equal(list.presets.length, 2);
  assert.deepEqual(list.teams, []);
  for (const team of DEFAULT_AGENT_TEAMS) for (const position of [team.main, ...team.members])
    assert.ok(DEFAULT_AGENT_PRESETS.some(preset => preset.profile.id === position.profile.id));
  const source = list.presets[0];
  const copy = draft({ name: source.name + ' copy', main: { ...slot(source.main.id, source.main.profile), copyFrom: { teamId: source.id, revision: source.revision, slotId: source.main.id } },
    members: source.members.map(position => ({ ...slot(position.id, position.profile, position.overrides), duty: position.duty,
      copyFrom: { teamId: source.id, revision: source.revision, slotId: position.id } })) });
  assert.equal((await f.save(copy)).teams[0].members.length, source.members.length);
  await assert.rejects(agentTeamRequest({ store: f.store }, 'delete', { id: source.id, expectedRevision: source.revision }), /read-only/);
  assert.deepEqual(f.store.read(['agentProfiles']).agentProfiles, undefined);
});

test('independent capability selections keep empty lists restrictive without changing legacy roles or granting execution', () => {
  const legacy = validateAgentProfile(role);
  assert.equal(agentAllowsTool(legacy, 'write'), true);
  const selected = validateAgentProfile({ ...role, capabilityModes: { tools: 'selected', skills: 'selected', mcpServers: 'selected' },
    skills: [], tools: [], mcpServers: ['docs'], mcpTools: ['mcp__docs__read'], delegation: false });
  assert.equal(agentAllowsTool(selected, 'write'), false);
  assert.equal(agentAllowsTool(selected, 'skill'), false);
  assert.equal(agentAllowsTool(selected, 'mcp__docs__read'), true);
  assert.equal(agentAllowsTool(selected, 'mcp__docs__write'), false);
  assert.equal(agentAllowsTool(selected, 'mcp__other__read'), false);
  assert.equal(agentAllowsTool(selected, 'subagent'), false);
  const partial = effectiveTeamSlot({ id: 'review', profile: { ...role, capabilityModes: { tools: 'selected' }, tools: ['read'] },
    duty: '', overrides: { capabilityModes: { skills: 'selected' }, skills: [] } });
  assert.equal(agentAllowsTool(partial, 'write'), false, 'changing Skill mode must retain the source tool restriction');
  assert.equal(agentAllowsTool({ ...role, mcpTools: [] }, 'mcp__docs__read'), false, 'inheriting services must not discard an explicit empty tool selection');
  assert.throws(() => validateAgentProfile({ ...role, capabilityModes: { tools: 'always_allow' } }), /Invalid agent capability modes/);
});

test('team selection lazily preserves v1 input snapshots and binds full immutable configurations through pending, guide and restart', async t => {
  const f = await fixture(t), id = randomUUID();
  await f.store.insertSession(() => ({ id, cwd: f.root, agentSelection: createAgentSelection(role), agentInputs: { old: `${role.id}:${role.revision}` } }));
  let committed = ['old'];
  const host = { store: f.store, session: id => f.store.readSession(id), driver: { agentInputIds: async () => committed } };
  const a = (await f.save(draft())).teams[0];
  const b = (await f.save(draft({ members: [slot('different', role, { prompt: 'Different team scope', skills: [] })] }))).teams[0];
  const old = agentInputConfiguration(f.store.readSession(id), 'old');
  assert.equal(f.store.readSession(id).agentSelection.version, 1, 'reading roles must not migrate them');
  const selectedA = await agentTeamRequest(host, 'select', { sessionId: id, id: a.id, revision: a.revision, expectedRevision: 1 });
  assert.equal(f.store.readSession(id).agentSelection.version, 2);
  assert.deepEqual(agentInputConfiguration(f.store.readSession(id), 'old'), old);
  assert.equal(selectedA.pending, true);
  const captured = sessionAgentConfiguration(f.store.readSession(id));
  await bindAgentInput(f.store, id, 'team-a', { configuration: captured });
  assert.equal((await currentAgentSelection(host, id)).pending, true, 'binding is not native consumption');
  committed.push('team-a');
  assert.equal((await currentAgentSelection(host, id)).pending, false);
  await agentTeamRequest(host, 'select', { sessionId: id, id: b.id, revision: b.revision, expectedRevision: 2 });
  const next = sessionAgentConfiguration(f.store.readSession(id));
  assert.notEqual(captured.key, next.key, 'teams sharing a main role need distinct identities');
  await bindAgentInput(f.store, id, 'team-a', { configuration: next });
  await bindAgentInput(f.store, id, 'guide', { configuration: captured });
  await bindAgentInput(f.store, id, 'next');
  const restored = (await openStore(f.root)).readSession(id);
  assert.equal(agentInputConfiguration(restored, 'team-a').key, captured.key);
  assert.equal(agentInputConfiguration(restored, 'guide').key, captured.key);
  assert.equal(agentInputConfiguration(restored, 'next').key, next.key);
  const changedModel = overrideAgentConfiguration(captured, { model: { providerId: 'fixture', modelId: 'other' }, thinkingEffort: 'none' });
  assert.equal(changedModel.sourceKey, captured.sourceKey);
  assert.notEqual(changedModel.key, captured.key);
  assert.equal(agentConfigurationProfile(changedModel).inference.thinkingEffort, 'none');
});

test('using one team position keeps its effective responsibility and drops the team member directory', () => {
  const team = DEFAULT_AGENT_TEAMS[0];
  const configuration = teamAgentConfiguration(team, { slotId: 'review' });
  assert.equal(configuration.kind, 'team-member');
  assert.equal(configuration.team.members, undefined);
  assert.deepEqual(agentConfigurationMembers(configuration), []);
  assert.ok(agentConfigurationProfile(configuration).prompt.includes(team.members.find(slot => slot.id === 'review').duty));
  assert.equal(agentAllowsTool(agentConfigurationProfile(configuration), 'write'), false);
});

test('reselecting the same team keeps this chat model override until an explicit reset or a different source is selected', async t => {
  const f = await fixture(t), id = randomUUID();
  await f.store.insertSession(() => ({ id, cwd: f.root }));
  const host = { store: f.store, session: id => f.store.readSession(id), driver: { agentInputIds: async () => [] } };
  const a = (await f.save(draft())).teams[0], b = (await f.save(draft())).teams[0];
  const select = async (team, change = {}) => agentTeamRequest(host, 'select', { sessionId: id, id: team.id, revision: team.revision,
    expectedRevision: f.store.readSession(id).agentSelection?.revision ?? 0, ...change });
  await select(a);
  const override = { model: { providerId: 'test', modelId: 'manual' }, thinkingEffort: 'low' };
  await f.store.updateSession(id, saved => setSessionAgentMainOverride(saved, override));
  await select(a);
  assert.deepEqual(sessionAgentConfiguration(f.store.readSession(id)).mainOverride, override);
  await select(a, { resetMainOverride: true });
  assert.equal(sessionAgentConfiguration(f.store.readSession(id)).mainOverride, undefined);
  await f.store.updateSession(id, saved => setSessionAgentMainOverride(saved, override));
  await select(b);
  assert.equal(sessionAgentConfiguration(f.store.readSession(id)).mainOverride, undefined);
});

test('deleted role and team IDs cannot be reused by a new save operation and returned drafts cannot mutate the Store', async t => {
  const f = await fixture(t), profile = { ...role, id: randomUUID(), revision: 0, name: 'Temporary source' };
  const team = draft({ main: slot('main', { id: profile.id, revision: 1 }) });
  const firstRequest = { operationId: randomUUID(), profiles: [profile], teams: [team] };
  const first = await saveAgentTeamBatch(f.store, firstRequest), original = structuredClone(first);
  first.teams[0].main.profile.prompt = 'MUTATED_RESPONSE';
  first.teams[0].name = 'MUTATED_RESPONSE';
  first.profiles[0].prompt = 'MUTATED_RESPONSE';
  assert.deepEqual(f.store.read(['agentTeams']).agentTeams, original.teams);
  assert.deepEqual(f.store.read(['agentProfiles']).agentProfiles, original.profiles);
  await agentProfileRequest({ store: f.store }, 'delete', { id: profile.id });
  await assert.rejects(saveAgentTeamBatch(f.store, { operationId: randomUUID(), profiles: [profile], teams: [] }), /identity was deleted/);
  await agentTeamRequest({ store: f.store }, 'delete', { id: team.id, expectedRevision: 1 });
  await assert.rejects(f.save(team), /identity was deleted/);
  assert.deepEqual(await saveAgentTeamBatch(await openStore(f.root), firstRequest), original, 'retrying the original save returns its receipt without reviving deleted definitions');
  assert.deepEqual(f.store.read(['agentTeams']).agentTeams, []);
  assert.deepEqual(f.store.read(['agentProfiles']).agentProfiles, []);
});
