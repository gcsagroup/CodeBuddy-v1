import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { fixture, messageText } from './fixtures/agent-member-harness.mjs';
import { agentMemberBinding, agentMemberAdoption } from '../agent-members.mjs';
import { agentInputConfiguration, sessionAgentSelection } from '../agent-profiles.mjs';
import { withAgentCatalog } from '../agent-configurations.mjs';

async function writable(f) {
  await f.store.update(state => { state.toolPermissions = { write: 'always_allow' }; }, ['toolPermissions']);
}

test('a multiword directory query can return and adopt the exact saved QA definition', { timeout: 45000 }, async t => {
  let task, saved;
  const actions = [{ name: 'list_agent_library', arguments: { query: 'test regression QA' } }];
  const f = await fixture(t, { beforeModelResponse: async ({ body, key, done }) => {
    if (key !== task || done !== 1) return;
    const page = JSON.parse(messageText(body.messages.findLast(message => message.role === 'tool')));
    const candidate = page.agents.find(entry => entry.id === saved.id);
    assert.ok(candidate, 'the actual directory result must expose the saved QA candidate');
    actions[1].arguments.profile = candidate.id;
  } });
  await writable(f);
  saved = await f.saveRole({ name: 'QA verification specialist', prompt: '核对当前任务的边界与证据，只交付请求的核对结果。', capabilities: 'inherit', skills: [] });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const output = join(f.root, 'saved-qa-result.md');
  const childTask = f.plan([{ name: 'write', arguments: { file_path: output, content: 'saved QA configuration adopted' } }]);
  actions.push({ name: 'subagent', arguments: { prompt: childTask } });
  task = f.plan(actions);
  await f.prompt(sessionId, task);
  const children = await f.children(sessionId);
  assert.equal(children.length, 1);
  assert.deepEqual(agentMemberBinding(f.store, children[0].id).profile, saved);
  assert.equal(await readFile(output, 'utf8'), 'saved QA configuration adopted');
});

test('upgrading a plain native history preserves old input identity and rejects mixed catalog batches atomically', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const prepare = f.host.prepareAgentConfiguration.bind(f.host);
  f.host.prepareAgentConfiguration = (session, configuration) => prepare(session, withAgentCatalog(configuration, undefined));
  const previous = f.plan([]);
  await f.prompt(sessionId, previous);
  f.host.prepareAgentConfiguration = prepare;
  assert.equal(f.store.readSession(sessionId).agentSelection, undefined);
  const oldInputs = await f.host.driver.agentInputIds(sessionId);
  assert.ok(oldInputs.length);
  const current = f.plan([]), inputId = randomUUID();
  await f.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: current }], _meta: { 'codeagentpro/source-message-id': inputId } });
  const saved = f.store.readSession(sessionId);
  assert.equal(sessionAgentSelection(saved).profile, null);
  for (const id of oldInputs) assert.equal(agentInputConfiguration(saved, id).key, 'default');
  assert.ok((await f.native.history(f.host.driver.nativeSessionId(sessionId))).events.some(event => event.type === 'user/message' && messageText(event.data).includes(previous)));
  await f.saveRole({ name: 'Added after adoption' });
  const fresh = randomUUID(), before = f.requests.length;
  await assert.rejects(f.host.prompt({ sessionId, prompt: [{ type: 'text', text: 'mixed batch' }] }, {}, undefined,
    [{ id: inputId }, { id: fresh }]), /different saved agent configurations/);
  assert.equal(f.requests.length, before);
  assert.equal(f.store.readSession(sessionId).agentInputs[fresh], undefined);
  assert.deepEqual(f.store.readSession(sessionId).agentInputs, saved.agentInputs);
});

test('binding persistence failure and conflicting selectors never create a native child', { timeout: 45000 }, async t => {
  const f = await fixture(t), role = await f.saveRole({ capabilities: 'inherit' });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const update = f.store.update.bind(f.store);
  let failed = false;
  f.store.update = (action, fields, ...rest) => {
    if (!failed && fields?.includes('agentMembers')) { failed = true; return Promise.reject(new Error('Isolated binding save failed')); }
    return update(action, fields, ...rest);
  };
  const childTask = f.plan([]);
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: role.id, prompt: childTask } }]));
  assert.equal(failed, true);
  assert.deepEqual(await f.children(sessionId), []);
  assert.ok(!f.requests.some(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(childTask))));
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: role.id, template: 'missing-template', prompt: f.plan([]) } }]));
  assert.deepEqual(await f.children(sessionId), []);
  assert.deepEqual(f.store.read(['agentMembers']).agentMembers ?? {}, {});
  const history = await f.native.history(f.host.driver.nativeSessionId(sessionId));
  assert.ok(history.events.filter(event => event.type === 'tool/result' && event.data.message.isError).length >= 2);
});

