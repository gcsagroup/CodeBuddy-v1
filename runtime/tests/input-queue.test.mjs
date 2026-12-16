import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rename, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { openStore } from '../store.mjs';
import { InputQueue } from '../input-queue.mjs';
import { Compat } from '../compat.mjs';

const item = (id, content = id) => ({ id, content, timestamp: 1, images: [], desktopGeneration: 'old' });
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'codebuddy-input-queue-'));
  const store = await openStore(root);
  await store.update(s => { s.sessions.push({ id: 's', updates: [] }); });
  let active, cancelCalls = 0, closing = false;
  const consumed = new Set(), nativePending = new Set(), calls = [], steering = [];
  let inputIds = async (_id, committedOnly = true) => [...(committedOnly ? consumed : nativePending)];
  let steer = async (_id, row) => { steering.push(row); consumed.add(row.id); };
  let dispatch = async (_id, batch) => {
    calls.push(batch); batch.forEach(row => consumed.add(row.id));
    return { stopReason: 'end_turn' };
  };
  let cancel = async () => { cancelCalls++; };
  const queue = new InputQueue(store, { active: () => active,
    cancel: (...args) => cancel(...args), dispatch: (...args) => dispatch(...args),
    steer: (...args) => steer(...args),
    inputIds: (...args) => inputIds(...args), closing: () => closing });
  const request = command => queue.request('s', { revision: queue.read('s').revision, commandId: randomUUID(), ...command }, {});
  const idle = async () => { while (queue.workers.size) await Promise.all([...queue.workers.values()]); };
  t.after(async () => { closing = true; active?.release?.(); await idle(); await rm(root, { recursive: true, force: true }); });
  return { queue, store, calls, consumed, nativePending, steering, request, idle,
    cancelCalls: () => cancelCalls,
    hold(runId = 'run') { const done = Promise.withResolvers(); const owner = { run: { runId }, done: done.promise,
      release() { if (active === owner) active = undefined; done.resolve(); } }; active = owner; return owner; },
    setInputIds(fn) { inputIds = fn; },
    setCancel(fn) { cancel = fn; }, setDispatch(fn) { dispatch = fn; }, setSteer(fn) { steer = fn; } };
}

async function until(check) {
  const deadline = Date.now() + 1500;
  while (!check()) {
    assert.ok(Date.now() < deadline, 'expected queue transition did not occur');
    await new Promise(setImmediate);
  }
}

test('stop signals the observed owner before persistence and never aborts its successor', async t => {
  const f = await fixture(t);
  const original = { controller: new AbortController(), driverStarted: true };
  const replacement = { controller: new AbortController(), driverStarted: true };
  const active = new Map([['s', original]]);
  const cancelled = [];
  const unused = { handles: () => false };
  const host = {
    handleRequest: Compat.prototype.handleRequest,
    sessionMutations: new Map(), store: f.store, session: Compat.prototype.session,
    inputQueue: f.queue, active, driver: { cancel(id) { cancelled.push(active.get(id)); } },
    workspaces: unused, transcription: unused, reviews: unused, conversations: unused, apps: unused,
  };
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  const update = f.store.updateSession;
  f.store.updateSession = async (...args) => {
    entered.resolve();
    await gate.promise;
    return update(...args);
  };
  const stopping = Compat.prototype.request.call(host, 'session/cancel', { sessionId: 's' });
  await Promise.race([entered.promise, stopping]);
  const interruptedBeforeSave = original.controller.signal.aborted;
  active.set('s', replacement);
  gate.resolve();
  await stopping;
  assert.equal(interruptedBeforeSave, true);
  assert.deepEqual(cancelled, [original]);
  assert.equal(replacement.controller.signal.aborted, false);
});

test('stop during dispatch persistence leaves the unsent message pending', async t => {
  const f = await fixture(t);
  const update = f.store.updateSession;
  let stopping;
  f.store.updateSession = async (...args) => {
    await update(...args);
    if (!stopping && f.queue.read('s').items[0]?.state === 'dispatching') stopping = f.queue.pause('s');
  };
  await f.request({ action: 'enqueue', items: [item('later')] });
  await f.idle();
  await stopping;
  assert.equal(f.queue.snapshot('s').paused, true);
  assert.equal(f.queue.snapshot('s').items[0].state, 'pending');
  assert.deepEqual(f.calls, []);
});

