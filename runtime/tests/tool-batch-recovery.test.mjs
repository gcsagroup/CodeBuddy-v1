import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createHarnessDriver } from '../harness/index.mjs';
const TOOL_CALL_REPETITION_CODE = 'TOOL_CALL_REPETITION';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'codebuddy-batch-recovery-'));
  const requests = new Map();
  let driver, effects = 0;
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const part of req) raw += part;
    const body = JSON.parse(raw);
    const marker = body.messages.filter(m => m.role === 'user').map(m =>
      typeof m.content === 'string' ? m.content : (m.content ?? []).map(p => p.text ?? '').join('\n'))
      .find(text => /^BATCH_CASE_/.test(text))?.match(/^BATCH_CASE_(recover|boundary|persistent|invalid|cancel|parent|staged|interrupted|overflowbatch|overflow)/)?.[1];
    assert.ok(marker);
    const seen = requests.get(marker) ?? []; seen.push(body); requests.set(marker, seen);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const emit = (delta, finish_reason = null) => res.write('data: ' + JSON.stringify({ id: 'batch-fixture',
      ...(finish_reason === 'length' ? { usage: { prompt_tokens: 10, completion_tokens: 32768, total_tokens: 32778 } } : {}),
      choices: [{ index: 0, delta, finish_reason }] }) + '\n\n');
    if (marker === 'overflow' && seen.length === 1) {
      emit({ reasoning_content: 'A long analysis that reached the provider output limit.' });
      emit({}, 'length');
    } else if (marker === 'parent') {
      if (seen.length === 1) {
        emit({ tool_calls: [{ index: 0, id: 'delegate-child', type: 'function', function: { name: 'subagent',
          arguments: JSON.stringify({ description: 'Isolated batch recovery member', prompt: 'BATCH_CASE_recover' }) } }] });
        emit({}, 'tool_calls');
      } else { emit({ content: 'Member work observed.' }); emit({}, 'stop'); }
    } else if (marker === 'staged' ? effects === 80 : body.messages.some(m => m.role === 'tool')) {
      emit({ content: 'Artifacts delivered.' }); emit({}, 'stop');
    } else {
      const total = marker === 'staged' ? seen.length === 1 ? 80 : Math.min(5, 80 - effects)
        : marker === 'interrupted' ? seen.length === 1 ? 30 : 1
        : marker === 'boundary' ? 96 : marker === 'overflow' || marker === 'recover' && seen.length > 1 ? 1 : 152;
      for (let i = 0; i < total; i++) {
        // Separate frames exercise the same streamed call sequence as the real
        // 152-proposal failure, but effects are isolated writes, never commands.
        emit({ tool_calls: [{ index: i, id: `call-${seen.length}-${i}`, type: 'function', function: {
          name: marker === 'staged' ? 'increment' : marker === 'boundary' && i >= 48 ? 'read' : 'write', arguments: marker === 'invalid' && seen.length > 1 && i === 0 ? '{"unknown":true}' : marker === 'staged' ? '{}'
            : JSON.stringify({ file_path: marker === 'boundary' ? `out-${i % 48}.txt`
                : marker === 'interrupted' && seen.length === 1 ? `discarded-${i}.txt` : 'recovered.txt',
              ...(marker === 'boundary' && i >= 48 ? {} : { content: marker === 'overflowbatch' ? `effect-${i}` : 'one confirmed effect' }) }),
        } }] });
      }
      if (marker === 'interrupted' && seen.length === 1) return; // Actual stream idle timeout, before commit.
      emit({}, marker === 'overflowbatch' && seen.length === 1 ? 'length' : 'tool_calls');
    }
    res.end('data: [DONE]\n\n');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  driver = await createHarnessDriver({ dataDir: join(root, 'state'), cwd: root });
  t.after(async () => {
    await driver.close(); server.closeAllConnections(); await new Promise(r => server.close(r));
    assert.ok(resolve(root).startsWith(resolve(tmpdir()) + sep)); await rm(root, { recursive: true, force: true });
  });
  const session = async (retryPolicy = { mode: 'normal', maxRetries: 2, backoff: { initialDelayMs: 1, maxDelayMs: 1, jitterRatio: 0 } }) => {
    const { sessionId } = await driver.createSession({ cwd: root, provider: {
      id: 'batch-fixture', baseUrl: `http://127.0.0.1:${server.address().port}/v1`, retryPolicy,
    }, model: 'fixture', options: { tools: [{ name: 'increment', description: 'Increment isolated fixture counter once',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute: async () => ({ count: ++effects }) }] } });
    return sessionId;
  };
  return { root, driver, session, requests, get effects() { return effects; } };
}