for (const filter of [{ name: 'allowlist', value: { allow: ['subagent'] } }, { name: 'denylist', value: { deny: ['list_agent_library'] } }])
test(`a native child ${filter.name} enforces its own library-discovery boundary`, { timeout: 45000 }, async t => {
  const f = await fixture(t);
  await f.request('_goose/unstable/config/upsert', { key: 'subagentLimits', value: { maxDepth: 2, maxActiveSubagents: 10 }, isSecret: false });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const nativeParent = f.host.driver.nativeSessionId(sessionId);
  const require = createRequire(new URL('../harness/package.json', import.meta.url));
  const { SubagentRuntime } = await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-subagent')).href);
  const start = SubagentRuntime.prototype.startActivation;
  const observed = t.mock.method(SubagentRuntime.prototype, 'startActivation', function(spec) {
    if (spec.request.parent.id === nativeParent)
      spec = { ...spec, request: { ...spec.request, toolFilter: filter.value } };
    return start.call(this, spec);
  });
  const childTask = f.plan([{ name: 'list_agent_library', arguments: {} }]);
  try {
    await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { prompt: childTask } }]));
  } finally { observed.mock.restore(); }
  if (filter.name === 'denylist') {
    // DSH validates global names before creating the child's composition.
    // This local-only name is rejected there; do not invent a global tool.
    assert.deepEqual(await f.children(sessionId), []);
    const rootHistory = await f.native.history(nativeParent);
    const result = rootHistory.events.findLast(event => event.type === 'tool/result')?.data.message;
    assert.equal(result?.isError, true);
    assert.match(messageText(result), /unknown global tool "list_agent_library"/);
    assert.ok(!f.requests.some(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(childTask))));
    return;
  }
  const child = (await f.children(sessionId))[0];
  assert.ok(child, JSON.stringify(f.requests.flatMap(body => body.messages.filter(message => message.role === 'tool'))));
  const history = await f.native.history(child.id);
  const call = history.events.find(event => event.type === 'tool/call' && event.data.name === 'list_agent_library');
  assert.ok(call);
  const result = history.events.find(event => event.type === 'tool/result' && event.data.message.toolCallId === call.data.callId);
  assert.equal(result?.data.message.isError, true, 'scope-local directory registration must obey its own native child allowlist');
});

test('the Host native-tool allowlist does not accidentally hide its scope-local library directory', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const options = f.host.sessionOptions.bind(f.host);
  f.host.sessionOptions = async (...args) => ({ ...await options(...args), toolFilter: { allow: ['subagent'] } });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.prompt(sessionId, f.plan([{ name: 'list_agent_library', arguments: { limit: 1 } }]));
  const history = await f.native.history(f.host.driver.nativeSessionId(sessionId));
  const call = history.events.find(event => event.type === 'tool/call' && event.data.name === 'list_agent_library');
  const result = history.events.find(event => event.type === 'tool/result' && event.data.message.toolCallId === call?.data.callId);
  assert.ok(result && !result.data.message.isError);
  assert.match(messageText(result.data.message), /"agents"/);
});

test('default main can delegate a saved writer without selecting that profile as main', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  await writable(f);
  const profile = await f.saveRole({ name: 'Library writer', capabilities: 'inherit', skills: [], tools: [] });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const file = join(f.root, 'saved-writer.md');
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: profile.id,
    prompt: f.plan([{ name: 'write', arguments: { file_path: file, content: 'verified writer' } }]) } }]));
  const children = await f.children(sessionId);
  assert.equal(children.length, 1);
  assert.equal(await readFile(file, 'utf8'), 'verified writer');
  const binding = agentMemberBinding(f.store, children[0].id);
  assert.equal(binding.version, 3);
  assert.deepEqual(binding.profile, profile);
  assert.equal(agentMemberAdoption(f.store, binding).profile, null);
  assert.equal((await f.request('_codebuddy/agents/current', { sessionId })).selection.profile, null);
});

