import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, open, readFile, rename, readdir, rm, writeFile, stat } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../store.mjs';
import { publicFailure } from '../error-presentation.mjs';

test('desktop cold open keeps large legacy transcripts intact through migration, updates and failed writes', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'cbd-inline-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'state.json');
  const { default: defaultModel } = await import('./fixtures/legacy-models.json', { with: { type: 'json' } });
  const original = (await openStore(dir, { defaultModel })).read();
  const saved = { ...original.providers[0], id: 'custom_user_model' };
  original.providers.push(saved);
  const updates = [{ text: '中文🙂'.repeat(170000) }, { text: JSON.stringify({ sessions: ['}{', '],', '"'] }) }];
  original.sessions.push({ id: 'one', title: '一', updates }, { id: 'two', updates: [{ text: 'ok' }] });
  await writeFile(file, JSON.stringify(original));
  const blocked = async () => { throw new Error('fixture replace rejected'); };
  await assert.rejects(openStore(dir, { desktopBoot: true, replaceFile: blocked }), /fixture replace rejected/);
  assert.deepEqual(JSON.parse(await readFile(file)), original);
  const store = await openStore(dir, { desktopBoot: true });
  assert.deepEqual(store.read(['providers']).providers, [saved]);
  assert.deepEqual(store.read(['sessions'], { sessionFields: ['id'] }).sessions, [{ id: 'one' }, { id: 'two' }]);
  await store.updateSession('two', s => { s.title = 'changed'; }, { omitUpdates: true });
  const first = store.readSession('one');
  first.updates[0].text = 'not persisted';
  assert.deepEqual(store.readSession('one').updates, updates);
  await store.updateSession('one', s => { s.title = 'new'; }, { omitUpdates: true });
  const next = await openStore(dir);
  assert.deepEqual(next.readSession('one'), { id: 'one', title: 'new', updates });
  assert.equal(next.readSession('two').title, 'changed');
  assert.deepEqual(next.read(['providers']).providers, [saved]);
  const raw = await readFile(file, 'utf8');
  await writeFile(file, raw.replace('"text":"ok"', '"text":oops'));
  await assert.rejects(openStore(dir, { desktopBoot: true }), SyntaxError);
});

test('nested session arrays do not replace top-level sessions on large profile writes', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'cbd-nested-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const state = { version: 1, other: { sessions: [{ id: 'nested' }] },
    sessions: [{ id: 'real', updates: [{ data: 'x'.repeat(1100000) }] }] };
  const file = path.join(dir, 'state.json');
  await writeFile(file, JSON.stringify(state));
  const store = await openStore(dir, { desktopBoot: true });
  await store.updateSession('real', s => { s.title = 'preserved'; });
  state.sessions[0].title = 'preserved';
  assert.deepEqual(JSON.parse(await readFile(file)), state);
});