test('a failed stop write keeps pending input paused until explicit resume', async t => {
  const f = await fixture(t);
  const owner = f.hold();
  await f.request({ action: 'enqueue', items: [item('later')] });
  const update = f.store.updateSession;
  f.store.updateSession = async () => { throw new Error('disk unavailable'); };
  await assert.rejects(f.queue.pause('s'), /disk unavailable/);
  f.store.updateSession = update;
  owner.release();
  await f.idle();
  assert.equal(f.queue.snapshot('s').paused, true);
  assert.deepEqual(f.calls, []);
  await f.request({ action: 'resume' });
  await f.idle();
  assert.deepEqual(f.calls.map(batch => batch.map(row => row.id)), [['later']]);
});

test('a failed dispatch write followed by a failed pause write stays stopped without rejecting the background worker', async t => {
  const f = await fixture(t);
  const owner = f.hold();
  await f.request({ action: 'enqueue', items: [item('later')] });
  const update = f.store.updateSession;
  let attempts = 0;
  f.store.updateSession = async () => { attempts++; throw new Error('volume full'); };
  owner.release();
  await f.idle();
  assert.equal(attempts, 2);
  f.store.updateSession = update;
  f.queue.kick('s');
  await f.idle();
  assert.equal(f.queue.snapshot('s').paused, true);
  assert.deepEqual(f.calls, []);
  await f.request({ action: 'resume' });
  await f.idle();
  assert.deepEqual(f.calls.map(batch => batch.map(row => row.id)), [['later']]);
});

test('startup recovers every saved queue in one durable write and preserves unrelated history', async t => {
  const temp = await realpath(tmpdir());
  const root = await mkdtemp(join(temp, 'codebuddy-queue-startup-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  let attempts = 0;
  let failWrite = false;
  const store = await openStore(root, { replaceFile: async (from, to) => {
    attempts++;
    if (failWrite) throw Object.assign(new Error('fixture volume full'), { code: 'ENOSPC' });
    await rename(from, to);
  } });
  const history = [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '历史'.repeat(100_000) } }];
  await store.update(({ sessions }) => {
    sessions.push(
      { id: 'first', updates: history, inputQueue: { revision: 3, paused: false, commands: {}, selection: { ids: ['p'] },
        items: [{ ...item('p'), state: 'pending', deliveryTarget: 'next-step', targetRunId: 'previous-run' }] } },
      { id: 'second', updates: history, inputQueue: { revision: 5, paused: false, commands: {},
        items: [{ ...item('a'), state: 'admitted' }, { ...item('c'), state: 'consumed' }] } },
      { id: 'other', updates: history },
    );
  }, ['sessions']);
  const before = store.read(['sessions']).sessions;
  const unchangedVersion = store.sessionVersion('other');
  const queue = new InputQueue(store, {});
  attempts = 0;
  failWrite = true;
  await assert.rejects(queue.initialize(), { code: 'ENOSPC' });
  assert.equal(attempts, 1);
  assert.deepEqual(store.read(['sessions']).sessions, before);
  assert.deepEqual((await openStore(root)).read(['sessions']).sessions, before);
  attempts = 0;
  failWrite = false;
  await queue.initialize();
  assert.equal(attempts, 1);
  const saved = (await openStore(root)).read(['sessions']).sessions;
  assert.deepEqual(saved[0].inputQueue, { revision: 4, paused: true, commands: {}, items: [{ ...item('p'), state: 'pending' }] });
  assert.equal(saved[1].inputQueue.revision, 6);
  assert.deepEqual(saved[1].inputQueue.items.map(row => row.state), ['uncertain', 'consumed']);
  assert.deepEqual(saved.map(row => row.updates), before.map(row => row.updates));
  assert.deepEqual(saved[2], before[2]);
  assert.equal(store.sessionVersion('other'), unchangedVersion);
});

