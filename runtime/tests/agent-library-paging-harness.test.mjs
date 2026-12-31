import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture, messageText } from './fixtures/agent-member-harness.mjs';
import { DEFAULT_AGENT_PRESETS } from '../agent-presets.mjs';
import { agentMemberBinding } from '../agent-members.mjs';

for (const main of ['default', 'saved'])
test(`${main} main pages the full library and adopts an exact last-page profile despite source deletion`, { timeout: 45000 }, async t => {
  let task, selected, sessionId;
  const count = 65, pageCount = Math.ceil((count + DEFAULT_AGENT_PRESETS.length) / 20);
  const actions = Array.from({ length: pageCount }, (_, index) =>
    ({ name: 'list_agent_library', arguments: { offset: index * 20, limit: 20 } }));
  const f = await fixture(t, { beforeModelResponse: async ({ body, key, done }) => {
    if (key !== task || done !== pageCount) return;
    const pages = body.messages.filter(message => message.role === 'tool').map(message => JSON.parse(messageText(message)));
    const candidates = pages.flatMap(page => page.agents);
    assert.equal(new Set(candidates.map(candidate => candidate.id)).size, count + DEFAULT_AGENT_PRESETS.length);
    const expected = new Map([
      ...DEFAULT_AGENT_PRESETS.map(({ profile, description }) => [profile.id, {
        id: profile.id, revision: profile.revision, name: profile.name, purpose: description,
      }]),
      ...profiles.map(profile => [profile.id, {
        id: profile.id, revision: profile.revision, name: profile.name, purpose: profile.prompt,
        ...(profile.tags === undefined ? {} : { tags: profile.tags }),
      }]),
    ]);
    assert.deepEqual(candidates.map(candidate => candidate.id).sort(), [...expected.keys()].sort());
    for (const candidate of candidates) assert.deepEqual(candidate, expected.get(candidate.id));
    assert.equal(pages.at(-1).nextOffset, undefined);
    assert.ok(pages.slice(0, -1).every((page, index) => page.nextOffset === (index + 1) * 20));
    const candidate = pages.at(-1).agents.at(-1);
    assert.equal(candidate.id, selected.id);
    actions[pageCount].arguments.profile = candidate.id;
    await f.request('_codebuddy/agents/delete', { id: candidate.id });
  } });
  await f.store.update(state => { state.toolPermissions = { write: 'always_allow' }; }, ['toolPermissions']);
  const profiles = [];
  for (let index = 0; index < count; index++) profiles.push(await f.saveRole({
    name: `Library specialist ${index}`, prompt: `FROZEN_SPECIALIST_${index}: Perform the assigned isolated task.`,
    capabilities: 'inherit', skills: [], tools: [],
    ...(index === 64 ? { tags: ['文档交付', 'native child'] } : {}),
  }));
  selected = profiles.at(-1);
  ({ sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] }));
  if (main === 'saved') await f.request('_codebuddy/agents/select', { sessionId, id: profiles[0].id, expectedRevision: 0 });
  const output = join(f.root, 'last-page-writer.md');
  const childTask = f.plan([{ name: 'write', arguments: { file_path: output, content: 'last-page profile adopted' } }]);
  actions.push({ name: 'subagent', arguments: { prompt: childTask } });
  task = f.plan(actions);
  await f.prompt(sessionId, task);
  const children = await f.children(sessionId);
  assert.equal(children.length, 1);
  assert.deepEqual(agentMemberBinding(f.store, children[0].id).profile, selected);
  assert.equal(await readFile(output, 'utf8'), 'last-page profile adopted');
  assert.ok(!f.store.read(['agentProfiles']).agentProfiles.some(profile => profile.id === selected.id));
  const childRequests = f.requests.filter(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(childTask)));
  assert.ok(childRequests.length);
  assert.ok(childRequests.every(body => body.messages.some(message => messageText(message).includes('FROZEN_SPECIALIST_64'))));
});

test('a role forbidding delegation rejects fabricated directory and saved-profile calls at dispatch', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const target = await f.saveRole({ capabilities: 'inherit' });
  const { sessionId } = await f.createRole({ delegation: false, capabilities: 'inherit' });
  await f.prompt(sessionId, f.plan([
    { name: 'list_agent_library', arguments: {} },
    { name: 'subagent', arguments: { profile: target.id, prompt: f.plan([]) } },
  ]));
  assert.deepEqual(await f.children(sessionId), []);
  const history = await f.native.history(f.host.driver.nativeSessionId(sessionId));
  const results = history.events.filter(event => event.type === 'tool/result').map(event => event.data.message);
  assert.equal(results.length, 2);
  assert.ok(results.every(result => result.isError));
});