test('opt-in history split preserves legacy data, atomic publication, recovery and rollback', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'cbd-history-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'state.json');
  const legacy = await openStore(dir);
  const updates = [{ text: '中文🙂'.repeat(160000) }];
  await legacy.update(s => { s.sessions.push({ id: 'a', updates }, { id: 'b', updates: [] }); });
  const before = JSON.parse(await readFile(file));
  assert.equal(before.version, 1);
  let fail = true;
  const candidate = await openStore(dir, { splitHistory: true, desktopBoot: true, replaceFile: async (...args) => {
    if (fail) throw new Error('injected publication failure');
    await rename(...args);
  } });
  await assert.rejects(candidate.update(() => {}, ['revision']), /publication failure/);
  assert.deepEqual(JSON.parse(await readFile(file)), before);
  assert.deepEqual(await readdir(path.join(dir, 'session-history')), [], 'a failed desktop publication must retire its new chunks');
  fail = false;
  await candidate.update(() => {}, ['revision']);
  assert.ok((await stat(file)).size < 4096);
  const restarted = await openStore(dir);
  assert.deepEqual(restarted.read(), before);
  await assert.rejects(restarted.updateSession('a', s => { s.updates = []; }, { omitUpdates: true }), /cannot change history/);
  assert.deepEqual(restarted.read(), before);
  const parts = path.join(dir, 'session-history');
  const first = (await readdir(parts))[0];
  const chunk = path.join(parts, first);
  const bytes = await readFile(chunk);
  await rename(chunk, chunk + '.missing');
  await assert.rejects(openStore(dir), /ENOENT/);
  await writeFile(chunk, 'bad data');
  await assert.rejects(openStore(dir), /checksum/);
  await writeFile(chunk, bytes);
  fail = true;
  const priorParts = (await readdir(parts)).sort();
  await assert.rejects(candidate.updateSession('a', s => { s.updates.push({ text: 'lost' }); }), /publication failure/);
  assert.deepEqual((await readdir(parts)).sort(), priorParts);
  assert.deepEqual((await openStore(dir)).read(), before);
  const store = await openStore(dir);
  await store.updateSession('a', s => { s.updates.push({ text: 'delivered' }); });
  await store.update(s => { s.codeproRuns = [{ id: 'one' }]; }, ['codeproRuns']);
  const rollback = await openStore(dir, { splitHistory: false });
  await rollback.update(() => {}, ['revision']);
  before.sessions[0].updates.push({ text: 'delivered' });
  before.codeproRuns = [{ id: 'one' }];
  assert.deepEqual(JSON.parse(await readFile(file)), before);
});

test('large desktop histories keep the original backup and inline state if conversion cannot publish', { timeout: 45000 }, async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'cbd-large-desktop-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'state.json');
  const backup = path.join(dir, 'state.before-history-v2.json.bak');
  const legacy = await openStore(dir);
  const text = '月报🙂'.repeat(110000);
  await legacy.update(s => {
    s.sessions = Array.from({ length: 62 }, (_, i) => ({ id: String(i), title: 'Ledger ' + i, updates: [{ text }] }));
    s.sessions.push({ id: 'small', updates: [{ text: 'draft' }] });
    s.config = { theme: 'dark' };
  });
  const original = await readFile(file);
  assert.ok(original.length > 64 * 1024 * 1024);
  assert.equal((await openStore(dir)).readSession('small').updates[0].text, 'draft');
  await assert.rejects(stat(backup), { code: 'ENOENT' });
  const attempts = [];
  const failed = await openStore(dir, { desktopBoot: true, onTiming: row => attempts.push(row),
    replaceFile: async () => { throw new Error('interrupted publication'); } });
  assert.equal(attempts.find(row => row.operation === 'history_conversion')?.committed, false);
  assert.ok((await readFile(file)).equals(original));
  assert.ok((await readFile(backup)).equals(original));
  assert.equal(failed.readSession('61').updates[0].text, text);
  assert.deepEqual(await readdir(path.join(dir, 'session-history')), []);
  const current = await openStore(dir, { desktopBoot: true });
  const index = JSON.parse(await readFile(file));
  assert.equal(index.version, 2);
  assert.ok(index.sessions[0].updates.parts.length > 0);
  assert.ok((await stat(file)).size < 65536);
  await current.updateSession('1', s => { s.updates.push({ text: 'new' }); });
  await current.update(s => { s.config.theme = 'light'; }, ['config']);
  const resumed = await openStore(dir, { desktopBoot: true });
  assert.equal(resumed.readSession('1').updates[1].text, 'new');
  assert.equal(resumed.readSession('61').updates[0].text, text);
  assert.equal(resumed.readSession('small').updates[0].text, 'draft');
  assert.equal(resumed.read(['config']).config.theme, 'light');
  assert.ok((await readFile(backup)).equals(original));
  // Existing, unrelated data at the backup path must never be replaced.
  await writeFile(file, original);
  await writeFile(backup, 'unrelated');
  const deferred = await openStore(dir, { desktopBoot: true });
  assert.equal(deferred.readSession('small').updates[0].text, 'draft');
  assert.equal(await readFile(backup, 'utf8'), 'unrelated');
  assert.ok((await readFile(file)).equals(original));
});