test('an explicitly selected main can delegate another profile and a plain temporary child', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  await writable(f);
  const { sessionId } = await f.createRole({ name: 'Coordinator', capabilities: 'selected', tools: ['read'], skills: [] });
  const specialist = await f.saveRole({ name: 'Different engineer', capabilities: 'inherit', tools: [], skills: [] });
  const savedFile = join(f.root, 'different-engineer.md'), plainFile = join(f.root, 'ordinary-child.md');
  await f.prompt(sessionId, f.plan([
    { name: 'subagent', arguments: { profile: specialist.id, prompt: f.plan([{ name: 'write', arguments: { file_path: savedFile, content: 'saved' } }]) } },
    { name: 'subagent', arguments: { prompt: f.plan([{ name: 'write', arguments: { file_path: plainFile, content: 'plain' } }]) } },
  ]));
  const children = await f.children(sessionId);
  assert.equal(children.length, 2);
  assert.equal(await readFile(savedFile, 'utf8'), 'saved');
  assert.equal(await readFile(plainFile, 'utf8'), 'plain');
  const bindings = children.map(child => agentMemberBinding(f.store, child.id));
  assert.equal(bindings.filter(binding => binding.profile === null).length, 1);
  assert.ok(bindings.every(binding => binding.version === 3));
});

test('team positions keep overrides while library and ordinary delegation remain usable', { timeout: 60000 }, async t => {
  const f = await fixture(t);
  await writable(f);
  const profile = await f.saveRole({ capabilities: 'inherit', tools: [], skills: [] });
  const outside = await f.saveRole({ name: 'Outside specialist', capabilities: 'inherit', tools: [], skills: [] });
  const reference = { id: profile.id, revision: profile.revision };
  const { teams: [team] } = await f.request('_codebuddy/teams/save-batch', { operationId: randomUUID(), teams: [{
    id: randomUUID(), revision: 0, name: 'Composed team', avatar: '🔬',
    main: { id: 'main', role: reference }, members: [
      { id: 'engineer', role: reference, overrides: { name: 'This team engineer', inference: { model: null } } },
      { id: 'fixed', role: reference, overrides: { inference: { model: { providerId: 'fixture', modelId: 'parent-model' } } } },
      { id: 'role', role: reference },
    ],
  }] });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.request('_codebuddy/teams/select', { sessionId, id: team.id, revision: team.revision, expectedRevision: 0 });
  await f.prompt(sessionId, f.plan([
    { name: 'subagent', arguments: { member: 'engineer', prompt: f.plan([]) } },
    { name: 'subagent', arguments: { member: 'fixed', prompt: f.plan([]) } },
    { name: 'subagent', arguments: { member: 'role', prompt: f.plan([]) } },
    { name: 'subagent', arguments: { profile: outside.id, prompt: f.plan([]) } },
    { name: 'subagent', arguments: { prompt: f.plan([]) } },
  ]));
  const children = await f.children(sessionId);
  assert.equal(children.length, 5);
  const bindings = children.map(child => agentMemberBinding(f.store, child.id));
  assert.equal(bindings.find(binding => binding.slotId === 'engineer').profile.name, 'This team engineer');
  assert.ok(bindings.some(binding => binding.profile?.id === outside.id));
  assert.ok(bindings.some(binding => binding.profile === null));
  for (const [slotId, expected] of [['engineer', 'caller'], ['fixed', 'slot'], ['role', 'role']]) {
    const binding = bindings.find(item => item.slotId === slotId);
    assert.equal(f.host.driver.subagentMemberSource(sessionId, binding.childId, binding.parentSessionId).modelSource, expected);
  }
  await f.request('_codebuddy/agents/delete', { id: profile.id });
  for (const [slotId, expected] of [['engineer', 'caller'], ['fixed', 'slot'], ['role', 'role']]) {
    const binding = bindings.find(item => item.slotId === slotId);
    assert.equal(f.host.driver.subagentMemberSource(sessionId, binding.childId, binding.parentSessionId).modelSource, expected,
      'deleting the latest library source cannot rewrite frozen v3 attribution');
  }
});

