import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { DEFAULT_AGENT_PRESETS, presetSpecialty } from '../agent-presets.mjs';
import { maskFeedbackResponse, projectFeedbackMessages } from '../harness/feedback-privacy.mjs';
import { fixture, messageText } from './fixtures/agent-member-harness.mjs';

const role = key => DEFAULT_AGENT_PRESETS.find(p => p.key === key).profile;
const choose = (f, sessionId, key, expectedRevision = 0) => f.request('_codebuddy/agents/select',
  { sessionId, id: key ? role(key).id : null, expectedRevision });
const create = f => f.request('session/new', { cwd: f.root, mcpServers: [], _meta: {
  enabledExtensions: [{ type: 'builtin', name: 'developer' }], initialPermissionPreset: 'workspace-write' } });
const names = f => new Set(f.requests.at(-1).tools.map(t => t.function.name));

test('only current shipped specialists opt into standalone defaults', () => {
  for (const [index, { key, profile }] of DEFAULT_AGENT_PRESETS.entries()) {
    assert.equal(presetSpecialty(profile), index < 13 ? undefined : key);
    assert.equal(presetSpecialty({ ...profile, id: randomUUID() }), undefined);
    if (index >= 13) assert.equal(presetSpecialty({ ...profile, revision: 1 }), undefined);
  }
});

test('feedback masks contact data before inference, preserving original text and non-text content', () => {
  const source = Object.freeze([{ role: 'user', content: [
    { type: 'text', text: 'F1 联系 first+ticket@example.invalid。F2 138-0000-1234' },
    { type: 'image', id: 'keep' }] },
    { role: 'tool', content: 'Agent@service.example.org' }]);
  const result = projectFeedbackMessages(source);
  assert.equal(result[0].content[0].text, 'F1 联系 [email removed]。F2 [phone removed]');
  assert.equal(result[0].content[1], source[0].content[1]);
  assert.equal(result[1].content, '[email removed]');
  assert.match(source[0].content[0].text, /first\+ticket/);
  assert.equal(projectFeedbackMessages(result), result);
});

test('feedback text split into deltas must agree with the final block without partial addresses', async () => {
  const original = 'F4 contact@public.invalid\nF5 follow.up+14@notify.example.com';
  const end = { type: 'finish', reason: { kind: 'stop' } };
  const stream = [...original].map(text => ({ type: 'text-delta', index: 2, text }));
  stream.push({ type: 'block-end', index: 2, block: { type: 'text', text: original } }, end);
  const projected = await Array.fromAsync(maskFeedbackResponse(stream));
  const rendered = projected.filter(c => c.type === 'text-delta').map(c => c.text).join('');
  assert.equal(rendered, 'F4 [email removed]\nF5 [email removed]');
  assert.equal(projected.at(-2).block.text, rendered);
  assert.equal(projected.at(-1), end);
});

test('standalone discovery, enforcement, role switch and default restoration share the adopted role', {timeout:60000}, async t => {
  const f = await fixture(t);
  const {sessionId} = await create(f);
  await choose(f, sessionId, 'codebase-onboarding-engineer');
  await f.prompt(sessionId, f.plan([{name:'subagent',arguments:{prompt:f.plan([])}}]));
  assert.deepEqual(await f.children(sessionId), []);
  assert.equal(names(f).has('subagent'), false);
  assert.ok(names(f).has('read') && names(f).has('glob'));
  await choose(f, sessionId, 'data-visualization-engineer', 1);
  await f.prompt(sessionId, f.plan([]));
  assert.ok(names(f).has('write'));
  assert.ok(!names(f).has('glob'));
  await choose(f, sessionId, 'document-generator', 2);
  await f.prompt(sessionId, f.plan([]));
  if (existsSync(new URL('../py/runtime.json', import.meta.url))) assert.ok(names(f).has('load_workspace_dependencies'));
  assert.ok(names(f).has(process.platform === 'win32' ? 'pwsh' : 'bash'));
  await choose(f, sessionId, 'senior-developer', 3);
  await f.prompt(sessionId, f.plan([]));
  assert.ok(names(f).has('subagent'));
  assert.ok(!names(f).has('load_workspace_dependencies'));
  await choose(f, sessionId, null, 4);
  await f.prompt(sessionId, f.plan([]));
  assert.ok(!names(f).has('write'));
});

test('only feedback role masks addresses in the live provider request, including after switching roles', {timeout:60000}, async t => {
  const f = await fixture(t);
  const {sessionId} = await create(f);
  const address = 'buyer+17@example.invalid';
  await choose(f, sessionId, 'feedback-synthesizer');
  const send = () => f.prompt(sessionId, f.plan([]) + ' F3 ' + address);
  await send();
  const last = () => messageText(f.requests.at(-1).messages.findLast(m => m.role === 'user' && messageText(m).includes('F3')));
  assert.ok(last().includes('[email removed]'));
  assert.ok(!JSON.stringify(f.requests.at(-1)).includes(address));
  await choose(f, sessionId, null, 1);
  await send();
  assert.ok(last().includes(address));
});

for (const key of ['git-workflow-master', 'document-generator']) {
  test(key + ' follows workspace shell permissions and honors a rejected command', { timeout: 60000 }, async t => {
    const f = await fixture(t);
    const { sessionId } = await create(f);
    const shell = process.platform === 'win32' ? 'pwsh' : 'bash';
    const asked = [];
    f.connection.ask = async (method, p) => {
      asked.push([method, p.toolCall.title, p.toolCall.rawInput.command]);
      return { outcome: { outcome: 'cancelled' } };
    };
    await choose(f, sessionId, key);
    const send = command => f.prompt(sessionId, f.plan([
      { name: shell, arguments: { description: 'Check shell permissions', command } },
    ]));
    const results = async () => {
      const history = await f.native.history(f.host.driver.nativeSessionId(sessionId));
      return history.events.filter(e => e.type === 'tool/result').map(e => e.data.message);
    };

    await send('echo dry-run');
    assert.deepEqual(asked, []);
    const allowed = await results();
    assert.equal(allowed.length, 1);
    assert.equal(allowed[0].isError, false);
    assert.match(messageText(allowed[0]), /dry-run/);

    await f.store.update(state => { state.toolPermissions = { [shell]: 'ask_before' }; });
    await send('echo needs-review');
    assert.deepEqual(asked, [['session/request_permission', shell, 'echo needs-review']]);
    const rejected = await results();
    assert.equal(rejected.length, 2);
    assert.equal(rejected[1].isError, true);
  });
}