test('split migration never publishes a malformed legacy history as a reference', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'cbd-history-invalid-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const legacy = await openStore(dir);
  await legacy.update(s => { s.sessions.push({ id: 'broken', updates: null }); });
  const file = path.join(dir, 'state.json');
  const original = await readFile(file);
  const candidate = await openStore(dir, { splitHistory: true });
  await assert.rejects(candidate.update(() => {}, ['revision']), /Invalid session history/);
  assert.deepEqual(await readFile(file), original);
});

test('run projections exclude unrelated event payloads and remain detached', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-run-projection-'));
  t.after(async () => {
    assert.equal(path.dirname(root), path.resolve(tmpdir()));
    assert.ok(path.basename(root).startsWith('codebuddy-run-projection-'));
    await rm(root, { recursive: true, force: true });
  });
  const store = await openStore(root);
  await store.update(s => { s.codeproRuns = [
    { sessionId: 'a', runId: 'old', events: [{ text: 'saved' }] },
    { sessionId: 'b', runId: 'other', events: [{ text: 'other' }] },
    { sessionId: 'a', runId: 'new', events: [{ text: 'latest' }] },
  ]; }, ['codeproRuns']);
  assert.deepEqual(store.read(['codeproRuns'], { runFields: ['sessionId', 'runId'] }).codeproRuns,
    [{ sessionId: 'a', runId: 'old' }, { sessionId: 'b', runId: 'other' }, { sessionId: 'a', runId: 'new' }]);
  const selected = store.read(['codeproRuns'], { runSessionId: 'a', runId: 'new' }).codeproRuns;
  assert.equal(selected.length, 1);
  selected[0].events[0].text = 'mutated';
  assert.equal(store.read(['codeproRuns'], { runSessionId: 'a', runId: 'new' }).codeproRuns[0].events[0].text, 'latest');
  assert.deepEqual(store.read(['codeproRuns'], { runSessionId: 'b', runId: 'new' }).codeproRuns, []);
});

test('member point reads clone only their detached record and observe committed updates and removal', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-member-point-read-'));
  t.after(async () => {
    assert.equal(path.dirname(root), path.resolve(tmpdir()));
    assert.ok(path.basename(root).startsWith('codebuddy-member-point-read-'));
    await rm(root, { recursive: true, force: true });
  });
  const store = await openStore(root);
  await store.update(state => { state.agentMembers = {
    current: { childId: 'current', profile: { prompt: 'saved' } },
    unrelated: { childId: 'unrelated', profile: { prompt: 'unrelated attachment payload'.repeat(1000) } },
  }; }, ['agentMembers']);
  const cloned = [], clone = globalThis.structuredClone;
  const tracking = t.mock.method(globalThis, 'structuredClone', value => { cloned.push(value); return clone(value); });
  let snapshot;
  try { snapshot = store.readAgentMember('current'); }
  finally { tracking.mock.restore(); }
  assert.deepEqual(cloned.map(value => value?.childId), ['current'], 'reading one member must not clone the global bucket or unrelated payload');
  snapshot.profile.prompt = 'outside mutation';
  assert.equal(store.readAgentMember('current').profile.prompt, 'saved');
  assert.equal(store.readAgentMember('missing'), undefined);
  assert.equal(store.readAgentMember('toString'), undefined);
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  const writing = store.update(async state => {
    state.agentMembers.current.profile.prompt = 'committed';
    entered.resolve(); await release.promise;
  }, ['agentMembers']);
  await entered.promise;
  assert.equal(store.readAgentMember('current').profile.prompt, 'saved');
  release.resolve(); await writing;
  assert.equal(store.readAgentMember('current').profile.prompt, 'committed');
  assert.equal((await openStore(root)).readAgentMember('current').profile.prompt, 'committed');
  await store.update(state => { delete state.agentMembers.current; }, ['agentMembers']);
  assert.equal(store.readAgentMember('current'), undefined);
  assert.equal(store.readAgentMember('unrelated').childId, 'unrelated');
});