test('restart writes only queues with recovery work and a second cold open is read-only', async t => {
  const root = await mkdtemp(join(tmpdir(), 'codebuddy-queue-reopen-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const initial = await openStore(root);
  const queue = { version: 1, paused: true, revision: 7, commands: {}, items: [] };
  const stable = { ...queue, items: [{ ...item('p'), state: 'pending' }, { ...item('u'), state: 'uncertain' }] };
  await initial.update(({ sessions }) => sessions.push(
    { id: 'stable', inputQueue: stable, title: '历史 🧭' },
    { id: 'sent', inputQueue: { ...queue, items: [{ ...item('s'), state: 'dispatching' }] } },
    { id: 'next', inputQueue: { ...queue, items: [{ ...item('n'), state: 'pending', deliveryTarget: 'next-step', targetRunId: 'past' }] } },
    { id: 'selected', inputQueue: { ...queue, selection: { ids: ['p'] } } },
    { id: 'active', inputQueue: { ...queue, paused: false } },
  ), ['sessions']);
  let writes = 0;
  for (let restart = 0; restart < 2; restart++) {
    const store = await openStore(root, { replaceFile: async (from, to) => {
      writes++;
      await rename(from, to);
    } });
    await new InputQueue(store, {}).initialize();
    assert.equal(writes, 1);
    assert.deepEqual(store.readSession('stable').inputQueue, stable);
    assert.equal(store.readSession('stable').title, '历史 🧭');
    assert.equal(store.readSession('sent').inputQueue.items[0].state, 'uncertain');
    assert.deepEqual(store.readSession('next').inputQueue.items, [{ ...item('n'), state: 'pending' }]);
    assert.equal(store.readSession('selected').inputQueue.selection, undefined);
    for (const id of ['sent', 'next', 'selected', 'active']) {
      const saved = store.readSession(id).inputQueue;
      assert.equal(saved.revision, 8);
      assert.equal(saved.paused, true);
    }
  }
});

test('queue polling reads committed queue metadata without cloning transcript payloads', async t => {
  const f = await fixture(t);
  const history = [{ sessionUpdate: 'tool_call_update', toolCallId: 'old-tool',
    content: [{ type: 'content', content: { type: 'text', text: '历史工具结果'.repeat(10000) } }] }];
  await f.store.updateSession('s', s => { s.updates = history; });
  const read = f.store.read.bind(f.store), readSession = f.store.readSession.bind(f.store);
  f.store.read = (keys, options) => {
    assert.ok(options?.sessionFields, 'startup must project queue metadata');
    return read(keys, options);
  };
  f.store.readSession = (id, options) => {
    assert.ok(options?.fields, 'queue polling must not clone the transcript');
    assert.ok(!options.fields.includes('updates'));
    return readSession(id, options);
  };
  await f.queue.initialize();
  const host = Object.assign(Object.create(Compat.prototype), {
    sessionMutations: new Map(), store: f.store, inputQueue: f.queue,
  });
  const get = () => host.request('_codebuddy/session/input-queue', { sessionId: 's', action: 'get' });
  assert.deepEqual((await get()).items, []);
  await f.store.updateSession('s', s => { s.inputQueue = { version: 1, revision: 7, paused: true,
    items: [{ ...item('pending'), state: 'pending' }], commands: {} }; });
  const current = await get();
  assert.equal(current.revision, 7);
  assert.deepEqual(current.items.map(row => row.id), ['pending']);
  current.items[0].content = 'caller mutation';
  assert.equal((await get()).items[0].content, 'pending');
  assert.deepEqual(readSession('s').updates, history);
  await f.store.updateSession('s', s => { s.archivedAt = '2026-11-30'; });
  await assert.rejects(get, /cannot accept queued input/);
  await f.store.updateSession('s', s => { delete s.archivedAt; s.readonlyHistory = true; });
  await assert.rejects(get, /cannot accept queued input/);
  await assert.rejects(f.queue.request('missing', { action: 'get' }), /Session not found/);
});

test('settled queue operations release their snapshots without disturbing later operations', async t => {
  const { queue, store } = await fixture(t);
  const first = Promise.withResolvers();
  const firstResult = queue.serial('s', () => first.promise);
  const second = Promise.withResolvers();
  const secondResult = queue.serial('s', () => second.promise);
  first.reject(new Error('first operation failed'));
  await assert.rejects(firstResult, /first operation failed/);
  assert.equal(queue.tails.size, 1, 'settling the older failure keeps the newer operation in line');

  let reached = false;
  const thirdResult = queue.serial('s', () => { reached = true; });
  await Promise.resolve();
  assert.equal(reached, false);
  second.resolve('result remains available to the caller');
  assert.equal(await secondResult, 'result remains available to the caller');
  await thirdResult;

  const ids = Array.from({ length: 128 }, (_, i) => `polling-${i}`);
  await store.update(({ sessions }) => sessions.push(...ids.map(id => ({ id, updates: [] }))));
  const snapshots = await Promise.all(ids.map(id => queue.request(id, { action: 'get' })));
  assert.ok(snapshots.every(snapshot => snapshot.revision === 0 && !snapshot.items.length));
  assert.equal(queue.tails.size, 0, 'idle queues do not retain fulfilled snapshots');
});

test('steering wakes a queue worker waiting on the old run without cancellation or duplicate delivery', async t => {
  const f = await fixture(t), old = f.hold(), delivered = Promise.withResolvers();
  await f.request({ action: 'enqueue', items: [item('queued')] });
  f.setSteer(async (_id, row) => {
    f.steering.push(row); f.consumed.add(row.id);
    await f.queue.consumed('s', row.id); delivered.resolve();
  });
  const command = { action: 'enqueue', commandId: 'stable-steer-command', revision: f.queue.read('s').revision, expectedRunId: 'run', items: [{ ...item('guide'), mode: 'steer' }] };
  await f.request(command);
  await delivered.promise;
  await f.request(command);
  assert.equal(f.cancelCalls(), 0);
  assert.deepEqual(f.steering.map(row => row.id), ['guide']);
  assert.deepEqual(f.calls, []);
  old.release(); await f.idle();
  assert.deepEqual(f.calls.flat().map(row => row.id), ['queued']);
});

test('admission is not consumption and a run ending before consumption retains uncertain input', async t => {
  const f = await fixture(t), old = f.hold(), admitted = Promise.withResolvers();
  f.setSteer(async () => admitted.resolve());
  await f.request({ action: 'enqueue', expectedRunId: 'run', items: [{ ...item('guide'), mode: 'steer' }] });
  await admitted.promise;
  old.release(); await f.idle();
  assert.equal(f.queue.snapshot('s').items[0].state, 'uncertain');
  assert.equal(f.queue.snapshot('s').paused, true);
  await f.queue.initialize(); await f.idle();
  assert.deepEqual(f.calls, []);
});

test('steering also wakes the worker that started the active prompt itself', async t => {
  const f = await fixture(t), started = Promise.withResolvers(), delivered = Promise.withResolvers();
  f.setDispatch(async (_id, rows) => {
    f.calls.push(rows); rows.forEach(row => f.consumed.add(row.id));
    const owner = f.hold(); started.resolve(owner);
    await owner.done;
    return { stopReason: 'end_turn' };
  });
  f.setSteer(async (_id, row) => { f.steering.push(row); f.consumed.add(row.id); delivered.resolve(); });
  await f.request({ action: 'enqueue', items: [item('start')] });
  const owner = await started.promise;
  await f.request({ action: 'enqueue', expectedRunId: 'run', items: [{ ...item('guide'), mode: 'steer' }] });
  await delivered.promise;
  assert.deepEqual(f.steering.map(row => row.id), ['guide']);
  assert.equal(f.calls.length, 1); assert.equal(f.cancelCalls(), 0);
  owner.release(); await f.idle();
  assert.deepEqual(f.queue.snapshot('s').items, []);
});

test('steering does not release a paused legacy queue or target a different run', async t => {
  const f = await fixture(t), old = f.hold(), delivered = Promise.withResolvers();
  await f.request({ action: 'pause' });
  await f.request({ action: 'enqueue', items: [item('queued')] });
  f.setSteer(async (_id, row) => { f.consumed.add(row.id); delivered.resolve(); });
  await assert.rejects(f.request({ action: 'enqueue', expectedRunId: 'other', items: [{ ...item('stale'), mode: 'steer' }] }), /执行已变化/);
  await f.request({ action: 'enqueue', expectedRunId: 'run', items: [{ ...item('guide'), mode: 'steer' }] });
  await delivered.promise;
  old.release(); await f.idle();
  assert.equal(f.queue.read('s').paused, true);
  assert.equal(f.queue.read('s').items.find(row => row.id === 'queued').state, 'pending');
  assert.deepEqual(f.calls, []);
});

test('a run ending during guide persistence leaves an editable draft, not a new turn', async t => {
  const f = await fixture(t), owner = f.hold();
  const update = f.store.updateSession;
  f.store.updateSession = async (...args) => {
    await update(...args);
    owner.release();
  };
  await f.request({ action: 'enqueue', expectedRunId: 'run', items: [{ ...item('late'), mode: 'steer' }] });
  await f.idle();
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.steering, []);
  const snapshot = f.queue.snapshot('s');
  assert.equal(snapshot.paused, true);
  assert.equal(snapshot.items[0].state, 'pending');
  await f.request({ action: 'edit', id: 'late', content: 'amended draft' });
  await f.request({ action: 'resume' });
  await f.idle();
  assert.deepEqual(f.calls.flat().map(row => row.content), ['amended draft']);
});

test('a delayed guide cannot start a new turn after its selected run ends', async t => {
  const f = await fixture(t), old = f.hold();
  old.release();
  await assert.rejects(f.request({ action: 'enqueue', expectedRunId: 'run',
    items: [{ ...item('late-guide'), mode: 'steer' }] }), /执行已变化/);
  await f.idle();
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.queue.snapshot('s').items, []);
});

