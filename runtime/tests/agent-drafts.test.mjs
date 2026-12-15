import test from 'node:test';
import { agentDraftTools } from '../agent-draft-tools.mjs';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { openStore } from '../store.mjs';
import { createAgentDraft, applyAgentDraft, discardAgentDraft, agentTeamRequest } from '../agent-teams.mjs';
import { DEFAULT_AGENT_PRESETS } from '../agent-presets.mjs';
import { saveAgentProfileInState } from '../agent-profiles.mjs';
import { agentDraftOrigin, prepareAgentDraftOrigin } from '../harness/agent-draft-origin.mjs';

const base = DEFAULT_AGENT_PRESETS[0].profile;
const profile = { name: 'Draft author', avatar: base.avatar, prompt: 'Write ordinary instructions about commands, env and permissions.', skills: [], tools: [], mcpServers: [], capabilities: 'inherit' };
const proposal = { profiles: [{ key: 'author', profile }], team: { name: 'Candidate team', avatar: base.avatar,
  main: { id: 'main', role: { key: 'author' } }, members: [{ id: 'review', role: { id: base.id, revision: base.revision } }] } };
const origin = () => ({ nativeSessionId: randomUUID(), eventSeq: 12, callId: randomUUID(), eventType: 'tool/call' });
const command = candidate => ({ operationId: randomUUID(), id: candidate.id, expectedRevision: candidate.revision,
  profiles: candidate.profiles, teams: candidate.teams });
async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'codebuddy-agent-draft-'))), store = await openStore(root);
  t.after(async () => { assert.equal(dirname(root), await realpath(tmpdir())); assert.ok(basename(root).startsWith('codebuddy-agent-draft-')); await rm(root, { recursive: true, force: true }); });
  const source = origin(), controller = new AbortController();
  const context = { sessionId: 'product-session', prepareAgentDraft: async () => ({ origin: source, assertCurrent: () => controller.signal.throwIfAborted() }) };
  return { store, root, context, controller };
}

test('chat creation assigns local icons once, avoids repeats and preserves explicit choices', async t => {
  const { store, context, controller } = await fixture(t);
  const tools = agentDraftTools({ session: { id: context.sessionId }, store });
  const create = tools.find(tool => tool.name === 'propose_custom_agent');
  const input = { profile: { name: 'QA', prompt: 'Test changes', avatar: 'auto:testing' } };
  const call = { ...context, signal: controller.signal };
  const receipt = await create.execute(input, call);
  assert.deepEqual(await create.execute(input, call), receipt);
  const draft = () => store.read(['agentConfigurationDrafts']).agentConfigurationDrafts.at(-1);
  const first = draft();
  const icons = await Promise.all(Array.from({ length: 9 }, async (_, i) =>
    'data:image/png;base64,' + await readFile(new URL(`../../ui/desktop/src/assets/agent-avatars/avatar-${148+i}.png`, import.meta.url), 'base64')));
  assert.ok(icons.includes(first.profiles[0].avatar));
  assert.ok(!JSON.stringify(receipt).includes('base64'));
  const read = tools.find(tool => tool.name === 'read_agent_draft');
  assert.ok(!JSON.stringify(await read.execute({ id: first.id }, call)).includes('base64'));
  const saved = await applyAgentDraft(store, command(first));
  assert.equal(saved.profiles[0].avatar, first.profiles[0].avatar);
  const next = { ...call, prepareAgentDraft: async () => ({ origin: origin(), assertCurrent() {} }) };
  for (let i = 1; i < 9; i++) await create.execute(input, next);
  const agents = store.read(['agentConfigurationDrafts']).agentConfigurationDrafts;
  assert.equal(new Set(agents.map(entry => entry.profiles[0].avatar)).size, 9);
  await create.execute({ profile: { ...input.profile, avatar: 'auto:animals' } }, next);
  const animals = await Promise.all(Array.from({ length: 24 }, async (_, i) =>
    'data:image/png;base64,' + await readFile(new URL(`../../ui/desktop/src/assets/agent-avatars/avatar-${301+i}.png`, import.meta.url), 'base64')));
  assert.ok(animals.includes(draft().profiles[0].avatar));
  await create.execute({ profile: { ...input.profile, avatar: 'app-logo' } }, next);
  assert.equal(draft().profiles[0].avatar, 'app-logo');
});

