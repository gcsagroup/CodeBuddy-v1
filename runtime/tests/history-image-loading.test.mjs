import test from 'node:test';
import assert from 'node:assert/strict';
import { Compat } from '../compat.mjs';

test('history prepares independent image receipts concurrently, deduplicates and preserves replay order', async () => {
  const updates = Array.from({ length: 12 }, (_, i) => ({ sessionUpdate: 'tool_call_update',
    toolCallId: `image-${i}`, status: 'completed', content: [{ type: 'content',
      content: { type: 'image', mimeType: 'image/png', attachment: `image-${i}` } }] }));
  updates.push({ ...updates[0], toolCallId: 'duplicate' });
  const state = { sessions: [{ id: 'images', type: 'user', cwd: 'C:\\isolated', readonlyHistory: true, updates }], providers: [], codeproRuns: [] };
  const original = structuredClone(state);
  let active = 0, peak = 0, calls = 0;
  const emitted = [];
  const host = new Compat({ read: () => structuredClone(state) }, {
    async presentationContent(blocks) {
      calls++; peak = Math.max(peak, ++active);
      await new Promise(resolve => setImmediate(resolve));
      active--;
      return blocks.map(block => ({ type: 'image', mimeType: block.mimeType, data: Buffer.from(block.attachment).toString('base64') }));
    },
  });
  await host.request('session/load', { sessionId: 'images' }, { notify(method, value) {
    assert.equal(active, 0, 'replay must wait for all attachment preparation');
    if (value.update?.sessionUpdate === 'tool_call_update') emitted.push(value.update);
  } });
  assert.equal(calls, 12);
  assert.equal(peak, 4);
  assert.deepEqual(emitted.map(u => u.toolCallId), updates.map(u => u.toolCallId));
  assert.deepEqual(emitted.map(u => u.content[0].content.data), updates.map(u => Buffer.from(u.content[0].content.attachment).toString('base64')));
  assert.deepEqual(state, original);
});
