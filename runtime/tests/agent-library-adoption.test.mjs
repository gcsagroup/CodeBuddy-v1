import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { openStore } from '../store.mjs';
import { captureAgentCatalog, agentLibraryPage } from '../agent-catalog.mjs';
import { roleAgentConfiguration, teamAgentConfiguration, withAgentCatalog, withAgentMainRequest,
  savedAgentConfiguration, agentConfigurationPreferenceKey } from '../agent-configurations.mjs';
import { bindAgentInput, agentInputConfiguration, sessionAgentConfiguration,
  sessionAgentSelection, createAgentSelection, agentAllowsTool } from '../agent-profiles.mjs';
import { DEFAULT_AGENT_TEAMS } from '../agent-team-presets.mjs';
import { bindAgentMember, createAgentMemberId, agentMemberBinding, agentMemberAdoption, assertAgentMemberAdoptionReference } from '../agent-members.mjs';

const role = (changes = {}) => ({ id: randomUUID(), revision: 1, name: 'Independent engineer', avatar: '🤖',
  prompt: 'Implement and verify the assigned change.', capabilities: 'inherit', skills: [], tools: [], mcpServers: [], ...changes });

async function fixture(t, session = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'codebuddy-library-adoption-')));
  const store = await openStore(root), id = randomUUID();
  await store.update(state => { state.sessions.push({ id, ...session }); });
  t.after(async () => {
    assert.equal(dirname(root), await realpath(tmpdir()));
    assert.ok(basename(root).startsWith('codebuddy-library-adoption-'));
    await rm(root, { recursive: true, force: true });
  });
  return { store, id, session: () => store.readSession(id) };
}

test('default input adopts the full library without selecting a custom main or rewriting old inputs', async t => {
  const f = await fixture(t);
  const custom = role();
  const catalog = captureAgentCatalog({ agentProfiles: [custom] });
  const configuration = withAgentCatalog(roleAgentConfiguration(null), catalog);
  await bindAgentInput(f.store, f.id, 'first-library-input', { configuration, baselineInputIds: ['earlier'] });
  const saved = f.session(), adopted = agentInputConfiguration(saved, 'first-library-input');
  assert.equal(sessionAgentSelection(saved).profile, null);
  assert.equal(sessionAgentConfiguration(saved).key, 'default');
  assert.equal(agentInputConfiguration(saved, 'earlier').key, 'default');
  assert.equal(adopted.catalog.profiles.find(entry => entry.profile.id === custom.id).profile.prompt, custom.prompt);
  assert.equal(agentConfigurationPreferenceKey(adopted), 'default');
  assert.equal(saved.agentSelection.baseline, 'default');
});

test('library edits affect new adoption but neither an old input nor its steering binding', async t => {
  const main = role(), specialist = role({ name: 'Reviewer', capabilities: 'selected', tools: [] });
  const f = await fixture(t, { agentSelection: createAgentSelection(main) });
  const first = withAgentCatalog(roleAgentConfiguration(main), captureAgentCatalog({ agentProfiles: [specialist] }));
  await bindAgentInput(f.store, f.id, 'original', { configuration: first });
  specialist.revision++;
  specialist.prompt = 'Changed later';
  const next = withAgentCatalog(roleAgentConfiguration(main), captureAgentCatalog({ agentProfiles: [specialist] }));
  await bindAgentInput(f.store, f.id, 'next', { configuration: next });
  await bindAgentInput(f.store, f.id, 'steer', { configuration: agentInputConfiguration(f.session(), 'original') });
  const original = agentInputConfiguration(f.session(), 'original');
  assert.notEqual(original.key, next.key);
  assert.equal(agentConfigurationPreferenceKey(original), agentConfigurationPreferenceKey(next));
  assert.equal(agentInputConfiguration(f.session(), 'steer').key, original.key);
  assert.equal(original.catalog.profiles.find(entry => entry.profile.id === specialist.id).profile.revision, 1);
  assert.equal(agentInputConfiguration(f.session(), 'next').catalog.profiles.find(entry => entry.profile.id === specialist.id).profile.revision, 2);
  assert.equal(agentAllowsTool(original.catalog.profiles.find(entry => entry.profile.id === specialist.id).profile, 'write'), false);
});

