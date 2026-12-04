import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Compat } from '../compat.mjs';
import { followSubagentConversation, readSubagentConversation, subagentLifecycleUpdate } from '../subagent-conversations.mjs';
import { createConversationDriver } from '../conversation-driver.mjs';
import { openStore } from '../store.mjs';
import { DEFAULT_AGENT_PRESETS } from '../agent-presets.mjs';
import { saveAgentProfileInState, createAgentSelection, createAgentConfigurationSelection, bindAgentInput, agentProfileRequest } from '../agent-profiles.mjs';
import { saveAgentTeamBatch } from '../agent-teams.mjs';
import { teamAgentConfiguration, roleAgentConfiguration, agentConfigurationMembers } from '../agent-configurations.mjs';
import { bindAgentMember, createAgentMemberId } from '../agent-members.mjs';

const method = '_goose/unstable/subagent/conversation/get';
const event = (seq, type, data) => ({ seq, time: 1792060000000 + seq, type, data });
const user = (id, text, kind = 'user') => ({ id, role: 'user', source: { kind }, content: [{ type: 'text', text }] });
const assistant = (id, text) => ({ id, role: 'assistant', source: { kind: 'model', provider: 'private', replayState: { token: 'PRIVATE_REPLAY' } }, content: [{ type: 'text', text }] });

test('lifecycle captions address native activations, without creating a model-visible message or completion verdict', () => {
  const entry = { id: 'child', label: 'Code review', mode: 'continuable' };
  const start = subagentLifecycleUpdate('parent', { type: 'subagent_start', childSessionId: 'child', runId: 'first' }, entry);
  const end = subagentLifecycleUpdate('parent', { type: 'subagent_end', childSessionId: 'child', runId: 'first', stopReason: 'error' }, entry);
  assert.equal(start.sessionUpdate, 'session_info_update');
  assert.equal(end._meta.goose.subagentLifecycle.phase, 'end');
  assert.equal(end._meta.goose.subagentLifecycle.label, 'Code review');
  assert.notEqual(start._meta.goose.messageId, end._meta.goose.messageId);
  assert.equal(subagentLifecycleUpdate('parent', { type: 'subagent_end', childSessionId: 'foreign', runId: 'first' }, entry), undefined);
  const reused = subagentLifecycleUpdate('parent', { type: 'subagent_start', childSessionId: 'child', runId: 'second' }, entry);
  assert.notEqual(start._meta.goose.messageId, reused._meta.goose.messageId);
  assert.equal(start._meta.goose.subagentLifecycle.child_session_id, reused._meta.goose.subagentLifecycle.child_session_id);
  assert.equal(start.content, undefined);
});

function fixture(events = [], inheritedEventCount = 0) {
  const state = { sessions: [{ id: 'parent-product', nativeSessionId: 'parent-native', type: 'code_pro', updates: [] }] };
  const reads = [];
  let nativeParent = 'parent-native';
  const history = { meta: { id: 'child-native', origin: 'subagent', parentSession: nativeParent, model: { apiKey: 'PRIVATE_HEADER' } }, inheritedEventCount, events };
  const driver = {
    nativeSessionId(id) { assert.equal(id, 'parent-product'); return nativeParent; },
    async nativeHistory(id) { reads.push(id); return history; },
  };
  const store = {
    read: () => structuredClone(state),
    readSession: id => structuredClone(state.sessions.find(session => session.id === id)),
    update() { assert.fail('Viewing a child conversation must not write product state'); },
  };
  const compat = new Compat(store, driver);
  const params = { sessionId: 'parent-product', childSessionId: 'child-native' };
  return { state, reads, history, driver, params, compat, request: extra => compat.request(method, { ...params, ...extra }), rebind() { nativeParent = 'forked-parent'; } };
}

test('child file receipts use native human-input ids rather than compatibility message timestamps', async () => {
  const f = fixture([
    event(15, 'tool/call', { callId: 'first-write', name: 'write', arguments: '{"file_path":"a.py"}' }),
    event(25, 'tool/call', { callId: 'second-edit', name: 'edit', arguments: '{"file_path":"a.py"}' }),
  ]);
  const read = f.driver.nativeHistory;
  f.driver.nativeHistory = async id => id === 'parent-native' ? {
    meta: { id }, events: [
      event(10, 'agent/inbox/spliced', { inserted: [{ source: { kind: 'user', rpcId: 'first-human' } }] }),
      event(20, 'agent/inbox/spliced', { inserted: [{ source: { kind: 'user', rpcId: 'second-human' } }] }),
      event(21, 'user/message', { source: { kind: 'user', rpcId: 'second-human' } }),
    ],
  } : read(id);
  const page = await f.request();
  assert.deepEqual(page.events.map(item => item.data.parentUserMessageId), ['first-human', 'second-human']);
  const readOwner = f.driver.nativeHistory;
  f.driver.nativeHistory = async id => {
    const value = await readOwner(id);
    return id === 'parent-native' ? { ...value, meta: { id: 'foreign' } } : value;
  };
  assert.ok((await f.request()).events.every(item => item.data.parentUserMessageId === undefined));
  f.driver.nativeHistory = async id => {
    if (id === 'parent-native') throw new Error('Parent inspection temporarily unavailable');
    return read(id);
  };
  const withoutParent = await f.request();
  assert.equal(withoutParent.events.length, 2, 'Optional statistics must not block readable child tool records');
  assert.ok(withoutParent.events.every(item => item.data.parentUserMessageId === undefined));
  assert.equal(withoutParent.attributionUnavailable, true, 'A recoverable inspection gap must permit background backfill');
  f.driver.nativeHistory = readOwner;
  const recovered = await f.request();
  assert.equal(recovered.attributionUnavailable, undefined);
  assert.deepEqual(recovered.events.map(item => item.data.parentUserMessageId), ['first-human', 'second-human']);
});