test('a paused queue still tracks admitted steering until its run ends', async t => {
  const f = await fixture(t), old = f.hold(), admitted = Promise.withResolvers();
  await f.request({ action: 'pause' });
  f.setSteer(async () => admitted.resolve());
  await f.request({ action: 'enqueue', expectedRunId: 'run', items: [{ ...item('guide'), mode: 'steer' }] });
  await admitted.promise;
  old.release(); await f.idle();
  assert.equal(f.queue.snapshot('s').items[0].state, 'uncertain');
  assert.equal(f.queue.snapshot('s').paused, true);
});
test('ordinary enqueue waits for the old run then consumes each message in FIFO order', async t => {
  const f = await fixture(t), old = f.hold();
  const images = [{ data: 'Zmlyc3Q=', mimeType: 'image/png' }, { data: 'c2Vjb25k', mimeType: 'image/png' }];
  await f.request({ action: 'enqueue', items: [{ ...item('a'), images: [images[0]] }, { ...item('b'), images: [images[1]] }] });
  assert.equal(f.calls.length, 0); assert.equal(f.cancelCalls(), 0);
  old.release(); await f.idle();
  assert.deepEqual(f.calls.map(batch => batch.map(row => row.id)), [['a'], ['b']]);
  assert.deepEqual(f.calls.map(batch => batch[0].images), [[images[0]], [images[1]]]);
  assert.deepEqual(f.queue.snapshot('s').items, []);
});