test('draft proposal and confirmation keep optional tags on roles and team position overrides', async t => {
  const f = await fixture(t), tagged = structuredClone(proposal);
  tagged.profiles[0].profile.tags = ['  项目检索  ', '项目检索'];
  tagged.team.members[0].overrides = { tags: ['独立审查'] };
  const candidate = await createAgentDraft(f.store, tagged, f.context);
  assert.deepEqual(candidate.profiles[0].tags, ['项目检索']);
  assert.deepEqual(candidate.teams[0].members[0].overrides.tags, ['独立审查']);
  const saved = await applyAgentDraft(f.store, command(candidate));
  assert.deepEqual(saved.profiles[0].tags, ['项目检索']);
  assert.deepEqual(saved.teams[0].main.profile.tags, ['项目检索']);
  assert.deepEqual(saved.teams[0].members[0].overrides.tags, ['独立审查']);
  const reopened = await openStore(f.root);
  assert.deepEqual(reopened.read(['agentProfiles']).agentProfiles[0].tags, ['项目检索']);
});

test('candidate creation is durable but creates no public definitions, and source retries preserve terminal identity', async t => {
  const f = await fixture(t), candidate = await createAgentDraft(f.store, proposal, f.context);
  assert.equal(candidate.status, 'pending');
  assert.equal(candidate.profiles[0].revision, 0);
  assert.equal(candidate.teams[0].main.role.id, candidate.profiles[0].id);
  assert.deepEqual(f.store.read(['agentProfiles', 'agentTeams']), { agentProfiles: undefined, agentTeams: undefined });
  assert.deepEqual(await createAgentDraft(await openStore(f.root), proposal, f.context), candidate);
  const discarded = await discardAgentDraft(f.store, { id: candidate.id, expectedRevision: 1 });
  assert.equal(discarded.draft.status, 'discarded');
  assert.deepEqual(await createAgentDraft(f.store, proposal, f.context), discarded.draft);
  await assert.rejects(createAgentDraft(f.store, { ...proposal, profiles: [{ key: 'author', profile: { ...profile, name: 'Changed' } }] }, f.context), /different content/);
});

test('human save is atomic and independent of the original stopped turn, with receipt-first lost ACK recovery', async t => {
  const f = await fixture(t), candidate = await createAgentDraft(f.store, proposal, f.context), input = command(candidate);
  input.profiles[0].name = 'Human corrected name';
  f.controller.abort();
  const saved = await applyAgentDraft(f.store, input);
  assert.equal(saved.profiles[0].revision, 1);
  assert.equal(saved.teams[0].main.profile.id, saved.profiles[0].id);
  const queried = await agentTeamRequest({ store: f.store }, 'draft', { id: candidate.id });
  assert.equal(queried.draft.status, 'applied');
  assert.deepEqual(queried.result, saved, 'query exposes the original human-confirmed result rather than the old proposal');
  await f.store.update(state => { state.agentProfiles = []; state.agentTeams = []; }, ['agentProfiles', 'agentTeams']);
  assert.deepEqual(await applyAgentDraft(await openStore(f.root), input), saved, 'original receipt must win even after public sources disappear');
  assert.deepEqual(await agentTeamRequest({ store: f.store, agentDraftCatalog: async () => { throw new Error('unrelated catalog failure'); } }, 'apply-draft', input), saved,
    'public lost-ACK retry must reach the original receipt before reading the current catalog');
  assert.equal((await discardAgentDraft(f.store, { id: candidate.id, expectedRevision: 1 })).draft.status, 'applied');
  await assert.rejects(applyAgentDraft(f.store, { ...input, teams: [{ ...input.teams[0], name: 'Different command' }] }), /different content/);
});