test('session input point reads detach one original definition without cloning other inputs, configurations or transcript payloads', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-agent-input-point-read-'));
  t.after(async () => {
    assert.equal(path.dirname(root), path.resolve(tmpdir()));
    assert.ok(path.basename(root).startsWith('codebuddy-agent-input-point-read-'));
    await rm(root, { recursive: true, force: true });
  });
  const store = await openStore(root), definition = { key: 'original-config', profile: { prompt: 'original definition' } };
  await store.update(state => { state.sessions = [{ id: 'current', nativeSessionId: 'native-parent',
    updates: [{ text: 'UNRELATED_TRANSCRIPT'.repeat(1000) }],
    agentInputs: { wanted: 'original-config', unrelated: 'unrelated-config' },
    agentSelection: { version: 2, selected: 'unrelated-config', baseline: 'unrelated-config', configurations: {
      'original-config': definition, 'unrelated-config': { prompt: 'UNRELATED_PROMPT'.repeat(1000), avatar: 'UNRELATED_PNG'.repeat(1000) },
    } },
  }, { id: 'legacy', agentInputs: { wanted: 'original-role', empty: 'default' },
    agentSelection: { version: 1, profiles: { 'original-role': { prompt: 'original role' }, default: null } } }]; });
  const cloned = [], clone = globalThis.structuredClone;
  const tracking = t.mock.method(globalThis, 'structuredClone', value => { cloned.push(value); return clone(value); });
  let input;
  try { input = store.readSessionAgentInput('current', 'wanted'); }
  finally { tracking.mock.restore(); }
  const expected = { id: 'current', nativeSessionId: 'native-parent', version: 2, key: 'original-config', definition };
  assert.deepEqual(cloned, [expected], 'the actual clone input must contain exactly one input key and original definition');
  assert.doesNotMatch(JSON.stringify(cloned), /UNRELATED_|selected|baseline|agentInputs|configurations/);
  input.definition.profile.prompt = 'outside mutation';
  input.key = 'outside mutation';
  assert.deepEqual(store.readSessionAgentInput('current', 'wanted'), expected);
  assert.equal(store.readSessionAgentInput('missing', 'wanted'), undefined);
  assert.equal(store.readSessionAgentInput('current', 'toString').key, undefined);
  assert.equal(store.readSessionAgentInput('current', 'missing').definition, undefined);
  assert.deepEqual(store.readSessionAgentInput('legacy', 'wanted'), {
    id: 'legacy', nativeSessionId: undefined, version: 1, key: 'original-role', definition: { prompt: 'original role' },
  });
  assert.equal(store.readSessionAgentInput('legacy', 'empty').definition, null, 'raw storage must preserve an explicit null profile');
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  const writing = store.updateSession('current', async session => {
    session.agentSelection.configurations['original-config'].profile.prompt = 'committed definition';
    entered.resolve(); await release.promise;
  });
  await entered.promise;
  assert.equal(store.readSessionAgentInput('current', 'wanted').definition.profile.prompt, 'original definition');
  release.resolve(); await writing;
  assert.equal((await openStore(root)).readSessionAgentInput('current', 'wanted').definition.profile.prompt, 'committed definition');
  await store.acceptSessionDeletion('current');
  assert.equal(store.readSessionAgentInput('current', 'wanted'), undefined);
});

test('a disk flush failure cannot replace the last valid snapshot or publish a configuration change', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-store-flush-'));
  const store = await openStore(root);
  await store.update(s => { s.preferences = { saved: true }; });
  const saved = await readFile(path.join(root, 'state.json'), 'utf8');
  const handle = await open(path.join(root, 'probe'), 'w');
  const prototype = Object.getPrototypeOf(handle);
  await handle.close();
  const sync = t.mock.method(prototype, 'sync', async function() {
    throw Object.assign(new Error('Injected disk flush failure'), { code: 'EIO' });
  });
  await assert.rejects(store.update(s => { s.preferences.saved = false; }, ['preferences']), { code: 'EIO' });
  assert.equal(sync.mock.callCount(), 1);
  assert.deepEqual(store.read(['preferences']).preferences, { saved: true });
  assert.equal(await readFile(path.join(root, 'state.json'), 'utf8'), saved);
  assert.deepEqual((await openStore(root)).read(['preferences']).preferences, { saved: true });
  assert.ok(!(await readdir(root)).some(name => name.endsWith('.tmp')));
});