test('next-step sends selected queue identities through native steering without cancelling the run', async t => {
  const f = await fixture(t), old = f.hold(), delivered = Promise.withResolvers();
  const images = ['YQ==', 'Yg==', 'Yw=='].map(data => ({ data, mimeType: 'image/png' }));
  await f.request({ action: 'enqueue', items: ['a', 'b', 'c'].map((id, index) => ({ ...item(id, '1'), images: [images[index]] })) });
  f.setSteer(async (_id, row) => {
    f.steering.push(row); f.consumed.add(row.id);
    if (row.id === 'b') delivered.resolve();
  });
  const command = { action: 'next-step', ids: ['a', 'b'], expectedRunId: 'run',
    commandId: 'native-step-selection', revision: f.queue.read('s').revision };
  await f.request(command); await delivered.promise; await f.request(command);
  assert.equal(f.cancelCalls(), 0);
  assert.deepEqual(f.steering.map(row => row.id), ['a', 'b']);
  assert.deepEqual(f.steering.map(row => row.images), [[images[0]], [images[1]]]);
  assert.ok(f.steering.every(row => row.mode !== 'steer' && row.deliveryTarget === 'next-step'));
  assert.deepEqual(f.calls, []);
  old.release(); await f.idle();
  assert.deepEqual(f.calls.flat().map(row => row.id), ['c']);
  assert.deepEqual(f.calls[0][0].images, [images[2]]);
});

test('legacy stop-and-send is rejected while idle queue resume preserves separate next turns', async t => {
  const f = await fixture(t), old = f.hold();
  await f.request({ action: 'enqueue', items: [item('a'), item('b')] });
  await assert.rejects(f.request({ action: 'send', ids: ['a'], expectedRunId: 'run' }));
  assert.equal(f.cancelCalls(), 0);
  await f.queue.pause('s'); old.release(); await f.idle();
  await f.request({ action: 'resume' }); await f.idle();
  assert.deepEqual(f.calls.map(rows => rows.map(row => row.id)), [['a'], ['b']]);
});

