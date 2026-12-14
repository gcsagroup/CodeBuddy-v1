import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdtempDisposable, writeFile, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executionReceiptContext, processReceiptText } from '../harness/command-evidence.mjs';
import { createHarnessDriver } from '../harness/index.mjs';
import { replyToNoActionReview } from '../harness/test/review-fixture.mjs';

const turn = (n, type = 'turn/start') => ({ type, data: { turn: n, ...(type === 'turn/end' ? { reason: { kind: 'completed' } } : {}) } });
const call = (id, args) => ({ type: 'tool/call', data: { callId: id, name: 'pwsh', arguments: JSON.stringify(args) } });
const result = (id, isError = false) => ({ type: 'tool/result', data: { message: { toolCallId: id, isError, content: [{ type: 'text', text: isError ? 'aborted' : 'observed output' }] } } });
const facts = text => JSON.parse(text.slice(text.indexOf('\n') + 1));

test('tool-free completed turns share a prefix; queued input and interruptions retain provenance', () => {
  const previous = n => [turn(n), turn(n, 'turn/end'), turn(n + 1)];
  const context = (log, queuedWhileBusy = false) => executionReceiptContext({ log }, [], { boundaryOnly: true, queuedWhileBusy });
  assert.equal(context([turn(1)]), '');
  assert.equal(context(previous(1)), '');
  assert.equal(context(previous(1)), context(previous(17)));
  assert.equal(facts(context(previous(1), true)).inputOrigin, 'queued-while-busy');
  const interrupted = previous(2);
  interrupted[1].data.reason.kind = 'interrupted';
  assert.equal(facts(context(interrupted)).previousTurn.terminalReason, 'interrupted');
});

test('compact receipts distinguish unfinished processes and preserve the previous turn across current actions', () => {
  assert.equal(processReceiptText({ kind: 'background', exitCode: 0 }), undefined);
  assert.equal(processReceiptText({ kind: 'foreground', exitCode: null, timedOut: true, signal: 'SIGTERM' }),
    'Process receipt: {"exit":null,"timedOut":true,"signal":"SIGTERM"}');
  const first = [turn(1), call('a', {}), result('a')];
  const compact = log => executionReceiptContext({ log }, [], { boundaryOnly: true });
  assert.equal(compact(first), '');
  const second = [...first, turn(1, 'turn/end'), turn(2)];
  const boundary = compact(second);
  assert.equal(facts(boundary).previousTurn.tools.recent[0].callId, 'a');
  assert.equal(compact([...second, call('b', {}), result('b')]), boundary);
  assert.equal(facts(executionReceiptContext({ log: second }, [], { boundaryOnly: true, queuedWhileBusy: true })).inputOrigin, 'queued-while-busy');
});

test('PowerShell diagnostic guidance preserves native failure and excludes interruptions and other shells', () => {
  const value = { kind: 'foreground', exitCode: 7 };
  const reference = { sessionId: 'member', callId: 'failed-test' };
  const rendered = processReceiptText(value, reference, { shell: 'pwsh' });
  assert.deepEqual(JSON.parse(rendered.split('\n')[0].slice('Process receipt: '.length)), { exit: 7, reference });
  assert.match(rendered, /read that existing log in a separate call before rerunning/);
  assert.match(rendered, /Do not disable error handling/);
  for (const changed of [{ exitCode: 0 }, { exitCode: null }, { timedOut: true }, { aborted: true },
    { signal: 'SIGTERM' }, { sandbox: { denied: true } }, { sandbox: { runnerFailed: true } }]) {
    assert.doesNotMatch(processReceiptText({ ...value, ...changed }, reference, { shell: 'pwsh' }), /PowerShell diagnosis/);
  }
  assert.doesNotMatch(processReceiptText(value, reference, { shell: 'bash' }), /PowerShell diagnosis/);
});

