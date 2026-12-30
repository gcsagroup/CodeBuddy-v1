import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createHarnessDriver } from '../harness/index.mjs';
import { Compat } from '../compat.mjs';

async function fixture(t, preset, { readFirst = false, queuedWrite = false } = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'cb-supplement-review-')));
  const once = join(root, 'once.txt'), extra = join(root, 'extra.md');
  const queued = join(root, 'queued.md');
  if (readFirst) await writeFile(once, 'SOURCE\n');
  let step = 0, driver;
  const failures = [];
  const server = createServer(async (req, res) => {
    try {
      let raw = ''; for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      const actions = readFirst ? [['read', { file_path: once }], ['write', { file_path: extra, content: '# Report\n' }]] : [ ['write', { file_path: once, content: 'ONCE\n' }],
        ['write', { file_path: once, content: 'ONCE\nONCE\n' }],
        ['read', { file_path: once }], ['write', { file_path: extra, content: 'QUEUE-OK' }] ];
      const action = step === 6 ? ['write', queuedWrite
        ? { file_path: queued, content: '# Queued report\n' }
        : { file_path: once, content: 'ONCE\nONCE\n' }] : actions[step];
      step++;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const emit = (delta, finish_reason) => res.write(`data: ${JSON.stringify({ id: randomUUID(), model: body.model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
      if (action) {
        emit({ role: 'assistant', tool_calls: [{ index: 0, id: randomUUID(), type: 'function', function: { name: action[0], arguments: JSON.stringify(action[1]) } }] });
        emit({}, 'tool_calls');
      } else { emit({ role: 'assistant', content: 'Fixture answer.' }); emit({}, 'stop'); }
      res.end('data: [DONE]\n\n');
    } catch (error) { failures.push(error); res.destroy(error); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { await driver?.close(); server.closeAllConnections(); await new Promise(r => server.close(r)); });
  driver = await createHarnessDriver({ dataDir: join(root, 'state'), cwd: root });
  const { sessionId } = await driver.createSession({ provider: { id: 'fixture', baseUrl: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'fixture' }, model: 'fixture' });
  if (preset) await driver.permissions(sessionId, { cwd: root, preset });
  let first = true;
  const start = (onPermission, queuedWhileBusy = false, onToolPolicy = () => ({ kind: 'allow' })) => driver.prompt(sessionId, 'Write once.', {
    queuedWhileBusy,
    onToolPolicy, onPermission,
    onToolStart: async () => { if (first) { first = false; await driver.steer(sessionId, 'Also create extra, preserving existing work.'); } },
  });
  return { root, once, extra, queued, driver, sessionId, start, failures };
}

test('workspace writes keep their original permission after native steering and retain prior receipts', { timeout: 30000 }, async t => {
  const f = await fixture(t, 'workspace-write');
  await f.start(() => { throw Error('steering must not add approval to an allowed operation'); }, true);
  assert.equal(await readFile(f.once, 'utf8'), 'ONCE\nONCE\n');
  assert.equal(await readFile(f.extra, 'utf8'), 'QUEUE-OK');
  const history = await f.driver.history(f.sessionId);
  assert.equal(history.events.filter(e => e.type === 'user/message' && e.data.source?.kind === 'user').length, 2);
  assert.equal(history.events.filter(e => e.type === 'tool/result').length, 4, 'steering retains actual tool receipts');
  await f.driver.prompt(f.sessionId, 'A new ordinary request.', { onPermission: () => { throw Error('prior supplement leaked'); } });
  await f.driver.prompt(f.sessionId, 'Repeat intentionally.', { onPermission: () => { throw Error('ordinary intentional repeat must not inherit review'); } });
  assert.equal(await readFile(f.once, 'utf8'), 'ONCE\nONCE\n');
  assert.deepEqual(f.failures, []);
});

test('full access preserves allowed Markdown creation after native steering', { timeout: 30000 }, async t => {
  const f = await fixture(t, 'danger-full-access', { readFirst: true });
  await f.start(() => { throw Error('full access must not request approval for an allowed file write'); });
  assert.equal(await readFile(f.extra, 'utf8'), '# Report\n',
    'A supplemental user message must not remove the native full-access write capability');
  assert.deepEqual(f.failures, []);
});

test('approval:never still rejects an explicit host approval requirement after steering', { timeout: 30000 }, async t => {
  const f = await fixture(t, 'danger-full-access');
  await f.start(() => { throw Error('never mode must not ask'); }, false,
    call => ({ kind: call.arguments.file_path === f.extra ? 'ask' : 'allow' }));
  assert.equal(await readFile(f.once, 'utf8'), 'ONCE\nONCE\n');
  await assert.rejects(readFile(f.extra), { code: 'ENOENT' });
  assert.match(JSON.stringify(await f.driver.history(f.sessionId)), /APPROVAL_UNAVAILABLE/);
});

test('a queued native turn keeps full-access writes without an impossible approval', { timeout: 30000 }, async t => {
  const f = await fixture(t, 'danger-full-access', { queuedWrite: true });
  const onPermission = () => { throw Error('an allowed queued file write must not ask in never mode'); };
  await f.start(onPermission);
  await f.driver.prompt(f.sessionId, 'An ordinary explanation.');
  await f.driver.prompt(f.sessionId, 'Create the queued report.', { queuedWhileBusy: true, onPermission });
  assert.equal(await readFile(f.queued, 'utf8'), '# Queued report\n');
  assert.deepEqual(f.failures, []);
});

test('steering under never does not override explicit deny or cancel', { timeout: 30000 }, async t => {
  for (const kind of ['deny', 'cancel']) await t.test(kind, async t => {
    const f = await fixture(t, 'danger-full-access', { readFirst: true });
    await f.start(() => { throw Error('no approval is available'); }, false,
      call => call.name === 'write' ? { kind, ...(kind === 'deny' ? { reason: 'Fixture explicit deny' } : {}) } : { kind: 'allow' });
    await assert.rejects(readFile(f.extra), { code: 'ENOENT' });
    assert.equal(await readFile(f.once, 'utf8'), 'SOURCE\n');
  });
});

test('a read-only root retains its file sandbox after steering without an extra confirmation', { timeout: 30000 }, async t => {
  const f = await fixture(t, 'read-only', { readFirst: true });
  assert.equal((await f.driver.permissions(f.sessionId)).approvalPolicy, 'ask');
  let confirmations = 0;
  await f.start(() => { confirmations++; return true; });
  assert.equal(confirmations, 0, 'Steering cannot replace the native file boundary with an approval');
  await assert.rejects(readFile(f.extra), { code: 'ENOENT' });
  assert.equal(await readFile(f.once, 'utf8'), 'SOURCE\n');
  assert.match(JSON.stringify(await f.driver.history(f.sessionId)), /FS_SANDBOX_DENIED/);
});

test('queued follow-up admitted as a later native turn retains the original allowed policy', { timeout: 30000 }, async t => {
  const f = await fixture(t, 'workspace-write', { queuedWrite: true });
  await f.start(call => call.arguments.file_path === f.extra);
  await f.driver.prompt(f.sessionId, 'Ordinary explanation.');
  let confirmations = 0;
  await f.driver.prompt(f.sessionId, 'Previously queued follow-up.', {
    queuedWhileBusy: true, onToolPolicy: () => ({ kind: 'allow' }),
    onPermission: () => { confirmations++; return false; },
  });
  assert.equal(confirmations, 0);
  assert.equal(await readFile(f.queued, 'utf8'), '# Queued report\n');
});

test('an explicit host ask still needs a decision after steering and rejection preserves prior effects', { timeout: 30000 }, async t => {
  const f = await fixture(t, 'workspace-write');
  let confirmations = 0;
  await f.start(call => { confirmations++; assert.equal(call.arguments.file_path, f.extra); return false; }, false,
    call => ({ kind: call.arguments.file_path === f.extra ? 'ask' : 'allow' }));
  assert.equal(confirmations, 1);
  assert.equal(await readFile(f.once, 'utf8'), 'ONCE\nONCE\n');
  await assert.rejects(readFile(f.extra), { code: 'ENOENT' });
});

test('cancelling an explicit approval after steering never executes its proposal', { timeout: 30000 }, async t => {
  const f = await fixture(t);
  const asked = Promise.withResolvers();
  const running = f.start(call => { asked.resolve(); return new Promise(resolve => call.signal.addEventListener('abort', () => resolve(false), { once: true })); }, false,
    call => ({ kind: call.arguments.file_path === f.extra ? 'ask' : 'allow' }));
  await asked.promise;
  await f.driver.cancel(f.sessionId);
  assert.equal((await running).stopReason, 'cancelled');
  assert.equal(await readFile(f.once, 'utf8'), 'ONCE\nONCE\n');
  await assert.rejects(readFile(f.extra), { code: 'ENOENT' });
});

test('Compat preserves an applicable session grant even with an obsolete supplemental marker', async () => {
  const scope = { owner: {}, tool: {}, isCurrent: () => true };
  const host = Object.assign(Object.create(Compat.prototype), {
    store: { readSession: () => ({}), read: () => ({}) },
    toolAvailable: async () => true,
  });
  const proposal = { id: 'call', name: 'write', arguments: { file_path: 'once.txt', content: 'duplicate' },
    sessionApproval: scope, supplementReview: { receipts: [{ path: 'once.txt' }] } };
  const connection = { ask: async () => { throw Error('An applicable existing grant must be reused'); } };
  const invoke = () => host.approveTool({ id: 'session' }, proposal, connection, new AbortController().signal);
  const grant = host.toolGrant(proposal);
  grant.allowed = true;
  assert.equal(await invoke(), true);
  grant.allowed = false;
  host.businessApprovalClients = new WeakMap([[connection, 2]]);
  scope.business = { identity: {}, isCurrent: () => true, presentation: {
    version: 2, id: 'fixture-files', name: 'Fixture files', description: 'Fixture only', tools: ['write', 'edit'],
  } };
  host.businessGrant(proposal).allowed = true;
  assert.equal(await invoke(), true);
});

test('Compat offers normal session approval after steering but retains explicit ask and scope checks', async () => {
  let current = true, rule;
  const grant = { allowed: false };
  const scope = { isCurrent: () => current };
  const host = Object.assign(Object.create(Compat.prototype), {
    store: { readSession: () => ({}), read: () => ({ toolPermissions: { write: rule } }) },
    toolAvailable: async () => true, toolGrant: () => grant, businessGrant: () => undefined,
  });
  const proposal = { id: 'call', name: 'write', arguments: { file_path: 'once.txt', content: 'new' },
    sessionApproval: scope, supplementReview: { receipts: [{ path: 'once.txt' }] } };
  const questions = [];
  const connection = { ask: async (_, q) => {
    questions.push(q);
    return { outcome: { outcome: 'selected', optionId: rule === 'ask_before' ? 'reject_once' : 'allow_always' } };
  } };
  const invoke = () => host.approveTool({ id: 'session' }, proposal, connection, new AbortController().signal);
  assert.equal(await invoke(), true);
  assert.deepEqual(questions[0].options.map(o => o.kind), ['allow_once', 'allow_always', 'reject_once']);
  assert.doesNotMatch(JSON.stringify(questions[0].toolCall.content ?? []), /previousReceipts/);
  assert.equal(await invoke(), true);
  assert.equal(questions.length, 1, 'The chosen session grant applies to later operations');
  rule = 'ask_before';
  assert.equal(await invoke(), false, 'An explicit ask rule takes precedence over the grant');
  assert.deepEqual(questions[1].options.map(o => o.kind), ['allow_once', 'reject_once']);
  rule = 'never_allow';
  assert.equal(await invoke(), false);
  rule = undefined; current = false;
  assert.equal(await invoke(), false, 'An expired scope cannot reuse the grant');
  assert.equal(questions.length, 2);
});

test('an unknown approval outcome does not authorize or automatically replay a supplemental effect', { timeout: 30000 }, async t => {
  const f = await fixture(t);
  await f.start(() => { throw new Error('Approval transport disconnected before a decision'); }, false,
    call => ({ kind: call.arguments.file_path === f.extra ? 'ask' : 'allow' }));
  assert.equal(await readFile(f.once, 'utf8'), 'ONCE\nONCE\n');
  await assert.rejects(readFile(f.extra), { code: 'ENOENT' });
  assert.deepEqual(f.failures, []);
});