test('native retry replaces a rejected 152-call batch with one actual effect and visible feedback', { timeout: 20000 }, async t => {
  const f = await fixture(t), id = await f.session();
  await f.driver.prompt(id, 'BATCH_CASE_recover', { onPermission: () => true });
  const history = await f.driver.history(id), requests = f.requests.get('recover');
  assert.equal(await readFile(join(f.root, 'recovered.txt'), 'utf8'), 'one confirmed effect');
  assert.equal(history.events.filter(e => e.type === 'tool/call').length, 1, 'Rejected batch has no effects');
  assert.deepEqual(history.events.filter(e => e.type === 'llm/retry').map(e => e.data.failure.code), [TOOL_CALL_REPETITION_CODE]);
  assert.match(JSON.stringify(requests[1].messages), /entire batch was rejected BEFORE execution/);
  const feedback = requests[1].messages.map(m => typeof m.content === 'string' ? m.content : '').join('\n');
  assert.match(feedback, /Rejected proposal diagnostics/);
  assert.match(feedback, /"tool":"write"/);
  assert.match(feedback, /recovered.txt/);
  assert.match(feedback, /"count":7/, 'Seven complete rejected calls preceded detection of the eighth');
  assert.ok(!requests[1].messages.some(m => m.role === 'tool'), 'Failed proposals never become fabricated tool receipts');
  assert.doesNotMatch(JSON.stringify(requests[2].messages), /entire batch was rejected BEFORE execution/, 'Recovery hint expires after success');
  assert.equal(requests.length, 3);
});

test('reasoning-only output exhaustion recovers on the same model with bounded-step guidance', { timeout: 20000 }, async t => {
  const f = await fixture(t), id = await f.session();
  await f.driver.prompt(id, 'BATCH_CASE_overflow', { onPermission: () => true });
  const history = await f.driver.history(id), requests = f.requests.get('overflow');
  assert.equal(await readFile(join(f.root, 'recovered.txt'), 'utf8'), 'one confirmed effect');
  assert.equal(history.events.filter(e => e.type === 'tool/call').length, 1);
  assert.ok(history.events.some(e => e.type === 'assistant/attempt' && JSON.stringify(e.data.stream).includes('OUTPUT_LIMIT_REACHED')),
    'The native output-limit recovery must retain the failed attempt');
  assert.match(JSON.stringify(requests[1].messages), /one bounded implementation or check/);
  assert.doesNotMatch(JSON.stringify(requests[2].messages), /previous response exhausted its output limit/);
  assert.equal(new Set(requests.map(r => r.model)).size, 1);
  assert.equal(requests.length, 3);
});

