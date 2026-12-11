import test from 'node:test';
import assert from 'node:assert/strict';
import { markAgentLoopRequest } from '@deepseek-ai/dsh-llm';
import { installToolBatchValidation, createToolRepetitionObservation, SINGLE_CALL_RECOVERY_FINISH } from '../tool-batch-validation.mjs';

const calls = (count, repeated = false) => Array.from({ length: count }, (_, index) => [
  { type: 'block-start', index, blockType: 'tool-call' },
  { type: 'tool-call-delta', index, id: `call-${index}`, name: 'write', argumentsDelta: '{"file_path":' },
  { type: 'tool-call-delta', index, id: `call-${index}`, argumentsDelta: JSON.stringify(repeated ? 'same.txt' : `out-${index}.txt`) + ',"content":"same"}' },
  { type: 'block-end', index, block: { type: 'tool-call', id: `call-${index}`, name: 'write', arguments: JSON.stringify({file_path: repeated ? 'same.txt' : `out-${index}.txt`, content:'same'}) } },
]).flat();
const stop = { type: 'finish', reason: { kind: 'stop' } };

test('single-call recovery admits only a complete valid first call and closes upstream', async () => {
  let stream;
  const failure = { seq: 4, type: 'assistant/attempt', data: { stream: [{ type: 'chunk', time: 0,
    chunk: { type: 'finish', reason: { kind: 'error', failure: { code: 'TOOL_CALL_REPETITION' } } } }] } };
  const agent = { session: { log: [failure], isOwnSeq: () => true } };
  installToolBatchValidation({ agents: new Map([['root', agent]]),
    on(name, fn) { if (name === 'llm/stream') stream = fn; return () => {}; },
    systemPrompt: { context() { return () => {}; } },
  });
  const options = markAgentLoopRequest({ sessionId: 'root', tools: [{ name: 'write', parameters: {
    type: 'object', properties: { file_path: { type: 'string' }, content: { type: 'string' } },
    required: ['file_path', 'content'], additionalProperties: false,
  } }] });
  const run = async chunks => {
    let closed = false;
    const result = await Array.fromAsync(stream(options, async function* () {
      try { yield* chunks; } finally { closed = true; }
    }));
    assert.equal(closed, true);
    return result;
  };
  const accepted = await run([...calls(40, true), stop]);
  assert.equal(accepted.filter(c => c.type === 'block-end').length, 1);
  assert.deepEqual(accepted.at(-1).reason, { kind: SINGLE_CALL_RECOVERY_FINISH, sourceAttemptSeq: 4 });
  const incomplete = calls(1).slice(0, 2);
  assert.equal((await run([...incomplete, stop])).at(-1).reason.kind, 'error');
  const repaired = calls(1);
  repaired[2] = { ...repaired[2], argumentsDelta: '"unfinished' };
  assert.equal((await run([...repaired, stop])).at(-1).reason.kind, 'error', 'Adapter JSON repair cannot authorize execution');
  const unknown = calls(1).map(c => c.type === 'block-end' ? { ...c, block: { ...c.block, name: 'missing' } } : c.name ? { ...c, name: 'missing' } : c);
  assert.equal((await run([...unknown, stop])).at(-1).reason.kind, 'error');
  assert.deepEqual(await run([stop]), [stop], 'Text-only completion remains a native model decision');
  const controller = new AbortController(); controller.abort();
  await assert.rejects(Array.fromAsync(stream(markAgentLoopRequest({ ...options, signal: controller.signal }), async function* () { yield* calls(1); })), { name: 'AbortError' });
  agent.session.log.push({ seq: 5, type: 'step/start' });
  assert.deepEqual(await run([...calls(3), stop]), [...calls(3), stop], 'A new step restores ordinary batches');
});
test('distinct large batches pass while identical proposals recover before execution', async () => {
  let stream;
  installToolBatchValidation({ agents: new Map([['root', {}], ['child', {}]]),
    on(name, fn) { if (name === 'llm/stream') stream = fn; return () => {}; },
    systemPrompt: { context() { return () => {}; } },
  });
  const run = async (count, repeated = false, sessionId = 'root', marked = true) => {
    let closed = false;
    const options = marked ? markAgentLoopRequest({ sessionId }) : { sessionId };
    const chunks = await Array.fromAsync(stream(options, async function* () {
      try { yield* calls(count, repeated); yield stop; } finally { closed = true; }
    }));
    assert.equal(closed, true);
    return chunks;
  };
  assert.deepEqual(await run(152), [...calls(152), stop]);
  for (const session of ['root', 'child']) {
    const failed = await run(152, true, session);
    assert.equal(failed.at(-1).reason.failure.code, 'TOOL_CALL_REPETITION');
    assert.ok(failed.length < calls(9, true).length, 'Detect a growing loop before finish');
  }
  for (let stage = 0; stage < 12; stage++) assert.deepEqual(await run(7, true), [...calls(7, true), stop], 'Intentional repeats can continue in later responses');
  assert.deepEqual(await run(152, true, 'root', false), [...calls(152, true), stop], 'Auxiliary streams retain their own contract');
  assert.deepEqual(await run(152, true, 'unowned'), [...calls(152, true), stop]);
});