test('single-session snapshots stay detached and observe only committed changes and deletion', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-session-snapshot-'));
  const store = await openStore(root);
  await store.update(s => { s.sessions = [{ id: 'current', nativeSessionId: 'native-old', binding: { cwd: 'saved' }, updates: [{ text: 'saved' }] }, { id: 'other', updates: [{ text: 'unrelated' }] }]; });
  const snapshot = store.readSession('current');
  snapshot.updates[0].text = 'outside mutation';
  assert.equal(store.readSession('current').updates[0].text, 'saved');
  const fields = { fields: ['id', 'nativeSessionId', 'binding'] };
  const projected = store.readSession('current', fields);
  assert.deepEqual(Object.keys(projected), fields.fields, 'Identity checks must exclude transcript payloads');
  projected.binding.cwd = 'outside mutation';
  assert.equal(store.readSession('current', fields).binding.cwd, 'saved');
  assert.deepEqual(store.readSession('current', { fields: [] }), {});
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  const write = store.update(async s => {
    s.sessions[0].updates[0].text = 'committed'; s.sessions[0].nativeSessionId = 'native-new';
    entered.resolve(); await release.promise;
  });
  await entered.promise;
  assert.equal(store.readSession('current').updates[0].text, 'saved');
  assert.equal(store.readSession('current', fields).nativeSessionId, 'native-old');
  release.resolve(); await write;
  assert.equal(store.readSession('current').updates[0].text, 'committed');
  assert.equal(store.readSession('current', fields).nativeSessionId, 'native-new');
  await store.update(s => { s.sessions = s.sessions.filter(row => row.id !== 'current'); });
  assert.equal(store.readSession('current'), undefined);
  assert.equal(store.readSession('current', fields), undefined);
  assert.equal(store.readSession('current', { fields: [] }), undefined);
  assert.equal(store.readSession('other').updates[0].text, 'unrelated');
});

test('configuration snapshots exclude histories, remain detached and publish only committed updates', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-store-projection-'));
  const store = await openStore(root);
  await store.update(s => {
    s.preferences = { gooseThinkingEffort: 'high' };
    s.sessions = Array.from({length: 650}, (_, i) => ({id: String(i), updates: [{text: 'history '.repeat(200)}]}));
  });
  const snapshot = store.read(['preferences', 'revision']);
  assert.deepEqual(Object.keys(snapshot), ['preferences', 'revision']);
  snapshot.preferences.gooseThinkingEffort = 'low';
  assert.equal(store.read(['preferences']).preferences.gooseThinkingEffort, 'high');
  let release, entered;
  const gate = new Promise(r => {release = r;});
  const ready = new Promise(r => {entered = r;});
  const pending = store.update(async s => {s.preferences.gooseThinkingEffort = 'medium'; entered(); await gate;});
  await ready;
  assert.equal(store.read(['preferences']).preferences.gooseThinkingEffort, 'high');
  release(); await pending;
  assert.equal(store.read(['preferences']).preferences.gooseThinkingEffort, 'medium');
  assert.equal(store.read().sessions.length, 650);
});