for (const effort of ['none', 'minimal', 'default']) test(`${effort} thinking preference stays semantic across nested delegation and cold continuation`, { timeout: 45000 }, async t => {
  const f = await fixture(t);
  await f.request('_goose/unstable/config/upsert', { key: 'subagentLimits', value: { maxDepth: 2, maxActiveSubagents: 10 }, isSecret: false });
  const coordinator = await f.saveRole({ capabilities: 'inherit', inference: { model: { providerId: 'fixture', modelId: 'member-model' }, thinkingEffort: effort } });
  const writer = await f.saveRole({ capabilities: 'inherit', inference: { model: { providerId: 'fixture', modelId: 'parent-model' }, thinkingEffort: null } });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const nested = f.plan([]);
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: coordinator.id,
    prompt: f.plan([{ name: 'subagent', arguments: { profile: writer.id, prompt: nested } }]) } }]));
  const child = (await f.children(sessionId))[0];
  const grandchild = (await f.native.listSubagentChildren(child.id))[0];
  const binding = agentMemberBinding(f.store, child.id), descendant = agentMemberBinding(f.store, grandchild.id);
  assert.equal(binding.creationThinkingPreference, effort);
  assert.equal(descendant.creationThinkingPreference, effort);
  const wire = effort === 'default' ? undefined : effort;
  const actual = key => f.requests.filter(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(key)));
  assert.ok(actual(nested).length && actual(nested).every(body => body.reasoning_effort === wire));
  if (effort === 'none') assert.equal(binding.memberRequest.reasoningEffort, 'minimal', 'native slot and provider wire value are intentionally different');
  await f.request('session/set_config_option', { sessionId, configId: 'provider_model', value: JSON.stringify({ providerId: 'fixture', modelId: 'parent-model', thinkingEffort: 'high' }) });
  await f.restart();
  const coldNested = f.plan([]);
  const followup = f.plan([{ name: 'subagent', arguments: { profile: writer.id, prompt: coldNested } }]);
  await f.prompt(sessionId, f.plan([{ name: 'send_message', arguments: { agent_id: child.id, message: followup } }]));
  assert.ok(actual(followup).length && actual(followup).every(body => body.model === 'member-model' && body.reasoning_effort === wire));
  assert.ok(actual(coldNested).length && actual(coldNested).every(body => body.model === 'parent-model' && body.reasoning_effort === wire),
    'new grandchildren inherit the restored direct parent preference, not the root current high setting');
  assert.deepEqual(agentMemberBinding(f.store, child.id), binding);
});

for (const parentKind of ['saved', 'ordinary']) test(`${parentKind} children can delegate through the same library with real direct-parent identities`, { timeout: 60000 }, async t => {
  const f = await fixture(t);
  await writable(f);
  const coordinator = await f.saveRole({ name: 'Delegated coordinator', capabilities: 'inherit', tools: [], skills: [] });
  await f.request('_goose/unstable/config/upsert', { key: 'subagentLimits', value: { maxDepth: 2, maxActiveSubagents: 10 }, isSecret: false });
  const writer = await f.saveRole({ name: 'Nested writer', capabilities: 'inherit', tools: [], skills: [], inference: { model: null, thinkingEffort: null } });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const file = join(f.root, 'nested.md');
  const childWork = f.plan([{ name: 'subagent', arguments: { profile: writer.id,
    prompt: f.plan([{ name: 'write', arguments: { file_path: file, content: 'nested verified' } }]) } }]);
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { ...(parentKind === 'saved' ? { profile: coordinator.id } : {}), prompt: childWork } }]));
  const children = await f.children(sessionId);
  assert.equal(children.length, 1);
  const grandchildren = await f.native.listSubagentChildren(children[0].id);
  assert.equal(grandchildren.length, 1);
  assert.equal(await readFile(file, 'utf8'), 'nested verified');
  const first = agentMemberBinding(f.store, children[0].id), second = agentMemberBinding(f.store, grandchildren[0].id);
  assert.equal(second.parentSessionId, first.childId);
  assert.equal(second.adoptionNativeSessionId, first.parentSessionId);
  assert.equal(second.adoptionKey, first.adoptionKey);
  assert.equal(second.creationThinkingPreference, first.creationThinkingPreference);
  const native = await f.native.history(second.childId);
  assert.ok(native.events.some(event => event.type === 'turn/end'));
});

for (const restricted of ['explorer', 'none']) test(`${restricted} child filter cannot be bypassed by a scope-local delegation wrapper`, { timeout: 45000 }, async t => {
  const f = await fixture(t);
  await writable(f);
  await f.request('_goose/unstable/config/upsert', { key: 'subagentLimits', value: { maxDepth: 2, maxActiveSubagents: 10 }, isSecret: false });
  if (restricted === 'none') await f.request('_goose/unstable/config/upsert', { key: 'subagentTemplates', isSecret: false,
    value: { version: 1, models: {}, custom: [{ id: 'no-tools', name: 'Text only', description: 'Text only helper', prompt: 'Use no tools.', model: null, tools: 'none' }] } });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const file = join(f.root, 'must-not-be-created.md');
  const work = f.plan([{ name: 'subagent', arguments: { prompt: f.plan([{ name: 'write', arguments: { file_path: file, content: 'forbidden' } }]) } }]);
  await f.prompt(sessionId, f.plan([{ name: restricted === 'explorer' ? 'subagent_explorer' : 'subagent',
    arguments: { ...(restricted === 'none' ? { template: 'no-tools' } : {}), prompt: work } }]));
  const children = await f.children(sessionId);
  assert.equal(children.length, 1);
  assert.equal((await f.native.listSubagentChildren(children[0].id)).length, 0);
  await assert.rejects(access(file));
});