test('a timed-out multi-call generation receives staging feedback before retry and never replays proposals', { timeout: 20000 }, async t => {
  const require = createRequire(new URL('../harness/package.json', import.meta.url));
  const { PiAiAdapter } = await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-llm-pi-ai')).href);
  const profileOf = PiAiAdapter.prototype.profileOf;
  t.mock.method(PiAiAdapter.prototype, 'profileOf', function (...args) {
    return { ...profileOf.apply(this, args), streamIdleTimeoutMs: 250 };
  });
  const f = await fixture(t), id = await f.session();
  await f.driver.prompt(id, 'BATCH_CASE_interrupted', { onPermission: () => true });
  const history = await f.driver.history(id), requests = f.requests.get('interrupted');
  assert.deepEqual(history.events.filter(e => e.type === 'llm/retry').map(e => e.data.failure.code), ['TIMEOUT']);
  assert.equal(history.events.filter(e => e.type === 'tool/call').length, 1);
  assert.equal((await readdir(f.root)).filter(name => name.startsWith('discarded-')).length, 0);
  assert.equal(await readFile(join(f.root, 'recovered.txt'), 'utf8'), 'one confirmed effect');
  assert.match(JSON.stringify(requests[1].messages), /failed before tool execution/);
  assert.match(JSON.stringify(requests[1].messages), /smaller stages/);
  assert.ok(!requests[1].messages.some(m => m.role === 'tool'));
  assert.doesNotMatch(JSON.stringify(requests[2].messages), /failed before tool execution/);
  assert.equal(requests.length, 3);
});

test('96 legitimate calls automatically drain through native scheduling without rejection', { timeout: 20000 }, async t => {
  const f = await fixture(t), id = await f.session();
  await f.driver.prompt(id, 'BATCH_CASE_boundary', { onPermission: () => true });
  const history = await f.driver.history(id);
  assert.equal(history.events.filter(e => e.type === 'tool/call').length, 96);
  assert.equal(history.events.filter(e => e.type === 'llm/retry').length, 0);
  assert.equal((await readdir(f.root)).filter(name => name.startsWith('out-')).length, 48);
  const results = history.events.filter(e => e.type === 'tool/result');
  assert.equal(results.length, 96);
  assert.ok(results.every(e => !e.data.message.isError), 'Native barriers preserve write-before-read dependencies');
});

test('intentional 80 identical effects finish in stages after recovery without omissions or replay', { timeout: 30000 }, async t => {
  const f = await fixture(t), id = await f.session();
  await f.driver.prompt(id, 'BATCH_CASE_staged: perform exactly 80 increments, continuing automatically', { onPermission: () => true });
  const history = await f.driver.history(id);
  assert.equal(f.effects, 80);
  assert.equal(history.events.filter(e => e.type === 'tool/call').length, 80);
  assert.equal(history.events.filter(e => e.type === 'llm/retry').length, 1);
  assert.equal(history.events.filter(e => e.type === 'user/message' && e.data.source?.kind === 'user').length, 1);
  assert.match(JSON.stringify(f.requests.get('staged')[1].messages), /ALL requested work/);
  assert.equal(history.events.findLast(e => e.type === 'turn/end').data.reason.kind, 'completed');
});

test('a child recovers its batch in place and reports back without a new parent input', { timeout: 20000 }, async t => {
  const f = await fixture(t), id = await f.session();
  await f.driver.prompt(id, 'BATCH_CASE_parent', { onPermission: () => true });
  const members = await f.driver.listSubagentChildren(id);
  assert.equal(members.length, 1);
  const child = await f.driver.history(members[0].id), parent = await f.driver.history(id);
  assert.deepEqual(child.events.filter(e => e.type === 'llm/retry').map(e => e.data.failure.code), [TOOL_CALL_REPETITION_CODE], JSON.stringify({
    requests: [...f.requests].map(([key, value]) => [key, value.length]),
    childRetries: child.events.filter(e => e.type === 'llm/retry').map(e => e.data),
  }));
  assert.equal(child.events.filter(e => e.type === 'tool/call').length, 1);
  assert.equal(child.events.findLast(e => e.type === 'turn/end').data.reason.kind, 'completed');
  assert.equal(parent.events.filter(e => e.type === 'user/message' && e.data.source?.kind === 'user').length, 1);
  assert.equal(await readFile(join(f.root, 'recovered.txt'), 'utf8'), 'one confirmed effect');
});