test('candidate-only capability checks reject unavailable names without activating services', async t => {
  const f = await fixture(t), known = { skills: [], tools: [{ name: 'read' }], mcpServers: [{ name: 'docs' }], models: [{ providerId: 'fixture', modelIds: ['known'] }] };
  for (const change of [{ skills: ['missing'] }, { tools: ['ghost'] }, { mcpServers: ['absent'] },
    { inference: { model: { providerId: 'fixture', modelId: 'unknown' } } }, { mcpTools: ['mcp__unknown__read'] }])
    await assert.rejects(createAgentDraft(f.store, { profiles: [{ key: 'one', profile: { ...profile, ...change } }] }, f.context, known), /unavailable/);
  const candidate = await createAgentDraft(f.store, { profiles: [{ key: 'one', profile: { ...profile, tools: ['read'], mcpServers: ['docs'], mcpTools: ['mcp__docs__known'] } }] }, f.context, known);
  assert.equal(candidate.status, 'pending');
  const input = command(candidate); input.profiles[0].tools = ['ghost'];
  await assert.rejects(applyAgentDraft(f.store, input, known), /unavailable/);
  assert.equal(f.store.read(['agentProfiles']).agentProfiles, undefined);
});

test('invalid references and tampered identities leave both public objects and candidate state unchanged', async t => {
  const f = await fixture(t);
  let existing;
  await f.store.update(state => { existing = saveAgentProfileInState(state, profile); }, ['agentProfiles']);
  const candidate = await createAgentDraft(f.store, { ...proposal, team: { ...proposal.team,
    members: [{ id: 'review', role: { id: existing.id, revision: existing.revision } }] } }, f.context);
  const input = command(candidate), before = f.store.read(['agentProfiles', 'agentTeams', 'agentConfigurationDrafts', 'agentConfigurationOperations']);
  await assert.rejects(applyAgentDraft(f.store, { ...input, profiles: [{ ...input.profiles[0], id: existing.id, revision: existing.revision }] }), /identities/);
  await assert.rejects(applyAgentDraft(f.store, { ...input, teams: [{ ...input.teams[0], members: [{ ...input.teams[0].members[0], role: { id: randomUUID(), revision: 1 } }] }] }), /Agent no longer exists/);
  assert.deepEqual(f.store.read(Object.keys(before)), before);
  await f.store.update(state => { saveAgentProfileInState(state, { ...existing, prompt: 'Source changed' }); }, ['agentProfiles']);
  await assert.rejects(applyAgentDraft(f.store, input), /revision is unavailable/);
  const updated = structuredClone(input); updated.teams[0].members[0].role.revision = 2;
  assert.equal((await applyAgentDraft(f.store, updated)).teams[0].members[0].profile.revision, 2);
});

test('strict proposal and human boundaries reject hidden structured fields without filtering ordinary prompt text', async t => {
  const f = await fixture(t);
  for (const extra of [{ env: {} }, { id: base.id }, { permissionMode: 'full-access' }, { hooks: [] }])
    await assert.rejects(createAgentDraft(f.store, { profiles: [{ key: 'one', profile: { ...profile, ...extra } }] }, f.context), /candidate agent fields/);
  const candidate = await createAgentDraft(f.store, { profiles: [{ key: 'one', profile }] }, f.context), input = command(candidate);
  await assert.rejects(applyAgentDraft(f.store, { ...input, profiles: [{ ...input.profiles[0], env: {} }] }), /candidate agent fields/);
  assert.equal((await applyAgentDraft(f.store, input)).profiles[0].prompt, profile.prompt);
});