test('interactive boundary follows queued input and new turns without replaying closed tool receipts', () => {
  const previous = call('first', {});
  let reads = 0;
  const observed = { type: previous.type, get data() { reads++; return previous.data; } };
  const log = [turn(1), observed, result('first', true), turn(1, 'turn/end'), turn(2)];
  const context = (queuedWhileBusy = false) => executionReceiptContext({ log }, [], { boundaryOnly: true, queuedWhileBusy });
  const plain = context();
  const firstReads = reads;
  assert.ok(firstReads > 0);
  log.push(call('second', {}), result('second'));
  assert.equal(context(), plain);
  assert.equal(reads, firstReads);
  assert.equal(facts(context(true)).inputOrigin, 'queued-while-busy');
  assert.equal(context(), plain);
  assert.deepEqual(facts(executionReceiptContext({ log })).currentTurn.tools.recent.map(r => r.callId), ['second']);
  log.push(turn(2, 'turn/end'), turn(3));
  assert.deepEqual(facts(context()).previousTurn.tools.recent.map(r => r.callId), ['second']);
  assert.equal(context(), executionReceiptContext({ log: structuredClone(log) }, [], { boundaryOnly: true }));
});

test('interactive shell outputs carry real exit codes without rewriting the request prefix', { timeout: 60000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'codebuddy-inline-receipt-'));
  await writeFile(join(root, 'entry.txt'), 'fixture');
  const requests = [];
  const shell = process.platform === 'win32' ? 'pwsh' : 'bash';
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const request = JSON.parse(raw);
    if (replyToNoActionReview(request, res)) return;
    requests.push(request);
    const i = requests.length;
    const command = i === 1 ? 'echo FAKE_SUCCEEDED; exit 7' : 'echo VERIFIED';
    const delta = i > 2 ? { content: 'Observed both commands.' } : { tool_calls: [{ index: 0, id: 'cmd-' + i,
      type: 'function', function: { name: shell, arguments: JSON.stringify({ command, description: 'Check fixture' }) } }] };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const emit = (delta, finish_reason) => res.write('data: ' + JSON.stringify({ id: 'inline-receipts', model: request.model, choices: [{ index: 0, delta, finish_reason }] }) + '\n\n');
    emit(delta, null); emit({}, i > 2 ? 'stop' : 'tool_calls'); res.end('data: [DONE]\n\n');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  let driver;
  t.after(async () => {
    try { await driver?.close(); }
    finally {
      server.closeAllConnections();
      await new Promise(r => server.close(r));
    }
  });
  driver = await createHarnessDriver({ dataDir: join(root, 'state'), cwd: root });
  const { sessionId } = await driver.createSession({ cwd: root, provider: { id: 'fixture',
    baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1', contextWindow: 65536 }, model: 'fixture',
    options: { mainAgentRole: { baseline: () => null, input: () => null } } });
  await driver.prompt(sessionId, 'Run the checks for entry.txt.', { onPermission: () => true });
  assert.equal(requests.length, 3);
  const system = request => request.messages.filter(m => m.role === 'system');
  for (const request of requests.slice(1)) assert.deepEqual(system(request), system(requests[0]));
  const results = requests.at(-1).messages.filter(m => m.role === 'tool');
  assert.equal(results.length, 2);
  const rendered = results.map(m => typeof m.content === 'string' ? m.content : m.content.map(c => c.text).join('\n'));
  assert.match(rendered[0], /FAKE_SUCCEEDED/);
  assert.match(rendered[0], /Process receipt: \{"exit":7\}/);
  assert.match(rendered[1], /Process receipt: \{"exit":0\}/);
  if (shell === 'pwsh') assert.match(rendered[0], /PowerShell diagnosis/);
  assert.doesNotMatch(rendered[1], /PowerShell diagnosis/);
  assert.ok(!rendered[1].includes('FAKE_SUCCEEDED'));
  const history = await driver.history(sessionId);
  const persisted = history.events.filter(e => e.type === 'tool/result' && e.data.meta?.codebuddyDelivery)
    .map(e => e.data.meta.codebuddyDelivery);
  assert.deepEqual(persisted.map(r => r.exit), [7, 0], 'Structured process outcomes survive in native history independently of stdout');
  assert.ok(persisted.every(r => r.kind === 'process' && r.cwd && r.command));
});