test('Compat validates the product parent and exact native child ownership without activating any session', async () => {
  const f = fixture();
  assert.deepEqual(await f.request(), { ...f.params, throughSeq: -1, hasMore: false, events: [] });
  assert.deepEqual(f.reads, ['child-native']);
  await assert.rejects(f.request({ sessionId: 'missing-parent' }), /Session not found/);
  assert.equal(f.reads.length, 1, 'Unknown parents must fail before reading native history');
  for (const patch of [{ origin: undefined }, { parentSession: 'other-parent' }, { id: 'other-child' }]) {
    const original = { ...f.history.meta };
    Object.assign(f.history.meta, patch);
    await assert.rejects(f.request(), /does not belong/);
    f.history.meta = original;
  }
  const read = f.driver.nativeHistory;
  f.driver.nativeHistory = async id => { const value = await read(id); f.rebind(); return value; };
  await assert.rejects(f.request(), /changed during inspection/);
});

test('only public child-owned messages and actual terminal facts cross the bridge', async () => {
  const events = [
    event(0, 'user/message', user('inherited', 'PRIVATE_INHERITED')),
    event(1, 'assistant/message', { turn: 0, step: 0, message: assistant('inherited-answer', 'PRIVATE_PARENT') }),
    event(2, 'request/header', { headers: { Authorization: 'PRIVATE_REQUEST' }, system: 'PRIVATE_SYSTEM' }),
    event(3, 'user/message', { ...user('task', 'Inspect the module'), replayState: 'PRIVATE_USER_METADATA' }),
    event(4, 'user/message', user('injected', 'PRIVATE_AGENT_INSTRUCTIONS', 'agent-instructions')),
    event(5, 'turn/start', { turn: 1, request: 'PRIVATE_TURN' }),
    event(6, 'assistant/message', { turn: 1, step: 1, stream: 'PRIVATE_STREAM', message: {
      ...assistant('answer', 'Reading the file'),
      content: [{ type: 'reasoning', text: 'Checking file boundaries' }, { type: 'text', text: 'Reading the file', provider: 'PRIVATE_BLOCK' },
        { type: 'tool-call', id: 'read-1', name: 'read', arguments: '{"file_path":"example.mjs"}', replayState: 'PRIVATE_CALL' }],
    } }),
    event(7, 'tool/call', { turn: 1, step: 1, callId: 'read-1', name: 'read', arguments: '{"file_path":"example.mjs"}', config: 'PRIVATE_CONFIG' }),
    event(8, 'tool/result', { turn: 1, step: 1, meta: { token: 'PRIVATE_TOOL_META' }, message: {
      id: 'result-1', role: 'tool', source: { kind: 'tool', provider: 'PRIVATE_SOURCE' }, toolCallId: 'read-1', isError: true,
      content: [{ type: 'text', text: 'The file is absent' }],
    }, error: { name: 'FsError', code: 'ENOENT', reason: 'The file is absent', headers: 'PRIVATE_ERROR' } }),
    event(9, 'system/message', { content: 'PRIVATE_SYSTEM_MESSAGE' }),
    event(10, 'turn/end', { turn: 1, reason: { kind: 'aborted', provider: 'PRIVATE_TERMINAL' }, request: 'PRIVATE_END' }),
  ];
  const f = fixture(events, 2), before = JSON.stringify(f.history);
  const result = await f.request();
  assert.deepEqual(result.events.map(item => item.seq), [3, 5, 6, 7, 8, 10]);
  assert.equal(result.throughSeq, 10);
  assert.equal(result.hasMore, false);
  assert.deepEqual(result.events.find(item => item.type === 'assistant/message').data.message.content[0], { type: 'reasoning', text: 'Checking file boundaries' });
  assert.deepEqual(result.events.find(item => item.type === 'user/message').data, { id: 'task', role: 'user', content: [{ type: 'text', text: 'Inspect the module' }] });
  const call = result.events.find(item => item.type === 'tool/call').data;
  const response = result.events.find(item => item.type === 'tool/result').data;
  assert.equal(call.callId, response.message.toolCallId);
  assert.equal(response.message.isError, true);
  assert.equal(response.error.code, 'ENOENT');
  assert.deepEqual(result.events.at(-1).data, { reason: { kind: 'aborted' }, turn: 1 });
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_/);
  assert.equal(JSON.stringify(f.history), before, 'Projection must not mutate the native history');
});

test('request configuration projection is bounded, incremental and excludes inherited headers and private request fields', async () => {
  const header = config => ({ header: { config: { ...config, apiKey: 'PRIVATE_KEY', endpoint: 'PRIVATE_ENDPOINT',
    headers: { Authorization: 'PRIVATE_AUTH' } }, tools: ['PRIVATE_TOOLS'], adapterDefaults: 'PRIVATE_DEFAULTS' },
    replayState: 'PRIVATE_REPLAY', turn: 3, step: 4 });
  const f = fixture([
    event(0, 'request/header', header({ provider: 'PRIVATE_PARENT', model: 'PRIVATE_PARENT_MODEL' })),
    event(1, 'request/header', header({ provider: 'native-route', model: 'member-model', reasoningEffort: 'low' })),
    event(2, 'request/header', header({ provider: 'p'.repeat(300), model: 'm'.repeat(300), reasoningEffort: 'e'.repeat(100) })),
    event(3, 'request/header', header({ provider: 'native-route', model: 'new-model', reasoningEffort: { secret: 'PRIVATE_BAD_EFFORT' } })),
    event(4, 'request/header', header({ provider: 'native-route', model: null })),
    event(5, 'assistant/message', { message: assistant('reply', 'Existing conversation stays readable') }),
  ], 1);
  const page = await f.request();
  assert.deepEqual(page.events.map(item => item.seq), [1, 2, 3, 5]);
  assert.deepEqual(page.events[0].data, { config: { provider: 'native-route', model: 'member-model', reasoningEffort: 'low' } });
  assert.equal(page.events[1].data.config.provider.length, 256);
  assert.equal(page.events[1].data.config.model.length, 256);
  assert.equal(page.events[1].data.config.reasoningEffort.length, 64);
  assert.equal(page.events[1].truncated, true);
  assert.deepEqual(page.events[2].data, { config: { provider: 'native-route', model: 'new-model' } });
  assert.doesNotMatch(JSON.stringify(page), /PRIVATE_|completed|running/);
  assert.deepEqual((await f.request({ afterSeq: 2 })).events.map(item => item.seq), [3, 5]);
  assert.deepEqual(f.reads, ['child-native', 'child-native'], 'projection must reuse each already-required native read');
});