test('legacy fixed workspace roles keep their explicit conversion boundary', async t => {
  const legacy = role({ capabilities: 'selected', tools: ['read'] });
  const f = await fixture(t, { agentProfile: legacy });
  await bindAgentInput(f.store, f.id, 'legacy-input', {
    configuration: withAgentCatalog(roleAgentConfiguration(legacy), captureAgentCatalog({})),
  });
  assert.equal(f.session().agentSelection, undefined);
  assert.equal(sessionAgentSelection(f.session()).legacy, true);
  assert.equal(agentInputConfiguration(f.session(), 'legacy-input').catalog, undefined);
  assert.equal(agentAllowsTool(agentInputConfiguration(f.session(), 'legacy-input').profile, 'write'), false);
});

test('model preference identity excludes catalog and prepared request for each main entry kind', () => {
  const main = role({ inference: { model: null, thinkingEffort: null } });
  const team = DEFAULT_AGENT_TEAMS[0];
  const request = { model: { providerId: 'fixture', modelId: 'model' }, thinkingEffort: 'high' };
  for (const original of [roleAgentConfiguration(main), teamAgentConfiguration(team), teamAgentConfiguration(team, { slotId: team.members[0].id })]) {
    const catalog = withAgentCatalog(original, captureAgentCatalog({}));
    const prepared = withAgentMainRequest(catalog, request);
    assert.equal(agentConfigurationPreferenceKey(prepared), agentConfigurationPreferenceKey(original));
    assert.deepEqual(savedAgentConfiguration(prepared), prepared);
    assert.deepEqual(prepared.catalog, catalog.catalog);
    assert.notEqual(prepared.key, catalog.key);
  }
});

test('the first page keeps personal roles visible without losing the original presets or reordering old snapshots', () => {
  const builtin = captureAgentCatalog({});
  const personal = Array.from({ length: 8 }, (_, i) => role({ name: `Personal ${i}` }));
  const catalog = captureAgentCatalog({ agentProfiles: personal });
  const first = agentLibraryPage(catalog);
  assert.equal(first.total, 43);
  assert.deepEqual(first.agents.map(entry => entry.id), [
    ...personal.slice(0, 7).map(profile => profile.id),
    ...builtin.profiles.slice(0, 13).map(entry => entry.profile.id),
  ]);
  assert.equal(agentLibraryPage(catalog, { query: 'Personal 7' }).agents[0].id, personal[7].id);
  const legacy = { version: 1, profiles: [...builtin.profiles.slice(0, 13), catalog.profiles[0]] };
  const original = withAgentCatalog(roleAgentConfiguration(null), legacy);
  assert.deepEqual(savedAgentConfiguration(original).catalog, legacy);
  assert.deepEqual(agentLibraryPage(legacy).agents.map(item => item.id), legacy.profiles.map(item => item.profile.id));
});

test('large libraries remain pageable metadata from the same frozen definition set', () => {
  const profiles = Array.from({ length: 65 }, (_, i) => role({ name: `Specialist ${i}`, prompt: `Unique task ${i}` }));
  const catalog = captureAgentCatalog({ agentProfiles: profiles });
  const found = new Set();
  let offset = 0;
  for (;;) {
    const page = agentLibraryPage(catalog, { offset, limit: 20 });
    for (const entry of page.agents) {
      found.add(entry.id);
      assert.deepEqual(Object.keys(entry), ['id', 'revision', 'name', 'purpose']);
    }
    if (page.nextOffset === undefined) break;
    offset = page.nextOffset;
  }
  assert.equal(found.size, catalog.profiles.length);
  const page = agentLibraryPage(catalog, { query: 'Specialist 64' });
  assert.equal(page.matched, 1);
  assert.equal(page.agents[0].id, profiles[64].id);
});

test('keyword fallback finds QA candidates without changing literal matches or frozen pagination', () => {
  const first = role({ name: 'QA candidate', prompt: 'Regression evidence checks.' });
  const second = role({ name: 'QA candidate', prompt: 'Regression evidence checks.' });
  const catalog = captureAgentCatalog({ agentProfiles: [first, second] });
  const original = structuredClone(catalog);
  const literal = agentLibraryPage(catalog, { query: 'QA candidate', limit: 1 });
  assert.equal(literal.matched, 2);
  assert.equal(literal.agents[0].id, first.id);
  assert.equal(agentLibraryPage(catalog, { query: 'QA candidate', offset: literal.nextOffset, limit: 1 }).agents[0].id, second.id);
  const fallback = agentLibraryPage(catalog, { query: 'test regression QA', limit: 1 });
  assert.equal(fallback.matched, 2, 'the observed multiword query must return matching metadata candidates');
  assert.equal(fallback.agents[0].id, first.id);
  const next = agentLibraryPage(catalog, { query: 'test regression QA', offset: fallback.nextOffset, limit: 1 });
  assert.equal(next.agents[0].id, second.id, 'same-name definitions keep their distinct frozen IDs');
  assert.equal(next.nextOffset, undefined);
  assert.deepEqual(agentLibraryPage(catalog, { limit: 50 }).agents.map(entry => entry.id),
    catalog.profiles.map(entry => entry.profile.id), 'unfiltered catalog order does not become search ranking');
  assert.equal(agentLibraryPage(catalog, { query: 'data analysis' }).matched, 0, 'lexical matching does not invent translated aliases');
  assert.deepEqual(catalog, original);
});