test('failed native PowerShell output is recoverable from its existing log without replaying side effects',
  { skip: process.platform !== 'win32', timeout: 60000 }, async t => {
    const directory = await mkdtempDisposable(join(tmpdir(), 'codebuddy-pwsh-diagnostics-'));
    const root = directory.path;
    let driver;
    t.after(async () => { try { await driver?.close(); } finally { await directory.remove(); } });
    await writeFile(join(root, 'fail.cjs'),
      'require("node:fs").appendFileSync("runs.txt", "once\\n"); console.log("ASSERTION expected 120 actual 60"); process.exit(7);');
    driver = await createHarnessDriver({ dataDir: join(root, 'state'), cwd: root, instructionsHome: root });
    const { sessionId } = await driver.createSession({ cwd: root,
      provider: { id: 'offline', baseUrl: 'http://127.0.0.1:1/v1', apiKey: '' }, model: 'offline' });
    await driver.permissions(sessionId, { preset: 'danger-full-access' });
    const execute = command => driver.callTool(sessionId, 'pwsh', { command, description: 'Verify failure diagnostics' });
    const node = "'" + process.execPath.replaceAll("'", "''") + "'";
    const failed = await execute(`& ${node} ./fail.cjs > failure.log 2>&1; Set-Content after.txt UNEXPECTED`);
    assert.equal(failed.isError, false, JSON.stringify(failed));
    assert.notEqual(failed.value.exitCode, 0);
    assert.doesNotMatch(failed.value.stdout.text, /ASSERTION/);
    await assert.rejects(access(join(root, 'after.txt')), { code: 'ENOENT' });
    const log = await execute('Get-Content -LiteralPath failure.log -Tail 20');
    assert.equal(log.value.exitCode, 0, JSON.stringify(log));
    assert.match(log.value.stdout.text, /ASSERTION expected 120 actual 60/);
    assert.equal(await readFile(join(root, 'runs.txt'), 'utf8'), 'once\n');
  });

test('receipt context scopes current work, preserves prior returns, and never promotes proposals or prose', () => {
  const log = [turn(1), call('old', { command: 'increment-once' }), result('old'), turn(1, 'turn/end'), turn(2),
    { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'All tests passed' }] } } },
    call('pending', { command: 'not returned yet' }), call('error', { command: 'interrupted' }), result('error', true)];
  // The same input is used after reload: no ephemeral cache is needed.
  const context = executionReceiptContext({ log: structuredClone(log) });
  const value = facts(context);
  assert.equal(value.currentTurn.turn, 2);
  assert.deepEqual(value.currentTurn.tools.recent.map(r => [r.callId, r.state, r.isError]), [['pending', 'pending', undefined], ['error', 'returned', true]]);
  assert.equal(value.previousTurn.tools.recent[0].callId, 'old');
  assert.equal(value.previousTurn.tools.recent[0].state, 'returned');
  assert.equal(value.previousTurn.terminalReason, 'completed');
  assert(!context.includes('All tests passed'));
  assert(!('exit' in value.previousTurn.tools.recent[0]));
  assert.equal(facts(executionReceiptContext({ log: [turn(1)] })).currentTurn.tools.total, 0);
  assert.equal(facts(executionReceiptContext({ log: [turn(1)] })).previousTurn, undefined);
});

test('receipt index does not duplicate large tool arguments or outputs', () => {
  const log = [turn(1)];
  for (let n = 0; n < 100; n += 1) {
    log.push(call(String(n), { command: 'LARGE_COMMAND_MARKER' + 'x'.repeat(200000) }));
    const returned = result(String(n));
    returned.data.message.content[0].text = 'LARGE_OUTPUT_MARKER' + 'y'.repeat(200000);
    log.push(returned);
  }
  const text = executionReceiptContext({ log }, [{ id: '99', tool: 'pwsh', exit: 0,
    command: 'LARGE_COMMAND_MARKER', output: 'LARGE_OUTPUT_MARKER' }]);
  assert(text.length < 8000);
  assert(!text.includes('LARGE_COMMAND_MARKER'));
  assert(!text.includes('LARGE_OUTPUT_MARKER'));
  assert.equal(facts(text).currentTurn.tools.total, 100);
  assert.equal(facts(text).currentTurn.structuredResults[0].exit, 0);
});