test('member source projection uses original adopted snapshots after library deletion without model or history side effects', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'codebuddy-member-source-view-'))), store = await openStore(root);
  t.after(async () => { assert.equal(dirname(root), await realpath(tmpdir())); assert.ok(basename(root).startsWith('codebuddy-member-source-view-')); await rm(root, { recursive: true, force: true }); });
  let fixed, inherited;
  await store.update(state => {
    const base = { ...DEFAULT_AGENT_PRESETS[0].profile, id: undefined, revision: undefined, name: 'Original public role' };
    fixed = saveAgentProfileInState(state, { ...base, inference: { model: { providerId: 'saved', modelId: 'same-model' } } });
    inherited = saveAgentProfileInState(state, { ...base, name: 'Original inherited role', inference: { model: null } });
  }, ['agentProfiles']);
  const cases = [], calls = [], bindingReads = [], inputReads = [];
  for (const [name, profile, overrides, expected] of [
    ['same-value position override', fixed, { name: 'Team member name', inference: { model: fixed.inference.model } }, 'slot'],
    ['position explicitly inherits', fixed, { inference: { model: null } }, 'caller'],
    ['adopted role model', fixed, {}, 'role'],
    ['adopted role inherits', inherited, {}, 'caller'],
    ['legacy saved member', fixed, null, 'role'],
  ]) {
    const sessionId = randomUUID(), nativeParent = randomUUID(), childId = createAgentMemberId(), inputId = randomUUID();
    let configuration;
    if (overrides === null) configuration = roleAgentConfiguration(profile);
    else {
      const { teams: [team] } = await saveAgentTeamBatch(store, { operationId: randomUUID(), teams: [{
        id: randomUUID(), revision: 0, name, avatar: profile.avatar,
        main: { id: 'main', role: { id: profile.id, revision: profile.revision } },
        members: [{ id: 'worker', role: { id: profile.id, revision: profile.revision }, overrides }],
      }] });
      configuration = teamAgentConfiguration(team);
    }
    await store.insertSession(() => ({ id: sessionId, nativeSessionId: nativeParent, cwd: root,
      agentSelection: overrides === null ? createAgentSelection(profile) : createAgentConfigurationSelection(configuration) }));
    await bindAgentInput(store, sessionId, inputId);
    await store.updateSession(sessionId, saved => {
      saved.agentInputs['unrelated-old-input'] = 'unrelated-configuration';
      const entries = saved.agentSelection.version === 1 ? saved.agentSelection.profiles : saved.agentSelection.configurations;
      entries['unrelated-configuration'] = {
        prompt: 'PRIVATE_UNRELATED_HISTORY'.repeat(1000), avatar: 'PRIVATE_UNRELATED_PNG'.repeat(1000),
      };
    });
    const member = agentConfigurationMembers(configuration)[0];
    await bindAgentMember(store, { childId, parentSessionId: nativeParent, inputId, toolCallId: randomUUID(), profile: member.profile,
      ...(overrides === null ? {} : { adoptionKey: configuration.key, sourceKey: configuration.sourceKey, slotId: member.id,
        sourceProfile: member.sourceProfile, memberRequest: { provider: 'native-route', model: 'actual-member-model' } }) });
    cases.push({ name, sessionId, nativeParent, childId, inputId, profile, configuration, member, expected });
  }
  await agentProfileRequest({ store }, 'save', { profile: { ...fixed, name: 'Latest renamed role', prompt: 'PRIVATE_LATEST_PROMPT' } });
  await agentProfileRequest({ store }, 'delete', { id: fixed.id });
  await agentProfileRequest({ store }, 'delete', { id: inherited.id });
  const before = store.read();
  const driver = createConversationDriver({
    async listSubagentChildren(id) { calls.push(['catalog', id]); return cases.filter(item => item.nativeParent === id).map(item => ({ id: item.childId, createdAt: 1, mode: 'continuable', label: item.name })); },
    async history(id) { calls.push(['history', id]); const item = cases.find(item => item.childId === id); assert.ok(item);
      return { meta: { id, origin: 'subagent', parentSession: item.nativeParent }, inheritedEventCount: 0,
        events: [event(0, 'request/header', { header: { config: { provider: 'native-route', model: 'actual-member-model' } } })] }; },
    prompt() { assert.fail('Displaying member source must not run a model'); },
  }, {
    read(keys, options) { assert.ok(!keys.includes('agentProfiles') && !keys.includes('agentMembers'), 'source display must not clone the member bucket or consult the latest role library'); return store.read(keys, options); },
    readAgentMember(id) { bindingReads.push(id); return store.readAgentMember(id); },
    readSessionAgentInput(id, inputId) { inputReads.push([id, inputId]); return store.readSessionAgentInput(id, inputId); },
    readSession(id, options) { assert.ok(options.fields?.every(field => ['id', 'nativeSessionId'].includes(field)), 'source display must not clone the session configuration or input maps'); return store.readSession(id, options); },
  });
  const read = item => readSubagentConversation({ id: item.sessionId }, { childSessionId: item.childId, ancestorSessionIds: [] }, driver);
  for (const item of cases) {
    const page = await read(item);
    assert.deepEqual(page.memberSource, { profileId: item.profile.id, profileRevision: item.profile.revision,
      profileName: item.profile.name, memberName: item.member.profile.name, modelSource: item.expected,
      ...(item.configuration.kind === 'team' ? { sourceKey: item.configuration.sourceKey, slotId: 'worker' } : {}) }, item.name);
    assert.equal(page.events[0].data.config.model, 'actual-member-model');
    assert.doesNotMatch(JSON.stringify(page), /PRIVATE_|prompt|adoptionKey|memberRequest/);
  }
  assert.deepEqual(calls, cases.flatMap(item => [['catalog', item.nativeParent], ['history', item.childId]]));
  assert.deepEqual(bindingReads, cases.map(item => item.childId), 'each source projection point-reads only its own binding');
  assert.deepEqual(inputReads, cases.map(item => [item.sessionId, item.inputId]), 'each source projection point-reads only its original input and definition');
  assert.deepEqual(store.read(), before, 'read projection must not write a product state or revive a deleted source');
  const original = cases[0];
  const legacyStoreDriver = createConversationDriver({}, { read: keys => store.read(keys), readSession: (id, options) => store.readSession(id, options) });
  assert.equal(legacyStoreDriver.subagentMemberSource(original.sessionId, original.childId, original.nativeParent).modelSource, 'slot',
    'old read-only Store embeddings retain their compatibility path');
  await store.updateSession(original.sessionId, saved => {
    saved.agentSelection.configurations['wrong-original-key'] = saved.agentSelection.configurations[saved.agentInputs[original.inputId]];
    saved.agentInputs[original.inputId] = 'wrong-original-key';
  });
  assert.equal((await read(original)).memberSource.modelSource, 'unknown', 'a valid definition under a mismatched original key is not a trusted adoption');
  await store.updateSession(original.sessionId, saved => { delete saved.agentInputs[original.inputId]; });
  assert.equal((await read(original)).memberSource.modelSource, 'unknown', 'missing original input cannot be replaced by current configuration');
  await store.update(state => { state.agentMembers[original.childId].parentSessionId = randomUUID(); }, ['agentMembers']);
  assert.equal((await read(original)).memberSource, undefined, 'a binding for another native parent cannot provide attribution');
  await store.update(state => { state.agentMembers[original.childId] = { version: 99 }; }, ['agentMembers']);
  assert.equal((await read(original)).memberSource, undefined, 'malformed optional binding cannot hide readable history');
  await store.update(state => { delete state.agentMembers[original.childId]; }, ['agentMembers']);
  assert.equal((await read(original)).memberSource, undefined);
});

