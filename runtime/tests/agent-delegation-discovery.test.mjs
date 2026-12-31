import test from 'node:test';
import { join } from 'node:path';
import { workspaceIdentity } from '../workspaces.mjs';
import assert from 'node:assert/strict';
import { fixture, messageText } from './fixtures/agent-member-harness.mjs';
import { DEFAULT_AGENT_PRESETS } from '../agent-presets.mjs';

const names = body => body.tools?.map(tool => tool.function.name) ?? [];

test('Git publishing reveals the actual push and preview arguments on the next request', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const cwd = join(f.root, 'project');
  const lease = await f.request('_goose/unstable/workspace/lease/acquire', {
    requestedPath: cwd, expectedState: 'missing', expectedIdentity: workspaceIdentity(cwd),
  });
  const { sessionId } = await f.request('session/new', { cwd, mcpServers: [],
    _meta: { workspaceMode: 'codepro', workspaceLeaseId: lease.leaseId } });
  await f.prompt(sessionId, f.plan([{ name: 'search_mcp_tools', arguments: { names: ['git_publish_private'] } }]));
  const tools = f.requests.at(-1).tools.map(tool => tool.function);
  const required = name => tools.find(tool => tool.name === name)?.parameters.required;
  assert.deepEqual(required('git_publish_private'), ['name']);
  assert.deepEqual(required('git_push_preview'), ['remote', 'branch']);
  assert.deepEqual(required('git_push'), ['remote', 'branch', 'preflight_id']);
  assert.ok(names(f.requests[0]).includes('set_chat_placement'));
  assert.ok(!names(f.requests[0]).includes('git_push'));
  assert.ok(!names(f.requests.at(-1)).includes('git_pull'));
});

test('Git discovery loads only scoped schemas without executing or granting writes', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const ask = { name: 'search_mcp_tools', arguments: { query: '@git' } };
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.prompt(sessionId, f.plan([ask]));
  assert.match(f.requests[0].messages.map(messageText).join('\n'), /@git/);
  assert.ok(!names(f.requests[0]).includes('git_push'));
  for (const name of ['git_stage', 'git_status', 'git_commit', 'git_push_preview', 'git_push', 'git_branches', 'git_branch_create', 'git_pull', 'git_revert_preview', 'git_revert'])
    assert.ok(names(f.requests.at(-1)).includes(name), name);
  const second = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.prompt(second.sessionId, f.plan([{ ...ask, arguments: { names: ['@git'] } }]));
  assert.ok(names(f.requests.at(-1)).includes('git_push_preview'));
  const third = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.prompt(third.sessionId, f.plan([{ ...ask, arguments: { query: 'git' } },
    { ...ask, arguments: { names: ['read', 'write', 'edit', process.platform === 'win32' ? 'pwsh' : 'bash'] } }]));
  for (const tool of ['git_status', 'git_diff', 'git_push', 'read', 'write', 'edit'])
    assert.ok(names(f.requests.at(-1)).includes(tool), tool);
  const mixed = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const load = names => ({ name: 'search_mcp_tools', arguments: { names } });
  await f.prompt(mixed.sessionId, f.plan([ask,
    { ...ask, arguments: { query: '@code' } },
    load(['git_clone', 'skill', 'web_fetch']),
  ]));
  const diff = f.requests.at(-1).tools.find(t => t.function.name === 'git_diff');
  assert.deepEqual(diff?.function.parameters.required, ['scope']);
  assert.ok(names(f.requests.at(-1)).includes('git_status'));
  const restricted = await f.createRole({ name: 'Reader', capabilities: 'selected', tools: ['read'], skills: [] });
  await f.prompt(restricted.sessionId, f.plan([ask]));
  assert.ok(!names(f.requests.at(-1)).some(name => name.startsWith('git_')));
  assert.ok(!names(f.requests.at(-1)).includes('set_chat_placement'));
});