test('native-owned next-step input stays admitted across stop and restart without replay', async t => {
  const f = await fixture(t), old = f.hold();
  f.setSteer(async (_id, row) => { f.nativePending.add(row.id); f.steering.push(row); });
  await f.request({ action: 'enqueue', items: [item('owned')] });
  await f.request({ action: 'next-step', ids: ['owned'], expectedRunId: 'run' });
  await until(() => f.queue.read('s').items[0].state === 'admitted');
  await f.queue.pause('s'); old.release(); await f.idle();
  assert.equal(f.queue.snapshot('s').items[0].state, 'admitted');
  await f.queue.initialize();
  const restored = await f.request({ action: 'get' });
  assert.equal(restored.items[0].state, 'admitted');
  assert.equal(restored.paused, true);
  assert.equal(f.steering.length, 1); assert.deepEqual(f.calls, []);
});

test('withdrawing a next-step choice before native dispatch leaves an ordinary pending message', async t => {
  const f = await fixture(t), old = f.hold();
  await f.request({ action: 'enqueue', items: [item('withdrawn')] });
  await f.store.updateSession('s', s => {
    Object.assign(s.inputQueue.items[0], { deliveryTarget: 'next-step', targetRunId: 'run' });
  });
  await f.queue.pause('s');
  // The worker may have selected this ID just before Stop acquired the serial boundary.
  await f.queue.deliverSteering('s', old, 'withdrawn');
  assert.equal(f.queue.snapshot('s').items[0].state, 'pending');
  assert.equal(f.steering.length, 0); assert.equal(f.cancelCalls(), 0);
  old.release(); await f.idle(); assert.deepEqual(f.calls, []);
});