test('optional member attribution is never read before mandatory native ownership and history validation', async () => {
  const f = fixture();
  f.driver.subagentMemberSource = () => assert.fail('Unverified native history cannot request optional member attribution');
  f.history.meta.parentSession = 'another-parent';
  await assert.rejects(f.request(), /does not belong/);
  const failure = new Error('Native history could not be read');
  f.driver.nativeHistory = async () => { throw failure; };
  await assert.rejects(f.request(), error => error === failure);
});

test('preserves native file display receipts without exposing opaque metadata or clipping executable arguments', async () => {
  const args = JSON.stringify({ file_path: 'review.py', content: 'x'.repeat(20_000) });
  const f = fixture([
    event(0, 'tool/call', { turn: 1, step: 1, callId: 'write', name: 'write', arguments: args }),
    event(1, 'tool/result', { turn: 1, step: 1, message: { id: 'receipt', role: 'tool', toolCallId: 'write', isError: false,
      content: [{ type: 'text', text: 'Saved' }] }, meta: { path: 'review.py', operation: 'create',
      diffs: [{ path: 'review.py', oldText: 'old\n', newText: 'new\n', token: 'PRIVATE_DIFF' }], token: 'PRIVATE_META' } }),
  ]);
  const result = await f.request();
  assert.equal(result.events[0].data.arguments, args);
  assert.deepEqual(result.events[1].data.fileResult, { path: 'review.py', operation: 'create', diffs: [{ oldText: 'old\n', newText: 'new\n' }] });
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_/);
  f.history.events[1].data.meta.diffs[0].newText = 'x'.repeat(100_000);
  const complete = await f.request();
  assert.equal(complete.events[1].data.fileResult.diffs[0].newText, 'x'.repeat(100_000));
  assert.equal(complete.events[1].truncated, undefined);
});

test('cursor batches are bounded, repeatable and advance over nonpublic events without replaying them', async () => {
  const events = Array.from({ length: 720 }, (_, seq) => seq < 550
    ? event(seq, 'request/context', { apiKey: 'PRIVATE_CONTEXT' })
    : event(seq, 'assistant/message', { turn: 1, step: seq, message: assistant(`message-${seq}`, `visible ${seq}`) }));
  const f = fixture(events);
  const first = await f.request();
  assert.equal(first.events.length, 0);
  assert.equal(first.hasMore, true);
  assert.ok(first.throughSeq < 550);
  assert.deepEqual(await f.request(), first);
  const all = [];
  let current = first, previous = -1;
  while (current.hasMore) {
    assert.ok(current.throughSeq > previous);
    previous = current.throughSeq;
    current = await f.request({ afterSeq: current.throughSeq });
    assert.ok(current.events.length <= 100);
    assert.ok(Buffer.byteLength(JSON.stringify(current)) <= 256 * 1024);
    all.push(...current.events);
  }
  assert.deepEqual(all.map(item => item.seq), Array.from({ length: 170 }, (_, index) => 550 + index));
  assert.deepEqual(await f.request({ afterSeq: current.throughSeq }), { ...f.params, throughSeq: 719, hasMore: false, events: [] });
  await assert.rejects(f.request({ afterSeq: 720 }), /ahead/);
  for (const afterSeq of [-2, 0.5, '1', NaN, null]) await assert.rejects(f.request({ afterSeq }), /afterSeq/);
});