test('Store queue cancellation and apply/discard races preserve one terminal outcome', async t => {
  const f = await fixture(t), gate = Promise.withResolvers(), entered = Promise.withResolvers();
  const blocker = f.store.update(async () => { entered.resolve(); await gate.promise; }, []);
  await entered.promise;
  const pending = createAgentDraft(f.store, proposal, f.context);
  await new Promise(resolve => setImmediate(resolve)); f.controller.abort(); gate.resolve(); await blocker;
  await assert.rejects(pending, /abort/i);
  assert.equal(f.store.read(['agentConfigurationDrafts']).agentConfigurationDrafts, undefined);
  const source = { ...f.context, prepareAgentDraft: async () => ({ origin: origin(), assertCurrent() {} }) };
  const first = await createAgentDraft(f.store, proposal, source);
  const [discarded, rejected] = await Promise.allSettled([discardAgentDraft(f.store, { id: first.id, expectedRevision: 1 }), applyAgentDraft(f.store, command(first))]);
  assert.equal(discarded.value.draft.status, 'discarded'); assert.equal(rejected.status, 'rejected');
  const second = await createAgentDraft(f.store, proposal, source);
  const [applied, lateDiscard] = await Promise.all([applyAgentDraft(f.store, command(second)), discardAgentDraft(f.store, { id: second.id, expectedRevision: 1 })]);
  assert.equal(applied.teams.length, 1); assert.equal(lateDiscard.draft.status, 'applied');
});

test('native origin distinguishes ordinary JSON calls, PTC subcalls, inherited events and ambiguous or closed steps', async () => {
  const exec = { callId: 'call-1', rootCallId: 'call-1', name: 'propose', arguments: { profiles: [] }, agent: { id: 'native-root' } };
  const event = (seq, type, data) => ({ seq, type, data });
  const start = event(2, 'step/start', { turn: 1, step: 1 });
  const call = event(3, 'tool/call', { turn: 1, step: 1, callId: 'call-1', name: 'propose', arguments: JSON.stringify(exec.arguments) });
  const inspect = { inheritedEventCount: 2, events: [start, call] };
  assert.equal(agentDraftOrigin(inspect, exec).eventSeq, 3);
  assert.throws(() => agentDraftOrigin({ ...inspect, inheritedEventCount: 4 }, exec));
  assert.throws(() => agentDraftOrigin({ ...inspect, events: [start, call, { ...call, seq: 4 }] }, exec));
  assert.throws(() => agentDraftOrigin({ ...inspect, events: [start, call, event(4, 'step/end', { turn: 1, step: 1 })] }, exec));
  const ptc = event(4, 'tool/ptc-dispatch-start', { rootCallId: 'call-1', parentCallId: 'call-1', subCallId: 'opaque-subcall', name: 'propose', arguments: exec.arguments });
  assert.equal(agentDraftOrigin({ ...inspect, events: [start, call, ptc] }, { ...exec, callId: 'opaque-subcall', parent: {} }).eventSeq, 4);
  assert.throws(() => agentDraftOrigin({ ...inspect, events: [start, call, { ...ptc, data: { ...ptc.data, parentCallId: 'missing' } }] }, { ...exec, callId: 'opaque-subcall', parent: {} }));
  const signal = new AbortController().signal, session = { header: { origin: 'user' } }, agent = { id: 'native-root', session };
  let fail = true;
  const ctx = { agents: new Map([[agent.id, agent]]), sessionController: { inspect: async () => inspect }, sessions: {
    get: () => session, flush: async () => { if (fail) throw new Error('flush failed'); return true; } } };
  await assert.rejects(prepareAgentDraftOrigin(ctx, { ...exec, agent, signal }), /flush failed/);
  fail = false; const prepared = await prepareAgentDraftOrigin(ctx, { ...exec, agent, signal }); prepared.assertCurrent();
  ctx.agents.delete(agent.id); assert.throws(prepared.assertCurrent, /no longer available/);
});