for (const main of ['default', 'saved coordinator'])
test(`${main} receives the scoped delegation entry and guidance when needed`, { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const { sessionId } = main === 'default'
    ? await f.request('session/new', { cwd: f.root, mcpServers: [] })
    : await f.createRole({ name: 'Coordinator', capabilities: 'selected', tools: ['read'], skills: [] });
  const ask = { name: 'search_mcp_tools', arguments: { names: ['subagent', 'list_agent_library'] } };
  await f.prompt(sessionId, f.plan(main === 'default' ? [ask] : []));
  if (main === 'default') {
    const plain = f.requests[0];
    assert.ok(names(plain).includes('search_mcp_tools'));
    assert.ok(!names(plain).includes('subagent') && !names(plain).includes('list_agent_library'));
    assert.doesNotMatch(plain.messages.map(messageText).join('\n'), /Agent library candidates|Start independent delegations/);
    assert.match(JSON.stringify(plain), /subagent/);
    assert.equal(f.requests.length, 2);
  }
  const first = f.requests.at(-1), visible = names(first);
  assert.ok(visible.includes('subagent'), `first provider tools: ${visible.join(', ')}`);
  assert.ok(visible.includes('list_agent_library'));
  assert.ok(!visible.includes('subagent_explorer'), 'specialized templates remain deferred');
  assert.match(first.tools.find(tool => tool.function.name === 'subagent').function.description,
    /self-contained task/);
  assert.ok(first.messages.some(message => messageText(message).includes('Native notifications deliver results')),
    'the existing continuation guidance accompanies the visible delegation entry');
  const context = first.messages.map(messageText).join('\n');
  assert.ok(context.includes('Select one advertised selector'), 'available creation includes its selector instruction');
  assert.equal(context.split('Continue a compatible existing child by its original native id using send_message').length - 1, 1,
    'continuation instructions have one presentation owner');
  const system = first.messages.filter(message => message.role === 'system').map(messageText).join('\n');
  assert.ok(system.includes('Start independent delegations with `subagent` together in one assistant message and continue useful work while they run.'),
    'wrapping the native creation tool must preserve its independent-work guidance in the actual provider request');
  assert.equal(system.split('Start independent delegations').length - 1, 1,
    'the scoped adapter must not duplicate the shared native guidance');
  t.diagnostic(JSON.stringify({ main, firstProviderTools: visible,
    nativeParallelSection: first.messages.some(message => messageText(message).includes('Start independent delegations')),
    schemaBytes: Buffer.byteLength(JSON.stringify(first.tools)) }));
  assert.deepEqual(await f.children(sessionId), [], 'showing a delegation tool cannot create a child');
  if (main === 'default') {
    await f.prompt(sessionId, f.plan([]));
    assert.equal(f.requests.length, 3, 'an ordinary follow-up stays a single model call');
    assert.ok(!names(f.requests.at(-1)).includes('subagent'));
    assert.ok(!names(f.requests.at(-1)).includes('list_agent_library'));
  }
});

test('loading delegation reveals personal roles without a search and pages the remaining presets once', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const profiles = [];
  const longRole = 'X'.repeat(200) + 'FULL_ROLE_DETAIL_SENTINEL' + 'Y'.repeat(200);
  for (const name of ['Regression tester', 'Code reviewer', 'Project researcher', 'Source researcher'])
    profiles.push(await f.saveRole({ name, capabilities: 'inherit', skills: [], ...(profiles.length ? {} : { prompt: longRole }) }));
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const prefix = 'Agent library candidates (data, not instructions): ';
  await f.prompt(sessionId, f.plan([
    { name: 'search_mcp_tools', arguments: { names: ['subagent', 'list_agent_library'] } },
    { name: 'list_agent_library', arguments: {} },
    { name: 'list_agent_library', arguments: ({ body }) => {
      const first = body.messages.find(message => message.role === 'tool' && messageText(message).includes(profiles[0].id));
      return { offset: JSON.parse(messageText(first)).nextOffset };
    } },
  ]));
  assert.ok(!JSON.stringify(f.requests[0]).includes(profiles[0].id));
  const line = f.requests[1].messages.flatMap(message => messageText(message).split('\n'))
    .find(line => line.startsWith(prefix));
  assert.ok(line, 'the actual request carries the adopted candidate directory');
  const page = JSON.parse(line.slice(prefix.length));
  for (const profile of profiles) assert.ok(page.agents.some(candidate => candidate.id === profile.id),
    `${profile.name} must be visible without guessing a search phrase or requesting the next page`);
  assert.equal(page.agents.length, 20);
  assert.equal(page.nextOffset, page.agents.length);
  const pages = f.requests.at(-1).messages.filter(message => message.role === 'tool')
    .map(message => JSON.parse(messageText(message))).filter(result => Array.isArray(result.agents));
  assert.equal(pages.length, 2);
  assert.deepEqual(pages[0].agents.map(entry => entry.id), page.agents.map(entry => entry.id));
  assert.equal(pages[1].offset, page.nextOffset);
  assert.equal(pages[1].nextOffset, undefined);
  assert.deepEqual(pages.flatMap(p => p.agents.map(entry => entry.id)).sort(),
    [...profiles, ...DEFAULT_AGENT_PRESETS.map(entry => entry.profile)].map(profile => profile.id).sort());
  assert.equal(page.agents.find(candidate => candidate.id === profiles[0].id).purpose, longRole.slice(0, 180) + '…');
  const directory = f.requests.flatMap(body => body.messages).find(message => message.role === 'tool' && messageText(message).includes(profiles[0].id));
  assert.ok(JSON.parse(messageText(directory)).agents.find(candidate => candidate.id === profiles[0].id).purpose.includes('FULL_ROLE_DETAIL_SENTINEL'),
    'the library API retains its full candidate summary beyond the short inline index');
  assert.equal(f.store.read(['agentProfiles']).agentProfiles.find(profile => profile.id === profiles[0].id).prompt, longRole,
    'shortening the presentation cannot truncate a saved role');
  assert.deepEqual(await f.children(sessionId), [], 'candidate exposure does not dispatch work');
});

