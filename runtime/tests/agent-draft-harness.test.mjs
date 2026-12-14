import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { createHarnessDriver } from '../harness/index.mjs';
import { Compat } from '../compat.mjs';
import { SafetyPolicy } from '../safety-policy.mjs';
import { openStore } from '../store.mjs';
import { agentDraftTools } from '../agent-draft-tools.mjs';
import { AGENT_AVATARS } from '../agent-presets.mjs';
import { replyToNoActionReview } from '../harness/test/review-fixture.mjs';

test('actual native tool execution creates a durable candidate and direct idle calls cannot forge its origin', { timeout: 30000 }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'codebuddy-draft-native-')));
  const store = await openStore(join(root, 'host')), callId = randomUUID(), sessionId = randomUUID();
  const proposal = { profiles: [{ key: 'one', profile: { name: 'Native proposed role', avatar: 'app-logo', prompt: 'Help with the assigned task.',
    skills: [], tools: [], mcpServers: [], capabilities: 'inherit' } }] };
  let requests = 0;
  const offered = [];
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    if (replyToNoActionReview(body, res)) return;
    offered.push(body.tools.map(tool => tool.function.name));
    if (requests < 3) {
      assert.equal((store.read(['agentConfigurationDrafts']).agentConfigurationDrafts ?? []).length, 0, 'catalog reading and schema discovery cannot create candidates');
      assert.equal(store.read(['agentProfiles']).agentProfiles, undefined);
    }
    const actions = [{ name: 'read_agent_catalog', arguments: {} },
      { name: 'search_mcp_tools', arguments: { names: ['propose_agent_configuration'] } },
      { name: 'propose_agent_configuration', arguments: proposal }];
    const action = actions[requests++];
    const delta = action ? { role: 'assistant', tool_calls: [{ index: 0, id: action.name === 'propose_agent_configuration' ? callId : randomUUID(), type: 'function', function: {
      name: action.name, arguments: JSON.stringify(action.arguments) } }] } : { role: 'assistant', content: 'Candidate prepared for human review.' };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const [value, finish_reason] of [[delta, null], [{}, action ? 'tool_calls' : 'stop']])
      res.write(`data: ${JSON.stringify({ id: randomUUID(), object: 'chat.completion.chunk', model: body.model,
        choices: [{ index: 0, delta: value, finish_reason }] })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const driver = await createHarnessDriver({ dataDir: join(root, 'native'), cwd: root });
  t.after(async () => {
    await driver.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    assert.equal(dirname(root), await realpath(tmpdir())); assert.ok(basename(root).startsWith('codebuddy-draft-native-')); await rm(root, { recursive: true, force: true });
  });
  const known = { skills: [], tools: [], mcpServers: [], models: [] };
  await driver.createSession({ sessionId, cwd: root, provider: { id: 'fixture', baseUrl: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'fixture' }, model: 'fixture', options: {
    mainAgentRole: { baseline: () => null, input: () => null },
    tools: agentDraftTools({ session: { id: sessionId }, store, catalog: async () => known }),
  } });
  await driver.prompt(sessionId, [{ type: 'text', text: 'Prepare a role candidate.' }], { onPermission: async () => true });
  assert.ok(offered[0].includes('read_agent_catalog'), 'a thin agent configuration entry must be discoverable on the actual compact first request');
  assert.equal(offered[0].includes('propose_agent_configuration'), false, 'the large proposal schema remains deferred');
  assert.ok(offered[2].includes('propose_agent_configuration'), 'the existing exact-name discovery loads the proposal schema');
  const candidates = store.read(['agentConfigurationDrafts']).agentConfigurationDrafts ?? [];
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].origin.callId, callId);
  assert.equal(candidates[0].origin.nativeSessionId, sessionId);
  const log = await driver.exportSessionLog(sessionId);
  assert.ok(JSON.stringify(log).includes(callId), 'the native durable log must retain the cited actual call');
  const denied = await driver.callTool(sessionId, 'propose_agent_configuration', proposal, { onPermission: async () => true });
  assert.equal(denied.isError, true);
  assert.equal(store.read(['agentConfigurationDrafts']).agentConfigurationDrafts.length, 1);
  assert.equal(store.read(['agentProfiles']).agentProfiles, undefined);
});

test('native discovery, Skill loading and chat refinement share one durable custom-agent draft', { timeout: 30000 }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'codebuddy-draft-native-edit-')));
  const store = await openStore(join(root, 'host')), sessionId = randomUUID(), offered = [], bodies = [];
  let requests = 0;
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    if (replyToNoActionReview(body, res)) return;
    bodies.push(body); offered.push(body.tools.map(tool => tool.function.name));
    const candidate = store.read(['agentConfigurationDrafts']).agentConfigurationDrafts?.[0];
    const steps = [
      { name: 'read_agent_catalog', arguments: {} },
      { name: 'search_mcp_tools', arguments: { names: ['propose_custom_agent', 'read_agent_draft', 'update_agent_draft'] } },
      { name: 'skill', arguments: { name: 'agent-creator' } },
      { name: 'propose_custom_agent', arguments: { profile: { name: 'Code reviewer', prompt: 'Report actual defects and locations.' } } },
      { name: 'read_agent_draft', arguments: { id: candidate?.id ?? 'missing' } },
      { name: 'update_agent_draft', arguments: { id: candidate?.id ?? 'missing', expectedRevision: candidate?.revision ?? 1,
        changes: { name: 'Review specialist' } } },
    ];
    const action = steps[requests++];
    const delta = action ? { role: 'assistant', tool_calls: [{ index: 0, id: randomUUID(), type: 'function',
      function: { name: action.name, arguments: JSON.stringify(action.arguments) } }] }
      : { role: 'assistant', content: 'One custom-agent draft is ready.' };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const [value, finish_reason] of [[delta, null], [{}, action ? 'tool_calls' : 'stop']])
      res.write(`data: ${JSON.stringify({ id: randomUUID(), object: 'chat.completion.chunk', model: body.model,
        choices: [{ index: 0, delta: value, finish_reason }] })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const driver = await createHarnessDriver({ dataDir: join(root, 'native'), cwd: root });
  t.after(async () => {
    await driver.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    assert.equal(dirname(root), await realpath(tmpdir())); assert.ok(basename(root).startsWith('codebuddy-draft-native-edit-'));
    await rm(root, { recursive: true, force: true });
  });
  await driver.createSession({ sessionId, cwd: root,
    provider: { id: 'fixture', baseUrl: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'fixture' }, model: 'fixture',
    options: { tools: agentDraftTools({ session: { id: sessionId }, store,
      catalog: async () => ({ agents: [], skills: [], tools: [], mcpServers: [], models: [] }) }) } });
  const skills = await driver.listSkills(sessionId);
  assert.ok(skills.some(skill => skill.name === 'agent-creator'));
  const s = { id: sessionId, type: 'code_pro', workspaceBinding: 'writable_project', cwd: root };
  await store.update(state => { state.sessions.push(s); });
  const host = Object.assign(Object.create(Compat.prototype), { store, settings: {
    extensions: async () => [{ enabled: true, configKey: 'developer', extension: { type: 'builtin', name: 'developer' } }] },
    active: new Map(), safety: new SafetyPolicy(store) });
  const questions = [], proposals = [];
  await driver.prompt(sessionId, [{ type: 'text', text: 'Create a reusable review assistant.' }], {
    onToolPolicy: call => {
      if (call.pendingDraft) proposals.push(call);
      return host.toolPolicy(s, call);
    },
    onPermission: async call => { questions.push(call.name); return true; },
  });
  assert.deepEqual(questions, [], 'Creating and revising a pending draft should not prompt');
  assert.deepEqual(proposals.map(call => call.name), ['propose_custom_agent', 'update_agent_draft']);
  const update = proposals.at(-1);
  assert.equal((await host.toolPolicy(s, { ...update, delegated: true })).kind, 'ask');
  assert.equal((await host.toolPolicy(s, { ...update, sandboxMode: 'read-only' })).kind, 'ask');
  await store.update(state => { state.toolPermissions = { update_agent_draft: 'ask_before' }; });
  assert.equal((await host.toolPolicy(s, update)).kind, 'ask');
  await store.update(state => { state.toolPermissions = { update_agent_draft: 'never_allow' }; });
  assert.equal((await host.toolPolicy(s, update)).kind, 'deny');
  assert.equal(offered[0].includes('propose_custom_agent'), false, 'authoring schemas must remain deferred');
  assert.ok(offered[2].includes('update_agent_draft'));
  const authoring = bodies.flatMap(body => body.tools).filter(tool =>
    ['propose_custom_agent', 'update_agent_draft'].includes(tool.function.name));
  for (const tool of authoring) {
    const fields = tool.function.parameters.properties;
    const avatar = (fields.profile ?? fields.changes).properties.avatar;
    assert.deepEqual(avatar.anyOf?.find(choice => choice.enum)?.enum, AGENT_AVATARS,
      'the model must receive actual avatar choices instead of guessing unsupported emoji');
    assert.ok(avatar.anyOf.some(choice => choice.pattern?.includes('data:image')),
      'an existing uploaded PNG must remain representable during chat editing');
  }
  assert.ok(bodies.some(body => JSON.stringify(body.messages).includes('是否需要澄清由你判断')), 'the real loaded Skill must reach the native model context');
  const candidates = store.read(['agentConfigurationDrafts']).agentConfigurationDrafts;
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].revision, 2);
  assert.equal(candidates[0].profiles[0].name, 'Review specialist');
  assert.equal(candidates[0].updates.length, 1);
  assert.equal(store.read(['agentProfiles']).agentProfiles, undefined);
  const log = JSON.stringify(await driver.exportSessionLog(sessionId));
  assert.ok(log.includes(candidates[0].origin.callId));
});