test('a delayed old inbox query cannot withdraw a next-step choice for a new run', async t => {
  const f = await fixture(t), entered = Promise.withResolvers(), release = Promise.withResolvers();
  await f.request({ action: 'pause' });
  await f.store.updateSession('s', s => { s.inputQueue.items = [
    { ...item('owned'), state: 'admitted', deliveryTarget: 'next-step', targetRunId: 'old' },
    { ...item('old-unattempted'), state: 'pending', deliveryTarget: 'next-step', targetRunId: 'old' },
    { ...item('new-choice'), state: 'pending' },
  ]; });
  f.nativePending.add('owned');
  let delayed = false;
  f.setInputIds(async (_id, committedOnly) => {
    if (!committedOnly && !delayed) { delayed = true; entered.resolve(); await release.promise; }
    return [...(committedOnly ? f.consumed : f.nativePending)];
  });
  f.queue.kick('s'); await entered.promise;
  const current = f.hold('new');
  await f.request({ action: 'next-step', ids: ['new-choice'], expectedRunId: 'new' });
  release.resolve();
  await until(() => f.steering.some(row => row.id === 'new-choice'));
  assert.equal(f.steering[0].targetRunId, 'new');
  assert.equal(f.steering[0].deliveryTarget, 'next-step');
  assert.equal(f.queue.read('s').items.find(row => row.id === 'old-unattempted').deliveryTarget, undefined);
  assert.equal(f.cancelCalls(), 0);
  await f.queue.pause('s'); current.release(); await f.idle();
});
test('ten identical queued texts retain ten identities when moved to next step', async t => {
  const f = await fixture(t), old = f.hold(), delivered = Promise.withResolvers();
  const rows = Array.from({ length: 10 }, (_, i) => item(`query-${i}`, '1'));
  await f.request({ action: 'enqueue', items: rows });
  f.setSteer(async (_id, row) => {
    f.steering.push(row); f.consumed.add(row.id);
    if (f.steering.length === 10) delivered.resolve();
  });
  await f.request({ action: 'next-step', ids: rows.map(row => row.id), expectedRunId: 'run' });
  await delivered.promise;
  assert.deepEqual(f.steering.map(row => row.id), rows.map(row => row.id));
  assert.ok(f.steering.every(row => row.content === '1'));
  assert.equal(f.cancelCalls(), 0); assert.deepEqual(f.calls, []);
  old.release(); await f.idle();
});
test('edit, reorder, remove and clear use revision checks without changing message identities', async t => {
  const f = await fixture(t); await f.request({ action: 'pause' });
  await f.request({ action: 'enqueue', items: [item('a'), item('b'), item('c')] });
  const revision = f.queue.read('s').revision;
  await f.request({ action: 'edit', id: 'b', content: 'changed' });
  await assert.rejects(f.request({ action: 'remove', id: 'b', revision }), /更新/);
  await assert.rejects(f.request({ action: 'edit', id: 'a', content: ' ' }), /Invalid/);
  await f.request({ action: 'reorder', ids: ['c', 'b', 'a'] });
  await f.request({ action: 'remove', id: 'a' });
  assert.deepEqual(f.queue.snapshot('s').items.map(row => [row.id, row.content]), [['c', 'c'], ['b', 'changed']]);
  await f.request({ action: 'clear' });
  assert.deepEqual(f.queue.snapshot('s').items, []);
});
test('the same durable command can be retried without duplicate input; changed payload is rejected', async t => {
  const f = await fixture(t); await f.request({ action: 'pause' });
  const command = { action: 'enqueue', commandId: 'stable', revision: f.queue.read('s').revision, items: [item('a')] };
  await f.request(command); await f.request(command);
  assert.equal(f.queue.snapshot('s').items.length, 1);
  assert.equal((await f.request({ action: 'get', commandId: 'stable' })).commandApplied, true);
  await assert.rejects(f.request({ ...command, items: [item('a', 'different')] }), /reused/);
});
test('batch failure preserves separate original items and requires confirmation before retry', async t => {
  const f = await fixture(t); await f.request({ action: 'pause' });
  const image = { data: 'aW1hZ2U=', mimeType: 'image/png' };
  await f.request({ action: 'enqueue', items: [{ ...item('a'), images: [image] }, item('b')] });
  f.setDispatch(async () => { throw new Error('transport unavailable'); });
  await f.request({ action: 'resume' }); await f.idle();
  assert.deepEqual(f.queue.snapshot('s').items.map(row => row.id), ['a', 'b']);
  assert.deepEqual(f.queue.snapshot('s').items[0].images, [image]);
  assert.equal(f.queue.snapshot('s').paused, true);
  await assert.rejects(f.request({ action: 'remove', id: 'a' }), /不能再修改/);
  await f.request({ action: 'resolve', id: 'a' });
  assert.equal(f.queue.snapshot('s').items[0].state, 'pending');
});
test('restart pauses pending work and reconciles consumed receipts without replay', async t => {
  const f = await fixture(t); await f.request({ action: 'pause' });
  await f.request({ action: 'import', items: [{ ...item('a'), delivery: 'submitting' }, item('b')] });
  f.consumed.add('a'); await f.queue.initialize();
  const snap = await f.request({ action: 'get' });
  assert.equal(snap.paused, true); assert.deepEqual(snap.items.map(row => row.id), ['b']);
  assert.equal(f.calls.length, 0);
});
test('restart withdraws a legacy stop-and-send selection without cancelling or replaying', async t => {
  const f = await fixture(t), old = f.hold();
  await f.request({ action: 'enqueue', items: [item('a'), item('b')] });
  await f.store.updateSession('s', s => { s.inputQueue.selection = { id: 'legacy', ids: ['a'], expectedRunId: 'run' }; });
  await f.queue.initialize(); old.release(); await f.idle();
  assert.equal(f.cancelCalls(), 0);
  assert.equal(f.calls.length, 0); assert.equal(f.queue.snapshot('s').items.length, 2);
});
test('stale run ID cannot cancel or dispatch a newer run', async t => {
  const f = await fixture(t), old = f.hold();
  await f.request({ action: 'enqueue', items: [item('a')] });
  await assert.rejects(f.request({ action: 'next-step', ids: ['a'], expectedRunId: 'stale' }), /已变化/);
  assert.equal(f.cancelCalls(), 0); await f.queue.pause('s'); old.release();
});