test('only canonical complete JSON matches, not path similarity or partial text', () => {
  const observe = createToolRepetitionObservation();
  const end = (index, name, args) => observe({ type: 'block-end', index, block: { type: 'tool-call', id: String(index), name, arguments: args } });
  for (let i = 0; i < 20; i++) assert.equal(end(i, 'write', JSON.stringify({ file_path: 'same.txt', content: String(i) })), false);
  for (let i = 20; i < 40; i++) assert.equal(end(i, 'write', '{"file_path":"same.txt"'), false);
  for (let i = 40; i < 47; i++) assert.equal(end(i, 'write', i % 2 ? '{"a":1,"nested":{"b":2,"c":3}}' : '{"nested":{"c":3,"b":2},"a":1}'), false);
  assert.equal(end(47, 'read', '{"a":1,"nested":{"b":2,"c":3}}'), false);
  assert.equal(end(48, 'write', '{"a":1,"nested":{"b":2,"c":3}}'), true);
});

test('failed-batch guidance is scoped to the current owned attempt, not successful calls or another turn', () => {
  let context;
  installToolBatchValidation({ agents: new Map(), on() { return () => {}; },
    systemPrompt: { context(value) { context = value.text; return () => {}; } },
  });
  const attempt = (count, kind = 'error') => ({ seq: 1, type: 'assistant/attempt', data: { stream: [
    ...Array.from({ length: count }, (_, index) => ({ type: 'chunk', time: index,
      chunk: { type: 'block-start', index, blockType: 'tool-call' } })),
    { type: 'chunk', time: count, chunk: { type: 'finish', reason: kind === 'error'
      ? { kind, failure: { code: 'TIMEOUT', message: 'private provider detail' } } : { kind } } },
  ] } });
  const render = (log, own = () => true) => context({ agent: { session: { log, isOwnSeq: own } } });
  assert.match(render([attempt(30)]), /smaller stages/);
  assert.doesNotMatch(render([attempt(30)]), /private provider detail/);
  assert.equal(render([attempt(1)]), '', 'A single failed call does not justify batch advice');
  assert.equal(render([attempt(30, 'aborted')]), '', 'Cancellation is not a recovery request');
  assert.equal(render([attempt(30)], () => false), '', 'Inherited failures belong to their own session');
  for (const type of ['assistant/message', 'step/start', 'turn/start', 'turn/end']) {
    assert.equal(render([attempt(30), { seq: 2, type }]), '', `${type} expires old generation advice`);
  }
});

test('output-limit recovery covers reasoning-only and single-tool failures without leaking into later steps', () => {
  let context;
  installToolBatchValidation({ agents: new Map(), on() { return () => {}; },
    systemPrompt: { context(value) { context = value.text; return () => {}; } },
  });
  for (const count of [0, 1]) {
    const event = { seq: 1, type: 'assistant/attempt', data: { stream: [
      ...Array.from({ length: count }, (_, index) => ({ type: 'chunk', time: index,
        chunk: { type: 'block-start', index, blockType: 'tool-call' } })),
      { type: 'chunk', time: 2, chunk: { type: 'finish', reason: { kind: 'error',
        failure: { code: 'OUTPUT_LIMIT_REACHED', message: 'provider private diagnostic' } } } },
    ] } };
    const render = log => context({ agent: { session: { log, isOwnSeq: () => true } } });
    const advice = render([event]);
    assert.match(advice, /one bounded implementation or check/);
    assert.match(advice, /earlier successful receipts and files remain valid/);
    assert.doesNotMatch(advice, /provider private diagnostic/);
    assert.equal(render([event, { seq: 2, type: 'step/start' }]), '');
    assert.equal(render([event, { seq: 2, type: 'turn/end' }]), '');
  }
});

test('repetition feedback identifies rejected calls, bounds arguments and excludes reasoning', () => {
  let context;
  installToolBatchValidation({ agents: new Map(), on() { return () => {}; },
    systemPrompt: { context(value) { context = value.text; return () => {}; } },
  });
  const stream = [
    { type: 'chunk', time: 0, chunk: { type: 'block-start', index: 100, blockType: 'reasoning' } },
    { type: 'reasoning-chunks', time0: 0, index: 100, dt: [0], texts: ['PRIVATE_ATTEMPT_REASONING'] },
    ...calls(7, true).map(chunk => ({ type: 'chunk', time: 1, chunk })),
    { type: 'chunk', time: 2, chunk: { type: 'finish', reason: { kind: 'error', failure: { code: 'TOOL_CALL_REPETITION' } } } },
  ];
  const render = () => context({ agent: { session: { isOwnSeq: () => true,
    log: [{ seq: 1, type: 'assistant/attempt', data: { stream } }] } } });
  const feedback = render();
  assert.match(feedback, /"tool":"write","count":7/);
  assert.match(feedback, /same.txt/);
  assert.doesNotMatch(feedback, /PRIVATE_ATTEMPT_REASONING/);
  for (const record of stream) if (record.chunk?.type === 'block-end')
    record.chunk.block.arguments = JSON.stringify({content: 'x'.repeat(10000)});
  assert.ok(render().length < 2000, 'Recovery must not replay large rejected file bodies');
});