test('an oversized native message stays complete while pagination still advances one event at a time', async () => {
  const f = fixture(Array.from({ length: 2 }, (_, seq) => event(seq, 'assistant/message', { turn: 1, step: seq, message: {
    ...assistant(`large-${seq}`, ''), content: Array.from({ length: 80 }, () => ({ type: 'text', text: 'large result '.repeat(6000) })),
  } })));
  const result = await f.request();
  assert.equal(result.hasMore, true);
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0].truncated, undefined);
  assert.equal(result.events[0].data.message.content.length, 80);
  assert.equal(result.events[0].data.message.content[0].text, 'large result '.repeat(6000));
  const next = await f.request({ afterSeq: result.throughSeq });
  assert.equal(next.hasMore, false);
  assert.equal(next.events[0].seq, 1);
  assert.equal(next.events[0].data.message.content[79].text, 'large result '.repeat(6000));
});

test('terminal errors and interrupted committed text remain observable while opaque metadata stays private', async () => {
  const f = fixture([
    event(0, 'assistant/message', { turn: 1, step: 1, interrupted: true, message: assistant('partial', 'Completed the first read') }),
    event(1, 'turn/end', { turn: 1, reason: { kind: 'error', error: { message: 'Connection closed', code: 'TRANSPORT', headers: 'PRIVATE_HEADERS' } } }),
  ]);
  const result = await f.request();
  assert.equal(result.events[0].data.interrupted, true);
  assert.deepEqual(result.events[1].data.reason, { kind: 'error', error: { code: 'TRANSPORT', message: 'Connection closed' } });
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_/);
  f.history.inheritedEventCount = undefined;
  await assert.rejects(f.request(), /boundary/);
});

test('safe attachment descriptions omit file paths, bearer URLs and unrecognized content blocks', async () => {
  const f = fixture([event(0, 'user/message', {
    ...user('attachment-task', ''), content: [
      { type: 'image', attachment: { attachmentId: 'image-1', mediaType: 'image/png', bytes: 10, width: 2, height: 3, name: 'view.png', path: 'PRIVATE_PATH', url: 'PRIVATE_URL' } },
      { type: 'file', attachment: { attachmentId: 'file-1', bytes: 5, name: 'notes.txt', request: 'PRIVATE_ATTACHMENT_REQUEST' } },
      { type: 'tool-addition', tool: { token: 'PRIVATE_TOOL_SCHEMA' } },
    ],
  })]);
  const result = await readSubagentConversation(f.state.sessions[0], f.params, f.driver);
  assert.equal(result.events[0].data.content.length, 2);
  assert.equal(result.events[0].data.content[0].attachment.mediaType, 'image/png');
  assert.equal(result.events[0].data.content[1].attachment.name, 'notes.txt');
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_/);
});

function catalogFixture() {
  const state = { sessions: [{ id: 'parent-product', nativeSessionId: 'parent-native', type: 'code_pro', updates: [] }] };
  const calls = [];
  const histories = new Map([
    ['child-native', { meta: { id: 'child-native', origin: 'subagent', parentSession: 'parent-native' }, inheritedEventCount: 0, events: [] }],
    ['grandchild', { meta: { id: 'grandchild', origin: 'subagent', parentSession: 'child-native', token: 'PRIVATE_HEADER' }, inheritedEventCount: 1, events: [
      event(0, 'assistant/message', { message: assistant('inherited', 'PRIVATE_INHERITED') }),
      event(1, 'user/message', user('task', 'Read the nested child')),
      event(2, 'turn/end', { turn: 1, reason: { kind: 'completed' } }),
    ] }],
  ]);
  const catalogs = new Map([
    ['parent-native', [
      { id: 'child-native', createdAt: 1792060000000, mode: 'continuable', label: 'Inspect module', provider: 'PRIVATE_PROVIDER', request: 'PRIVATE_REQUEST' },
      { id: 'external-child', createdAt: 1792060000001, mode: 'external', label: 'External task' },
      { id: 'old-child', createdAt: 1792060000002, mode: 'one-shot' },
      { id: 'unknown-child', createdAt: 1792060000003, mode: 'unknown' },
    ]],
    ['child-native', [{ id: 'grandchild', createdAt: 1792060000004, mode: 'continuable', label: 'Nested review' }]],
  ]);
  const rawDriver = {
    async history(id) {
      calls.push(['history', id]);
      const value = histories.get(id);
      if (!value) throw new Error('Native child history is unavailable');
      return value;
    },
    async listSubagentChildren(id, signal) {
      calls.push(['catalog', id]);
      assert.equal(signal, undefined);
      if (!catalogs.has(id)) throw new Error('Native catalog is unavailable');
      return catalogs.get(id);
    },
  };
  const store = {
    read: () => structuredClone(state),
    readSession: id => structuredClone(state.sessions.find(session => session.id === id)),
    update() { assert.fail('Catalog inspection must not write product state'); },
  };
  const driver = createConversationDriver(rawDriver, store), compat = new Compat(store, driver);
  return {
    state, calls, histories, catalogs, rawDriver, driver,
    catalog: extra => compat.request('_goose/unstable/subagent/catalog/list', { sessionId: 'parent-product', ...extra }),
    conversation: extra => compat.request(method, { sessionId: 'parent-product', childSessionId: 'grandchild', ...extra }),
  };
}