test('next-step admission freezes the selected identity and repeated commands never cancel or re-admit', async t => {
 const f=await fixture(t), old=f.hold();
 const started=Promise.withResolvers(), release=Promise.withResolvers();
 f.setSteer(async (_id,row)=>{ f.steering.push(row);started.resolve();await release.promise;f.consumed.add(row.id); });
 await f.request({action:'enqueue',items:[item('a'),item('b')]});
 const command={action:'next-step',ids:['a'],expectedRunId:'run',commandId:'same',revision:f.queue.read('s').revision};
 await f.request(command);await started.promise;await f.request(command);
 for(const action of [{action:'edit',id:'a',content:'changed'},{action:'remove',id:'a'},{action:'reorder',ids:['b','a']}])
   await assert.rejects(f.request(action));
 await f.request({action:'clear'});
 assert.equal(f.cancelCalls(),0);assert.equal(f.steering.length,1);
 release.resolve();old.release();await f.idle();
 assert.equal(f.steering[0].content,'a');assert.deepEqual(f.calls,[]);
});

test('new inputs may append across consumption revisions without overwriting earlier messages',async t=>{
 const f=await fixture(t);await f.request({action:'pause'});
 const revision=f.queue.read('s').revision;
 await f.request({action:'enqueue',items:[item('a')]});
 await f.request({action:'enqueue',revision,items:[item('b')]});
 assert.deepEqual(f.queue.snapshot('s').items.map(row=>row.id),['a','b']);
 await assert.rejects(f.request({action:'edit',revision,id:'a',content:'stale edit'}),/更新/);
});

test('opening an editor pauses delivery before the running turn settles; only explicit send uses the saved edit',async t=>{
 const f=await fixture(t), old=f.hold();
 await f.request({action:'enqueue',items:[item('a','old text'),item('b')]});
 await f.request({action:'begin-edit',id:'a'});old.release();await f.idle();
 assert.equal(f.calls.length,0);
 await f.request({action:'edit',id:'a',content:'edited text'});await f.idle();assert.equal(f.calls.length,0);
 await f.request({action:'resume'});await f.idle();
 assert.equal(f.calls[0][0].content,'edited text');
});

for (const scenario of ['fifo', 'resume', 'stop']) {
  test(`direct prompt acquiring ownership during queue persistence preserves ${scenario}`, async t => {
    const f = await fixture(t);
    const entered = Promise.withResolvers();
    const update = f.store.updateSession.bind(f.store);
    let owner, intercepted = false;
    f.store.updateSession = async (...args) => {
      await update(...args);
      if (!intercepted && f.queue.read('s').items.some(row => row.state === 'dispatching')) {
        intercepted = true;
        owner = f.hold();
        entered.resolve();
      }
    };
    if (scenario === 'resume') await f.request({ action: 'pause' });
    await f.request({ action: 'enqueue', items: [item('a'), item('b')] });
    if (scenario === 'resume') await f.request({ action: 'resume' });
    await entered.promise;
    await f.queue.serial('s', () => {});
    assert.equal(f.calls.length, 0, 'new owner must not be raced by a queued prompt');
    assert.equal(f.cancelCalls(), 0, 'unobserved new owner must not be cancelled');
    assert.equal(f.queue.snapshot('s').paused, false);
    assert.ok(f.queue.snapshot('s').items.every(row => row.state === 'pending'));
    if (scenario === 'stop') await f.queue.pause('s');
    owner.release();
    await f.idle();
    if (scenario === 'stop') {
      assert.equal(f.calls.length, 0);
      assert.equal(f.queue.snapshot('s').paused, true);
      assert.equal(f.queue.snapshot('s').items.length, 2);
    } else {
      assert.deepEqual(f.calls.map(batch => batch.map(row => row.id)), [['a'], ['b']]);
      assert.equal(f.queue.snapshot('s').paused, false);
      assert.deepEqual(f.queue.snapshot('s').items, []);
    }
  });
}
test('resuming while idle does not cancel a direct owner appearing during persistence', async t => {
  const f = await fixture(t);
  await f.request({ action: 'pause' });
  await f.request({ action: 'enqueue', items: [item('a'), item('b')] });
  const update = f.store.updateSession.bind(f.store);
  let owner;
  f.store.updateSession = async (...args) => {
    await update(...args);
    if (!owner && !f.queue.read('s').paused) owner = f.hold();
  };
  await f.request({ action: 'resume' });
  assert.equal(f.cancelCalls(), 0);
  assert.equal(f.calls.length, 0);
  assert.equal(f.queue.snapshot('s').paused, false);
  owner.release(); await f.idle();
  assert.deepEqual(f.calls.map(batch => batch.map(row => row.id)), [['a'], ['b']]);
});