test('scoped ledger and full history writes remain serialized, detached and durable together', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-store-scoped-'));
  const store = await openStore(root);
  await store.update(s => { s.sessions = [{id: 'chat', updates: ['saved']}]; s.codeproRuns = [{id: 'run', events: ['created']}]; });
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  const roots = ['codeproRuns'];
  const ledger = store.update(async draft => {
    assert.deepEqual(Object.keys(draft), ['codeproRuns'], 'ledger writer has no historical transcript reference');
    draft.codeproRuns[0].events.push('stopped');
    entered.resolve(); await release.promise;
  }, roots);
  roots.push('sessions');
  await entered.promise;
  assert.deepEqual(store.read(['codeproRuns']).codeproRuns[0].events, ['created']);
  const history = store.update(s => {
    assert.deepEqual(s.codeproRuns[0].events, ['created', 'stopped']);
    s.sessions[0].updates.push('next');
  });
  release.resolve(); await Promise.all([ledger, history]);
  const restored = await openStore(root);
  assert.deepEqual(restored.readSession('chat').updates, ['saved', 'next']);
  assert.deepEqual(restored.read(['codeproRuns']).codeproRuns[0].events, ['created', 'stopped']);
});

test('failed scoped mutations never publish partial ledger changes or modify unrelated roots', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-store-scoped-failure-'));
  const store = await openStore(root);
  await store.update(s => { s.sessions = [{id: 'chat', updates: ['saved']}]; s.codeproRuns = []; });
  await assert.rejects(store.update(s => { s.codeproRuns.push('uncommitted'); s.sessions = []; }, ['codeproRuns']), TypeError);
  await assert.rejects(store.update(s => { s.codeproRuns.push('uncommitted'); throw Error('mutation fixture'); }, ['codeproRuns']), /mutation fixture/);
  assert.deepEqual(store.read(['codeproRuns']).codeproRuns, []);
  assert.deepEqual((await openStore(root)).readSession('chat').updates, ['saved']);
  await store.update(s => { s.codeproRuns.push('committed'); }, ['codeproRuns']);
  assert.deepEqual((await openStore(root)).read(['codeproRuns']).codeproRuns, ['committed']);
});

test('a transient Windows replace denial keeps the old snapshot until one atomic commit and preserves queued writes', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-store-retry-'));
  let denied = 0, updates = 0;
  const store = await openStore(root, { replaceFile: async (from, to) => {
    if (denied++ < 2) throw Object.assign(Error('Sharing violation fixture'), { code: 'EPERM' });
    return rename(from, to);
  } });
  const first = store.update(s => { updates++; s.revision = 1; });
  const second = store.update(s => { assert.equal(s.revision, 1); s.revision = 2; });
  assert.equal(store.read().revision, 0);
  await Promise.all([first, second]);
  assert.equal(updates, 1, 'Retries do not repeat the mutation or its side effects');
  assert.equal(store.read().revision, 2);
  assert.equal(JSON.parse(await readFile(path.join(root, 'state.json'))).revision, 2);
  assert.deepEqual(await readdir(root), ['state.json']);
});

test('persistent replace failure remains an error without publishing a partial state or poisoning future updates', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-store-failure-'));
  let deny = false, attempts = 0;
  const store = await openStore(root, { replaceFile: async (from, to) => {
    if (deny) { attempts++; throw Object.assign(Error('Persistent denial fixture'), { code: 'EACCES' }); }
    return rename(from, to);
  } });
  await store.update(s => { s.revision = 1; });
  deny = true;
  const started = performance.now();
  await assert.rejects(store.update(s => { s.revision = 2; }), error => {
    assert.equal(error.code, 'EACCES');
    const shown = publicFailure(new Error('commit failed', { cause: error }));
    assert.equal(shown.code, 'LOCAL_STATE_REPLACE_DENIED');
    assert.doesNotMatch(shown.message, /模型|Persistent denial fixture|state\.json/);
    return true;
  });
  const elapsed = performance.now() - started;
  assert.ok(attempts > 1, 'Transient replacement errors are retried');
  assert.ok(elapsed >= (process.platform === 'win32' ? 4900 : 650));
  assert.ok(elapsed < 10000, 'A permanent denial must not wait indefinitely');
  assert.equal(store.read().revision, 1);
  assert.equal(JSON.parse(await readFile(path.join(root, 'state.json'))).revision, 1);
  assert.deepEqual(await readdir(root), ['state.json']);
  deny = false; await store.update(s => { s.revision = 3; });
  assert.equal(store.read().revision, 3);
});