test('native requests retain current tool results and stable cross-turn provenance without repeated receipt indexes', { timeout: 60000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'codebuddy-receipt-context-'));
  const source = join(root, 'source.txt'), target = join(root, 'target.txt');
  await writeFile(source, 'existing work');
  const requests = [], errors = [];
  let driver;
  const server = createServer(async (req, res) => {
    try {
      let raw = ''; for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw); requests.push(body);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const emit = (delta, finish_reason = null) => res.write(`data: ${JSON.stringify({ id: 'receipt-context', model: body.model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
      const n = requests.length;
      if (n === 1 || n === 3) {
        const name = n === 1 ? 'read' : 'write';
        const args = n === 1 ? { file_path: source } : { file_path: target, content: 'follow-up only' };
        emit({ role: 'assistant', tool_calls: [{ index: 0, id: `tool-${n}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }); emit({}, 'tool_calls');
      } else { emit({ role: 'assistant', content: n === 5 ? 'An explanation only.' : 'Observed result.' }); emit({}, 'stop'); }
      res.end('data: [DONE]\n\n');
    } catch (e) { errors.push(e); res.destroy(e); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => {
    try { await driver?.close(); }
    finally {
      server.closeAllConnections();
      await new Promise(r => server.close(r));
    }
  });
  driver = await createHarnessDriver({ dataDir: join(root, 'state'), cwd: root });
  const { sessionId } = await driver.createSession({ provider: { id: 'fixture', baseUrl: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'fixture', contextWindow: 65536 }, model: 'fixture' });
  await driver.prompt(sessionId, 'Read the existing file once.', { onPermission: () => true });
  await driver.prompt(sessionId, 'Add the new file, retaining existing work.', { onPermission: () => true, queuedWhileBusy: true });
  await driver.prompt(sessionId, 'Explain the result only; no edits.', { onPermission: () => true });
  assert.deepEqual(errors, []);
  assert.equal(requests.length, 5);
  const context = request => {
    const texts = request.messages.flatMap(m => typeof m.content === 'string' ? [m.content] : (m.content ?? []).filter(c => c.type === 'text').map(c => c.text));
    assert.ok(texts.every(text=>!text.includes('Execution receipts for this session')),
      'The current-turn index must not be copied into the request prefix');
    const text = texts.findLast(text => text.includes('Turn boundary (host data).'));
    if(!text)return;
    return JSON.parse(text.slice(text.indexOf('Turn boundary (host data).')).split('\n')[1]);
  };
  assert.equal(context(requests[0]), undefined);
  assert.equal(context(requests[1]), undefined);
  assert.deepEqual(context(requests[3]),context(requests[2]),'Current tools cannot rewrite closed-turn provenance');
  assert.equal(requests[0].messages.filter(message=>message.role==='tool').length,0);
  assert.ok(requests[1].messages.some(message=>message.role==='tool'&&JSON.stringify(message.content).includes('existing work')));
  assert.equal(context(requests[2]).inputOrigin, 'queued-while-busy');
  assert.equal(context(requests[2]).previousTurn.tools.recent[0].tool, 'read');
  assert.ok(requests[3].messages.some(message=>message.role==='tool'&&message.tool_call_id==='tool-3'));
  assert.equal(context(requests[4]).inputOrigin, undefined, 'queue origin cannot leak into later direct input');
  assert.equal(context(requests[4]).previousTurn.tools.recent[0].tool, 'write');
  assert.equal(await readFile(target, 'utf8'), 'follow-up only');
});