test('native fork keeps its completed prefix and its mandatory binding through cold continuation', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  await writable(f);
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const completed = f.plan([]);
  await f.prompt(sessionId, completed);
  const file = join(f.root, 'fork.md');
  await f.prompt(sessionId, f.plan([{ name: 'subagent_fork', arguments: { description: 'Fork complete context',
    prompt: f.plan([{ name: 'write', arguments: { file_path: file, content: 'fork verified' } }]) } }]));
  const children = await f.children(sessionId);
  assert.equal(children.length, 1);
  const id = children[0].id, binding = agentMemberBinding(f.store, id);
  assert.equal(binding.version, 3);
  assert.equal(binding.profile, null);
  const history = await f.native.history(id);
  assert.ok(history.events.some(event => event.type === 'user/message' && messageText(event.data).includes(completed)));
  assert.equal(await readFile(file, 'utf8'), 'fork verified');
  await f.restart();
  await f.prompt(sessionId, f.plan([{ name: 'send_message', arguments: { agent_id: id, message: f.plan([]) } }]));
  assert.deepEqual((await f.children(sessionId)).map(child => child.id), [id]);
  assert.deepEqual(agentMemberBinding(f.store, id), binding);
});

test('root permission revocation reaches a running grandchild while its direct parent is idle', { timeout: 60000 }, async t => {
  let f, sessionId, grandWork, revoked = false, attempted = 0;
  f = await fixture(t, { beforeModelResponse: async ({ key, done }) => {
    if (key !== grandWork || done !== 0 || revoked) return;
    const middle = (await f.children(sessionId))[0];
    const deadline = Date.now() + 10000;
    while (!(await f.native.history(middle.id)).events.some(event => event.type === 'turn/end')) {
      if (Date.now() > deadline) throw new Error('The middle parent did not finish its turn');
      await delay(10);
    }
    const selected = await f.host.setChatPermission(sessionId, 'read-only');
    assert.equal(selected.applies, 'next turn', 'the UI preference does not retroactively change an admitted turn');
    await f.native.permissions(f.host.driver.nativeSessionId(sessionId), { preset: 'read-only' });
    revoked = true;
  }, onToolStart: call => { if (call.name === 'write') attempted++; } });
  await writable(f);
  await f.request('_goose/unstable/config/upsert', { key: 'subagentLimits', value: { maxDepth: 2, maxActiveSubagents: 10 }, isSecret: false });
  ({ sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] }));
  const file = join(f.root, 'revoked.md');
  grandWork = f.plan([{ name: 'write', arguments: { file_path: file, content: 'forbidden after revocation' } }]);
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { prompt: f.plan([
    { name: 'subagent', arguments: { prompt: grandWork } },
  ]) } }]));
  assert.equal(revoked, true);
  assert.equal(attempted, 0, 'the rejected write never reaches the dispatch callback');
  await assert.rejects(access(file));
  const middle = (await f.children(sessionId))[0];
  const grandchildren = await f.native.listSubagentChildren(middle.id);
  assert.equal(grandchildren.length, 1);
  assert.ok((await f.native.history(grandchildren[0].id)).events.some(event => event.type === 'tool/call' && event.data.name === 'write'),
    'the native history confirms an actual write proposal after revocation');
});

test('lost mandatory bindings never cold-resume as an unconfigured ordinary child', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  await writable(f);
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { prompt: f.plan([]) } }]));
  const child = (await f.children(sessionId))[0];
  await f.store.update(state => { delete state.agentMembers[child.id]; }, ['agentMembers']);
  await f.restart();
  const file = join(f.root, 'lost-adoption.md'), followup = f.plan([{ name: 'write', arguments: { file_path: file, content: 'forbidden' } }]);
  const before = f.requests.length;
  await f.prompt(sessionId, f.plan([{ name: 'send_message', arguments: { agent_id: child.id, message: followup } }]));
  await assert.rejects(access(file));
  assert.ok(!f.requests.slice(before).some(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(followup))));
});