test('persistent duplicate generation recovers through one host-admitted call and a real receipt', { timeout: 20000 }, async t => {
  const f = await fixture(t), id = await f.session();
  await f.driver.prompt(id, 'BATCH_CASE_persistent', { onPermission: () => true });
  const h = await f.driver.history(id);
  assert.equal(h.events.filter(e => e.type === 'tool/call').length, 1);
  assert.equal(h.events.filter(e => e.type === 'tool/result').length, 1);
  assert.equal(h.events.filter(e => e.type === 'llm/retry').length, 1);
  assert.equal(await readFile(join(f.root, 'recovered.txt'), 'utf8'), 'one confirmed effect');
  const admitted = h.events.find(e => e.type === 'assistant/message' && JSON.stringify(e.data.stream).includes('codebuddy-single-call-recovery'));
  assert.ok(admitted, 'Host admission must survive native journaling, distinct from provider completion');
  assert.equal(admitted.data.message.content.filter(b => b.type === 'tool-call').length, 1);
  assert.equal(f.requests.get('persistent').length, 3);
  assert.equal(h.events.findLast(e => e.type === 'turn/end').data.reason.kind, 'completed');
});

test('output-exhausted distinct proposals recover one call without limiting normal large batches', { timeout: 20000 }, async t => {
  const f = await fixture(t), id = await f.session();
  await f.driver.prompt(id, 'BATCH_CASE_overflowbatch', { onPermission: () => true });
  const h = await f.driver.history(id);
  assert.ok(h.events.some(e => e.type === 'assistant/attempt' && JSON.stringify(e.data.stream).includes('OUTPUT_LIMIT_REACHED')));
  assert.equal(h.events.filter(e => e.type === 'tool/call').length, 1);
  assert.equal(await readFile(join(f.root, 'recovered.txt'), 'utf8'), 'effect-0');
  assert.ok(h.events.some(e => e.type === 'assistant/message' && JSON.stringify(e.data.stream).includes('codebuddy-single-call-recovery')));
  assert.equal(f.requests.get('overflowbatch').length, 3);
});

for (const [name, policy, retries] of [
  ['exhaustion', { mode: 'normal', maxRetries: 2 }, 2],
  ['explicit no retry', { mode: 'normal', maxRetries: 0 }, 0],
  ['explicit exclusion', { mode: 'normal', maxRetries: 2, retryableCodes: ['TIMEOUT'] }, 0],
  ['otherwise always retry', { mode: 'always' }, 5],
]) test(`batch recovery respects ${name} without partial effects`, { timeout: 20000 }, async t => {
  const f = await fixture(t), id = await f.session({ ...policy, backoff: { initialDelayMs: 1, maxDelayMs: 1, jitterRatio: 0 } });
  await assert.rejects(f.driver.prompt(id, 'BATCH_CASE_invalid', { onPermission: () => true }), { code: TOOL_CALL_REPETITION_CODE });
  const h = await f.driver.history(id);
  assert.equal(h.events.filter(e => e.type === 'tool/call').length, 0);
  assert.equal(h.events.filter(e => e.type === 'llm/retry').length, retries);
  assert.equal(f.requests.get('invalid').length, retries + 1);
  assert.equal(h.events.findLast(e => e.type === 'turn/end').data.reason.kind, 'error');
});

test('cancellation during batch retry backoff sends no further request', { timeout: 20000 }, async t => {
  const f = await fixture(t), id = await f.session({ mode: 'normal', maxRetries: 2,
    backoff: { initialDelayMs: 5000, maxDelayMs: 5000, jitterRatio: 0 } });
  const controller = new AbortController();
  const result = await f.driver.prompt(id, 'BATCH_CASE_cancel', { signal: controller.signal, onPermission: () => true,
    onEvent(event) { if (event.type === 'harness_event' && event.event.type === 'llm/retry') controller.abort(); } });
  assert.equal(result.stopReason, 'cancelled');
  assert.equal(f.requests.get('cancel').length, 1);
  assert.equal((await f.driver.history(id)).events.filter(e => e.type === 'tool/call').length, 0);
});