test('native following shares the bounded request configuration projection without inheriting parent headers', async () => {
  const f = catalogFixture(), controller = new AbortController(), updates = [];
  const history = f.histories.get('child-native');
  const header = (seq, model) => event(seq, 'request/header', { header: { config: {
    provider: 'native-route', model, reasoningEffort: 'none', baseUrl: 'PRIVATE_URL', headers: 'PRIVATE_AUTH',
  }, replayState: 'PRIVATE_REPLAY' } });
  history.inheritedEventCount = 1;
  history.events = [header(0, 'PRIVATE_PARENT_MODEL'), header(1, 'child-model')];
  f.rawDriver.followSubagent = async function* () {
    yield { type: 'snapshot', header: history.meta, records: history.events.map(event => ({ type: 'event', event })) };
    yield { type: 'event', event: header(2, 'next-child-model') };
  };
  await followSubagentConversation(f.state.sessions[0], { childSessionId: 'child-native', ancestorSessionIds: [] }, f.driver, controller.signal, value => updates.push(value));
  assert.deepEqual(updates.flatMap(update => update.events ?? []).map(item => [item.seq, item.data]), [
    [1, { config: { provider: 'native-route', model: 'child-model', reasoningEffort: 'none' } }],
    [2, { config: { provider: 'native-route', model: 'next-child-model', reasoningEffort: 'none' } }],
  ]);
  assert.doesNotMatch(JSON.stringify(updates), /PRIVATE_/);
  assert.deepEqual(f.calls, [['catalog', 'parent-native'], ['history', 'child-native']]);
});

test('native following exposes full delegation, reasoning and live text without leaking provider state or acquiring execution', async () => {
  const f = catalogFixture(), controller = new AbortController(), updates = [];
  const history = f.histories.get('child-native');
  history.events = [event(0, 'user/message', user('task', 'Review A/B、中文 🙂')), event(1, 'assistant/message', {
    turn: 1, step: 1, message: { ...assistant('answer', ''), content: [{ type: 'reasoning', text: 'Inspect the boundary' }, { type: 'text', text: 'x'.repeat(12_000) }] },
  })];
  f.rawDriver.followSubagent = async function* (address, signal) {
    assert.deepEqual(address, { parentSessionId: 'parent-native', childSessionId: 'child-native', mode: 'unknown' });
    assert.equal(signal, controller.signal);
    yield { type: 'snapshot', header: history.meta, records: history.events.map(event => ({ type: 'event', event })), assistantStream: { activeAttempt: {
      attemptId: 'attempt', turn: 1, step: 2, chunks: [{ type: 'reasoning-delta', text: 'Thinking' }, { type: 'finish', replayState: 'PRIVATE_STATE' }],
    } } };
    yield { type: 'assistant-stream', frame: { type: 'chunk', attemptId: 'attempt', chunk: { type: 'text-delta', text: 'Live reply' } } };
    yield { type: 'assistant-stream', frame: { type: 'chunk', attemptId: 'attempt', chunk: { type: 'tool-call-delta', argumentsDelta: 'PRIVATE_ARGUMENTS' } } };
    yield { type: 'assistant-stream', frame: { type: 'chunk', attemptId: 'attempt', chunk: { type: 'tool-call-delta', index: 0, id: 'draft', name: 'write', argumentsDelta: '{"file_path":"draft.js","content":"PRIVATE_CONTENT' } } };
  };
  await followSubagentConversation(f.state.sessions[0], { childSessionId: 'child-native', ancestorSessionIds: [] }, f.driver, controller.signal, value => updates.push(value));
  assert.deepEqual(updates.map(item => item.type), ['reset', 'ready', 'stream', 'stream', 'stream']);
  assert.equal(updates[1].events[0].data.content[0].text, 'Review A/B、中文 🙂');
  assert.equal(updates[1].events[1].data.message.content[1].text.length, 12_000);
  assert.deepEqual(updates[1].active.chunks, [{ type: 'reasoning-delta', text: 'Thinking' }]);
  assert.equal(updates[2].frame.chunk.text, 'Live reply');
  assert.deepEqual(updates[3].frame.chunk, { type: 'tool-call-delta', text: '' });
  assert.deepEqual(updates[4].frame.chunk.preview, { id: 'draft', name: 'write', path: 'draft.js', kilobytes: 1 });
  assert.doesNotMatch(JSON.stringify(updates), /PRIVATE_/);
  assert.equal(f.state.sessions[0].updates.length, 0);
  f.catalogs.set('parent-native', []);
  await assert.rejects(followSubagentConversation(f.state.sessions[0], { childSessionId: 'child-native' }, f.driver, controller.signal, () => assert.fail()), /catalog/);
});

test('following stops publishing after cancellation or root rebinding and never sends a stop to the child', async () => {
  for (const reason of ['abort', 'rebind']) {
    const f = catalogFixture(), controller = new AbortController(), updates = [];
    f.rawDriver.followSubagent = async function* () {
      yield { type: 'snapshot', header: f.histories.get('child-native').meta, records: [] };
      if (reason === 'abort') controller.abort();
      else f.state.sessions[0].nativeSessionId = 'new-root';
      yield { type: 'event', event: event(0, 'user/message', user('late', 'STALE')) };
    };
    await assert.rejects(followSubagentConversation(f.state.sessions[0], { childSessionId: 'child-native' }, f.driver, controller.signal, value => updates.push(value)), reason === 'abort' ? /abort/i : /changed during inspection/);
    assert.deepEqual(updates.map(item => item.type), ['reset', 'ready']);
  }
});