test('member references reject a missing configuration or a different valid definition under the original key', async t => {
  const f = await fixture(t), custom = role();
  const original = withAgentCatalog(roleAgentConfiguration(null), captureAgentCatalog({ agentProfiles: [custom] }));
  await bindAgentInput(f.store, f.id, 'root-input', { configuration: original });
  const binding = await bindAgentMember(f.store, { childId: createAgentMemberId(), parentSessionId: f.id,
    rootInputId: 'root-input', toolCallId: 'native-call', profile: custom, adoptionSessionId: f.id,
    adoptionNativeSessionId: f.id, adoptionKey: original.key, memberRequest: { provider: 'fixture', model: 'model' } });
  assert.deepEqual(agentMemberAdoption(f.store, binding), original);
  assertAgentMemberAdoptionReference(f.store, binding);
  const legacyStoreInterface = { readSession: (...args) => f.store.readSession(...args) };
  assert.deepEqual(agentMemberAdoption(legacyStoreInterface, binding), original);
  await f.store.updateSession(f.id, session => { delete session.agentSelection.configurations[original.key]; });
  assert.throws(() => assertAgentMemberAdoptionReference(f.store, binding), /reference/);
  assert.throws(() => agentMemberAdoption(f.store, binding), /reference/);
  assert.throws(() => assertAgentMemberAdoptionReference(legacyStoreInterface, binding), /unavailable/);
  assert.throws(() => agentMemberAdoption(legacyStoreInterface, binding), /unavailable/);
  const different = withAgentCatalog(roleAgentConfiguration(null), captureAgentCatalog({}));
  await f.store.updateSession(f.id, session => { session.agentSelection.configurations[original.key] = different; });
  assert.throws(() => assertAgentMemberAdoptionReference(f.store, binding), /reference/);
  assert.throws(() => agentMemberAdoption(f.store, binding), /reference/);
  assert.throws(() => assertAgentMemberAdoptionReference(legacyStoreInterface, binding), /unavailable/);
  assert.throws(() => agentMemberAdoption(legacyStoreInterface, binding), /unavailable/);
});

test('explicit tags discover a frozen custom candidate and survive child adoption after library edits and restart', async t => {
  const f = await fixture(t), custom = role({ tags: ['接口契约', 'HTTP audit'], capabilities: 'selected', tools: ['read'] });
  const catalog = captureAgentCatalog({ agentProfiles: [custom] });
  for (const query of ['接口契约', 'HTTP audit', 'audit HTTP']) {
    const page = agentLibraryPage(catalog, { query });
    assert.deepEqual(page.agents.map(value => value.id), [custom.id]);
    assert.deepEqual(page.agents[0].tags, custom.tags);
  }
  const preview = agentLibraryPage(catalog, { query: '接口契约' });
  preview.agents[0].tags.push('mutated preview');
  assert.deepEqual(catalog.profiles.find(value => value.profile.id === custom.id).profile.tags, custom.tags,
    'candidate output must not expose a mutable reference to the adopted definition');
  const original = withAgentCatalog(roleAgentConfiguration(null), catalog);
  await bindAgentInput(f.store, f.id, 'tagged-root-input', { configuration: original });
  const binding = await bindAgentMember(f.store, { childId: createAgentMemberId(), parentSessionId: f.id,
    rootInputId: 'tagged-root-input', toolCallId: 'tagged-native-call', profile: custom, adoptionSessionId: f.id,
    adoptionNativeSessionId: f.id, adoptionKey: original.key, memberRequest: { provider: 'fixture', model: 'model' } });
  await f.store.update(state => { state.agentProfiles = [{ ...custom, revision: 2, tags: ['changed later'] }]; }, ['agentProfiles']);
  const restored = await openStore(f.store.directory);
  const savedBinding = agentMemberBinding(restored, binding.childId);
  assert.deepEqual(savedBinding.profile.tags, custom.tags);
  assert.deepEqual(agentMemberAdoption(restored, savedBinding), original);
  assert.equal(agentAllowsTool(savedBinding.profile, 'write'), false);
  assert.deepEqual(savedAgentConfiguration(JSON.parse(JSON.stringify(original))), original);
});