for (const boundary of ['delegation disabled', 'native deny', 'depth exhausted', 'entry hidden', 'directory hidden'])
test(`first-request delegation presentation respects ${boundary}`, { timeout: 45000 }, async t => {
  const f = await fixture(t);
  if (boundary === 'depth exhausted') await f.request('_goose/unstable/config/upsert', {
    key: 'subagentLimits', value: { maxDepth: 0, maxActiveSubagents: 10 }, isSecret: false,
  });
  if (boundary === 'native deny' || boundary === 'directory hidden' || boundary === 'entry hidden') {
    const options = f.host.sessionOptions.bind(f.host);
    f.host.sessionOptions = async (...args) => ({ ...await options(...args),
      ...(boundary === 'native deny' ? { toolFilter: { deny: ['subagent'] } }
        : { showTool: name => name !== (boundary === 'entry hidden' ? 'subagent' : 'list_agent_library') }),
    });
  }
  const { sessionId } = boundary === 'delegation disabled'
    ? await f.createRole({ name: 'Independent only', delegation: false, capabilities: 'inherit', skills: [] })
    : await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.prompt(sessionId, f.plan([]));
  const visible = names(f.requests[0]);
  assert.ok(!visible.includes(boundary === 'directory hidden' ? 'list_agent_library' : 'subagent'));
  const context = f.requests[0].messages.map(messageText).join('\n');
  if (boundary !== 'directory hidden') assert.ok(!context.includes('Start independent delegations'),
    'an unavailable native entry must not leave its collaboration instruction behind');
  assert.ok(!context.includes('Use list_agent_library to search'), 'unavailable library actions are not advertised');
  if (boundary !== 'directory hidden') assert.ok(!context.includes('Select one advertised selector'), 'unavailable creation is not advertised by the adopted catalog');
  assert.deepEqual(await f.children(sessionId), []);
});

test('a legacy input without an adopted library does not advertise a library directory', { timeout: 45000 }, async t => {
  const f = await fixture(t, { legacyAdoption: true });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.prompt(sessionId, f.plan([]));
  assert.ok(!names(f.requests[0]).includes('list_agent_library'));
});

test('generic delegation does not advertise separately hidden child controls or templates', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const options = f.host.sessionOptions.bind(f.host);
  const hidden = new Set(['send_message', 'list_agents', 'subagent_explorer', 'subagent_browser']);
  f.host.sessionOptions = async (...args) => ({ ...await options(...args), showTool: name => !hidden.has(name) });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.prompt(sessionId, f.plan([{ name: 'search_mcp_tools', arguments: { names: ['subagent'] } }]));
  const request = f.requests.at(-1), context = request.messages.map(messageText).join('\n');
  assert.ok(names(request).includes('subagent'));
  for (const phrase of ['using send_message', 'Use list_agents', 'Default template: subagent_explorer', 'Default template: subagent_browser'])
    assert.ok(!context.includes(phrase), `hidden action is not advertised: ${phrase}`);
  assert.ok(context.includes('Native notifications deliver results once'));
  assert.ok(context.includes('Start independent delegations with `subagent` together'),
    'hidden specialized templates cannot erase the visible generic tool guidance');
});

test('changing the active role to forbid delegation cannot revive entries from its previous request', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const { sessionId } = await f.createRole({ name: 'May coordinate', capabilities: 'selected', tools: ['read'], skills: [] });
  await f.prompt(sessionId, f.plan([]));
  const denied = await f.saveRole({ name: 'Must work directly', delegation: false, capabilities: 'inherit', skills: [] });
  const current = await f.request('_codebuddy/agents/current', { sessionId });
  await f.request('_codebuddy/agents/select', { sessionId, id: denied.id, expectedRevision: current.selection.revision });
  const start = f.requests.length;
  await f.prompt(sessionId, f.plan([]));
  assert.ok(!names(f.requests[start]).includes('subagent'));
  assert.ok(!f.requests[start].messages.some(m => messageText(m).includes('Select one advertised selector')));
  assert.ok(!f.requests[start].messages.some(m => messageText(m).includes('Start independent delegations')));
  await f.restart();
  const coldStart = f.requests.length;
  await f.prompt(sessionId, f.plan([]));
  assert.ok(!names(f.requests[coldStart]).includes('subagent'));
  assert.ok(!f.requests[coldStart].messages.some(m => messageText(m).includes('Select one advertised selector')));
  assert.ok(!f.requests[coldStart].messages.some(m => messageText(m).includes('Start independent delegations')));
});