test('unfollow and transport disconnect abort only that connection observer, never child execution', async () => {
  const f = fixture(), signals = [], frames = [];
  f.driver.listSubagentChildren = async () => [{ id: 'child-native', mode: 'continuable', label: 'Review', createdAt: 1 }];
  f.driver.followSubagent = async function* (_address, signal) {
    signals.push(signal);
    yield { type: 'snapshot', header: f.history.meta, records: [] };
    if (!signal.aborted) await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
  };
  f.driver.cancel = () => assert.fail('Viewing must not cancel child execution');
  const a = { notify: (_method, value) => frames.push(value) }, b = { notify: (_method, value) => frames.push(value) };
  const params = { ...f.params, subscriptionId: 'same-id', ancestorSessionIds: [] };
  await f.compat.request('_goose/unstable/subagent/conversation/follow', params, a);
  await f.compat.request('_goose/unstable/subagent/conversation/follow', params, b);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(signals.length, 2);
  assert.equal(frames.length, 4);
  await f.compat.request('_goose/unstable/subagent/conversation/unfollow', params, a);
  assert.equal(signals[0].aborted, true);
  assert.equal(signals[1].aborted, false);
  f.compat.disconnect(b);
  assert.equal(signals[1].aborted, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(frames.length, 4, 'No late publication after observer teardown');
});

test('catalog reads native membership in order through the product mapping and exposes only public fields', async () => {
  const f = catalogFixture(), before = JSON.stringify([...f.catalogs]);
  const root = await f.catalog();
  assert.deepEqual(root, {
    sessionId: 'parent-product', ancestorSessionIds: [], children: [
      { id: 'child-native', createdAt: 1792060000000, mode: 'continuable', label: 'Inspect module' },
      { id: 'external-child', createdAt: 1792060000001, mode: 'external', label: 'External task' },
      { id: 'old-child', createdAt: 1792060000002, mode: 'one-shot' },
      { id: 'unknown-child', createdAt: 1792060000003, mode: 'unknown' },
    ],
  });
  assert.deepEqual(f.calls, [['catalog', 'parent-native']]);
  assert.deepEqual(await f.catalog(), root, 'Repeated viewing must preserve the same catalog');
  assert.doesNotMatch(JSON.stringify(root), /PRIVATE_|running|activity/);
  assert.equal(JSON.stringify([...f.catalogs]), before);
  await assert.rejects(f.catalog({ sessionId: 'missing' }), /Session not found/);
  f.catalogs.set('parent-native', []);
  assert.deepEqual((await f.catalog()).children, [], 'A successful empty native catalog stays empty');
});

test('nested catalog and conversation reads validate every direct-parent edge without activation', async () => {
  const f = catalogFixture(), path = ['child-native'];
  const nested = await f.catalog({ ancestorSessionIds: path });
  assert.deepEqual(nested, { sessionId: 'parent-product', ancestorSessionIds: path, children: [
    { id: 'grandchild', createdAt: 1792060000004, mode: 'continuable', label: 'Nested review' },
  ] });
  assert.deepEqual(f.calls, [['catalog', 'parent-native'], ['history', 'child-native'], ['catalog', 'child-native']]);
  f.calls.length = 0;
  const page = await f.conversation({ ancestorSessionIds: path });
  assert.deepEqual(f.calls, [['catalog', 'parent-native'], ['history', 'child-native'], ['catalog', 'child-native'], ['history', 'grandchild']]);
  assert.deepEqual(page.ancestorSessionIds, path);
  assert.deepEqual(page.events.map(item => item.seq), [1, 2]);
  assert.deepEqual(page.events.at(-1).data.reason, { kind: 'completed' });
  assert.doesNotMatch(JSON.stringify(page), /PRIVATE_/);
  assert.deepEqual(await f.conversation({ ancestorSessionIds: path, afterSeq: 2 }), {
    sessionId: 'parent-product', childSessionId: 'grandchild', ancestorSessionIds: path,
    throughSeq: 2, hasMore: false, events: [],
  });
  await assert.rejects(f.conversation(), /does not belong/, 'A grandchild is never accepted as a direct child');
  const direct = await f.conversation({ childSessionId: 'child-native' });
  assert.equal(Object.hasOwn(direct, 'ancestorSessionIds'), false, 'Legacy direct responses retain their shape');
  assert.deepEqual((await f.conversation({ childSessionId: 'child-native', ancestorSessionIds: [] })).ancestorSessionIds, []);
});

test('unrelated, forged, skipped and cyclic descendant paths fail before exposing a catalog or transcript', async () => {
  const f = catalogFixture();
  for (const patch of [{ id: 'forged' }, { origin: undefined }, { parentSession: 'unrelated' }]) {
    const original = { ...f.histories.get('child-native').meta };
    Object.assign(f.histories.get('child-native').meta, patch);
    f.calls.length = 0;
    await assert.rejects(f.catalog({ ancestorSessionIds: ['child-native'] }), /does not belong/);
    await assert.rejects(f.conversation({ ancestorSessionIds: ['child-native'] }), /does not belong/);
    assert.ok(f.calls.every(([kind, id]) => (kind === 'history' && id === 'child-native') || (kind === 'catalog' && id === 'parent-native')));
    f.histories.get('child-native').meta = original;
  }
  await assert.rejects(f.catalog({ ancestorSessionIds: ['grandchild'] }), /does not belong/);
  await assert.rejects(f.conversation({ ancestorSessionIds: ['grandchild', 'child-native'] }), /does not belong/);
  for (const path of [['child-native', 'child-native'], ['parent-native'], ['parent-product']]) {
    f.calls.length = 0;
    await assert.rejects(f.catalog({ ancestorSessionIds: path }), /cycle/);
    assert.deepEqual(f.calls, []);
  }
  await assert.rejects(f.conversation({ ancestorSessionIds: ['child-native'], childSessionId: 'child-native' }), /cycle/);
  for (const childSessionId of ['parent-native', 'parent-product'])
    await assert.rejects(f.conversation({ childSessionId }), /cycle/);
});

test('ancestor input limits and unavailable native catalog data fail explicitly without fabricated empty results', async () => {
  const f = catalogFixture();
  for (const path of [null, 'child-native', {}, [null], [''], ['x'.repeat(257)], Array.from({ length: 33 }, (_, i) => `child-${i}`)]) {
    f.calls.length = 0;
    await assert.rejects(f.catalog({ ancestorSessionIds: path }));
    await assert.rejects(f.conversation({ ancestorSessionIds: path }));
    assert.deepEqual(f.calls, []);
  }
  await assert.rejects(f.catalog({ ancestorSessionIds: ['external-child'] }), /catalog mode/);
  await assert.rejects(f.conversation({ childSessionId: 'external-child' }), /history is unavailable/);
  await assert.rejects(f.conversation({ childSessionId: 'external-child', ancestorSessionIds: [] }), /catalog mode/);
  const original = f.catalogs.get('parent-native');
  for (const entries of [undefined, [{ id: 'bad', mode: 'continuable', createdAt: 1 }],
    [{ id: 'bad', mode: 'future-mode', createdAt: 1 }], [{ id: 'bad', mode: 'one-shot', createdAt: -1 }]]) {
    f.catalogs.set('parent-native', entries);
    await assert.rejects(f.catalog(), /catalog.*unavailable/);
  }
  f.catalogs.set('parent-native', original);
  f.rawDriver.listSubagentChildren = async () => { throw new Error('Native catalog read failed'); };
  await assert.rejects(f.catalog(), /Native catalog read failed/);
});

test('rebinding the product root during an ancestor or catalog read rejects stale results', async () => {
  const ancestor = catalogFixture(), read = ancestor.rawDriver.history;
  ancestor.rawDriver.history = async id => {
    const value = await read(id);
    ancestor.state.sessions[0].nativeSessionId = 'new-parent';
    return value;
  };
  await assert.rejects(ancestor.catalog({ ancestorSessionIds: ['child-native'] }), /changed during inspection/);
  assert.deepEqual(ancestor.calls, [['catalog', 'parent-native'], ['history', 'child-native']]);

  const catalog = catalogFixture(), list = catalog.rawDriver.listSubagentChildren;
  catalog.rawDriver.listSubagentChildren = async (...args) => {
    const value = await list(...args);
    catalog.state.sessions[0].nativeSessionId = 'new-parent';
    return value;
  };
  await assert.rejects(catalog.catalog(), /changed during inspection/);

  const transcript = catalogFixture(), history = transcript.rawDriver.history;
  transcript.rawDriver.history = async id => {
    const value = await history(id);
    if (id === 'grandchild') transcript.state.sessions[0].nativeSessionId = 'new-parent';
    return value;
  };
  await assert.rejects(transcript.conversation({ ancestorSessionIds: ['child-native'] }), /changed during inspection/);
});

test('explicit paths honor native catalog membership even when metadata exists or was inherited from a fork', async () => {
  const f = catalogFixture();
  f.catalogs.set('parent-native', []);
  await assert.rejects(f.catalog({ ancestorSessionIds: ['child-native'] }), /conversation catalog/);
  assert.deepEqual(f.calls, [['catalog', 'parent-native']], 'Excluded fork membership never triggers a child read');
  await assert.rejects(f.conversation({ childSessionId: 'child-native', ancestorSessionIds: [] }), /conversation catalog/);
  assert.equal((await f.conversation({ childSessionId: 'child-native' })).childSessionId, 'child-native', 'Omitted paths keep the original direct metadata contract');

  const nested = catalogFixture();
  nested.catalogs.set('child-native', []);
  await assert.rejects(nested.conversation({ ancestorSessionIds: ['child-native'] }), /conversation catalog/);
  assert.ok(!nested.calls.some(([kind, id]) => kind === 'history' && id === 'grandchild'));
  for (const mode of ['external', 'unknown']) {
    const blocked = catalogFixture();
    blocked.catalogs.get('parent-native')[0].mode = mode;
    await assert.rejects(blocked.catalog({ ancestorSessionIds: ['child-native'] }), /catalog mode/);
    await assert.rejects(blocked.conversation({ childSessionId: 'child-native', ancestorSessionIds: [] }), /catalog mode/);
    assert.ok(blocked.calls.every(([kind]) => kind === 'catalog'), 'Nonlocal or unknown modes cannot be crossed through valid-looking metadata');
  }
  const historical = catalogFixture();
  historical.catalogs.get('parent-native')[0].mode = 'one-shot';
  assert.equal((await historical.catalog({ ancestorSessionIds: ['child-native'] })).children[0].id, 'grandchild');
});

test('native child browsing never follows product aliases with the same id as a native address', async () => {
  const f = catalogFixture();
  f.state.sessions.push(
    { id: 'parent-native', nativeSessionId: 'unrelated-root' },
    { id: 'child-native', nativeSessionId: 'unrelated-child' },
    { id: 'grandchild', nativeSessionId: 'unrelated-grandchild' },
  );
  assert.equal((await f.catalog()).children[0].id, 'child-native');
  assert.equal((await f.catalog({ ancestorSessionIds: ['child-native'] })).children[0].id, 'grandchild');
  const page = await f.conversation({ ancestorSessionIds: ['child-native'] });
  assert.equal(page.childSessionId, 'grandchild');
  assert.deepEqual(page.events.map(item => item.seq), [1, 2]);
  assert.ok(f.calls.every(([, id]) => !id.startsWith('unrelated-')));
  await assert.rejects(f.driver.history('child-native'), /history is unavailable/, 'Existing product history still honors its product alias');
  assert.deepEqual(f.calls.at(-1), ['history', 'unrelated-child']);
});
