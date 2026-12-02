import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncResource } from 'node:async_hooks';
import { observeModelTransport } from '../harness/transport-observation.mjs';

test('completed and cancelled streams release request content while their async resources remain alive', {
  skip: typeof global.gc !== 'function' && 'Run with --expose-gc to verify collection',
}, async t => {
  let handler;
  const reports = [];
  t.after(observeModelTransport({ on(_name, callback) { handler = callback; return () => {}; } }, event => reports.push(event)));
  const resources = [];
  t.after(() => resources.forEach(resource => resource.emitDestroy()));
  async function prompt(cancelled) {
    const messages = [{ role: 'user', content: [{ type: 'text', text: 'fixture context '.repeat(8192) }] }];
    const ref = new WeakRef(messages);
    const controller = new AbortController();
    const stream = handler({ sessionId: 'reused-transport', messages, signal: controller.signal }, async function* () {
      // A pooled connection can keep an async resource alive after the stream ends.
      resources.push(new AsyncResource('RetainedModelConnection'));
      yield { type: 'text-delta', text: 'one' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    });
    for await (const _ of stream) if (cancelled) { controller.abort(); break; }
    return ref;
  }
  const refs = [await prompt(false), await prompt(true)];
  for (let i = 0; i < 4; i++) {
    await new Promise(resolve => setImmediate(resolve));
    global.gc();
  }
  assert.equal(resources.length, 2);
  assert.deepEqual(reports.filter(event => event.phase === 'end').map(event => event.cancelled), [false, true]);
  assert.ok(refs.every(ref => ref.deref() === undefined), 'idle async resources must not retain the request payload');
});
