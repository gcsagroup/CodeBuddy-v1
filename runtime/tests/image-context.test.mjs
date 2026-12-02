import test from 'node:test';
import assert from 'node:assert/strict';
import { projectImageContext } from '../harness/image-context.mjs';

test('old image history cannot poison continuation after eight generated image receipts', () => {
  const image = id => ({ type: 'image', attachment: { id } });
  const messages = [
    { role: 'user', content: [image('reference')] },
    { role: 'tool', toolCallId: 'old', content: [{ type: 'text', text: 'saved/old.png' }, image('old')] },
    ...Array.from({ length: 8 }, (_, i) => ({ role: 'tool', toolCallId: `job-${i}`, content: [
      { type: 'text', text: `completed: saved/${i}.png` }, image(`result-${i}`),
    ] })),
  ];
  const original = structuredClone(messages);
  const projected = projectImageContext(messages);
  assert.equal(projected.flatMap(m => m.content).filter(b => b.type === 'image').length, 8);
  assert.deepEqual(messages, original, 'persistent history stays intact');
  assert.match(projected[1].content[0].text, /saved\/old.png/);
  assert.match(projected[1].content[1].text, /Do not regenerate/);
  assert.equal(projectImageContext(projected), projected, 'projection reentry is idempotent');
  const continued = projectImageContext([...messages, { role: 'user', content: [{ type: 'text', text: 'continue' }] }]);
  assert.equal(continued.flatMap(m => m.content).filter(b => b.type === 'image').length, 8);
});

test('long visual tasks retain the latest pixels and all result text without per-image indexes', () => {
  const messages = Array.from({ length: 2000 }, (_, id) => ({ role: 'tool', toolCallId: `tool-${id}`,
    content: [{ type: 'text', text: `completed: saved/${id}.png` }, { type: 'image', attachment: { id } }],
  }));
  const projected = projectImageContext(messages);
  assert.deepEqual(projected.slice(-8), messages.slice(-8));
  assert.ok(projected.slice(-8).every((message, i) => message === messages[messages.length - 8 + i]));
  assert.equal(projected.length, messages.length);
  for (let i = 0; i < messages.length - 8; i++) {
    assert.equal(projected[i].toolCallId, messages[i].toolCallId);
    assert.equal(projected[i].content[0], messages[i].content[0]);
    assert.match(projected[i].content[1].text, /original retained.*not a generation failure.*read_image.*Do not regenerate/);
    assert.equal(messages[i].content[1].type, 'image');
  }
  assert.equal(projectImageContext(projected), projected);
});
