import { describe, expect, it } from 'vitest';
import { findMessageById, messagesChange, type AdapterState } from './shared';
import type { Message } from '../../types/message';

describe('history snapshot reuse', () => {
  it('preserves earlier snapshots, changed owners and current order', () => {
    const first = { id: 'a', role: 'assistant', content: [{ type: 'text', text: 'before' }], metadata: {} } as Message;
    const second = { ...first, id: 'b', content: [{ type: 'text', text: 'second' }] } as Message;
    const state = { messages: [first, second] } as AdapterState;
    const snapshot = () => {
      const change = messagesChange(state, first)[0];
      if (change.type !== 'messages') throw Error('Missing messages');
      return change.messages;
    };
    const old = snapshot();
    first.content = [{ type: 'text', text: 'after' }];
    const next = snapshot();
    expect(old[0].content).toEqual([{ type: 'text', text: 'before' }]);
    expect(next[0].content).toEqual([{ type: 'text', text: 'after' }]);
    expect(next[1]).toBe(old[1]);
    state.messages = [second, first];
    expect(snapshot().map(message => message.id)).toEqual(['b', 'a']);
    second.content = [{ type: 'text', text: 'unknown change' }];
    const full = messagesChange(state)[0];
    if (full.type !== 'messages') throw Error('Missing messages');
    expect(full.messages[0].content).toEqual(second.content);
    expect(old[1].content).toEqual([{ type: 'text', text: 'second' }]);
  });

  it('keeps long replay snapshots and identity lookup consistent after edits, insertions and removal', () => {
    const state = { messages: [], localSteerTextByMessageId: new Map() } as AdapterState;
    const snapshots: Message[][] = [];
    const publish = (changed?: Message) => {
      const change = messagesChange(state, changed)[0];
      if (change.type !== 'messages') throw Error('Missing messages');
      snapshots.push(change.messages);
    };
    for (let i = 0; i < 2000; i++) {
      const message = { id: String(i), role: 'user', content: [{ type: 'text', text: String(i) }], metadata: {} } as Message;
      state.messages.push(message);
      publish(message);
      expect(findMessageById(state, message.id!, 'user')).toBe(message);
      expect(findMessageById(state, message.id!, 'assistant')).toBeUndefined();
    }
    expect(snapshots[0]).toHaveLength(1);
    const changed = state.messages[0];
    changed.content = [{ type: 'text', text: 'updated' }];
    publish(changed);
    expect(snapshots[0][0].content).toEqual([{ type: 'text', text: '0' }]);
    changed.id = 'renamed';
    publish(changed);
    expect(findMessageById(state, '0')).toBeUndefined();
    expect(findMessageById(state, 'renamed')).toBe(changed);
    const inserted = { ...changed, id: 'middle' };
    state.messages = [...state.messages.slice(0, 3), inserted, ...state.messages.slice(3)];
    publish(inserted);
    expect(snapshots[snapshots.length - 1][3].id).toBe('middle');
    state.messages = state.messages.filter(message => message !== changed);
    publish();
    expect(findMessageById(state, 'renamed')).toBeUndefined();
    expect(snapshots[snapshots.length - 1].map(message => message.id)).toEqual(state.messages.map(message => message.id));
  });
});