test('Windows atomically publishes both updates while an existing shared reader still reads the old snapshot', {
  skip: process.platform !== 'win32', timeout: 10000,
}, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-store-reader-中文-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = await openStore(root);
  await store.update(state => { state.revision = 1; });
  const reader = await open(path.join(root, 'state.json'), 'r');
  let mutations = 0;
  try {
    const started = performance.now();
    const first = store.update(state => { mutations++; state.revision = 2; });
    const second = store.update(state => { assert.equal(state.revision, 2); state.revision = 3; });
    assert.equal(store.read().revision, 1);
    await Promise.all([first, second]);
    assert.ok(performance.now() - started < 2500, 'Do not wait out the five-second lock budget');
    assert.equal(JSON.parse(await reader.readFile()).revision, 1);
    assert.equal(mutations, 1, 'Only rename is retried, never the writer');
    assert.equal((await openStore(root)).read().revision, 3);
    assert.deepEqual(await readdir(root), ['state.json']);
  } finally {
    await reader.close();
  }
});

test('nontransient storage errors are surfaced immediately', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-store-space-'));
  let calls = 0;
  const store = await openStore(root, { replaceFile: async () => { calls++; throw Object.assign(Error('Disk full fixture'), { code: 'ENOSPC' }); } });
  await assert.rejects(store.update(s => { s.revision = 1; }), error => {
    assert.equal(error.code, 'ENOSPC');
    assert.equal(publicFailure(error).code, 'LOCAL_STATE_FULL');
    assert.equal(publicFailure({ code: 'EPERM' }).code, 'UNKNOWN_FAILURE');
    return true;
  });
  assert.equal(calls, 1); assert.equal(store.read().revision, 0);
});

test('timing observer failures cannot roll back a committed write or mask a storage error', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-store-timing-'));
  const observations = []; let deny = false;
  const store = await openStore(root, {
    replaceFile: async (from, to) => {
      if (deny) throw Object.assign(Error('Disk full fixture'), { code: 'ENOSPC' });
      return rename(from, to);
    },
    onTiming: measurement => { observations.push(measurement); throw Error('Observer fixture'); },
  });
  await store.update(s => { s.revision = 1; });
  deny = true;
  await assert.rejects(store.update(s => { s.revision = 2; }), { code: 'ENOSPC' });
  assert.equal(store.read().revision, 1);
  assert.deepEqual(observations.map(item => item.committed), [true, false]);
  assert.equal(JSON.parse(await readFile(path.join(root, 'state.json'))).revision, 1);
});

test('queued session insertions preserve unrelated history, reject duplicates and publish only durable copies', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'codebuddy-session-insert-'));
  let deny = false;
  const store = await openStore(root, { replaceFile: async (from, to) => {
    if (deny) throw Object.assign(Error('Disk full fixture'), { code: 'ENOSPC' });
    return rename(from, to);
  } });
  const original = { id: 'original', updates: [{ text: 'Preserved history' }] };
  await store.insertSession(() => original);
  original.updates[0].text = 'Caller mutation';
  const inserted = await Promise.all([1, 2].map(() => store.insertSession(() => {
    const number = store.read(['sessions'], { sessionFields: ['id'] }).sessions.length;
    return { id: `branch-${number}`, updates: [] };
  })));
  assert.deepEqual(inserted.map(s => s.id), ['branch-1', 'branch-2']);
  await assert.rejects(store.insertSession(() => ({ id: 'branch-1' })), /unique identity/);
  deny = true;
  await assert.rejects(store.insertSession(() => ({ id: 'not-committed' })), { code: 'ENOSPC' });
  const restored = await openStore(root);
  assert.equal(restored.readSession('original').updates[0].text, 'Preserved history');
  assert.equal(restored.readSession('not-committed'), undefined);
  assert.deepEqual(restored.read(['sessions'], { sessionFields: ['id'] }).sessions.map(s => s.id), ['original', 'branch-1', 'branch-2']);
});
