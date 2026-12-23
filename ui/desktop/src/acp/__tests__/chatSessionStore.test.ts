import type {
  CreateElicitationRequest,
  RequestPermissionRequest,
  SessionNotification,
} from '@agentclientprotocol/sdk';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '../../types/message';
import { ChatState } from '../../types/chatState';
import { conversationUsage } from '../../components/conversationUsage';
import {
  requestAcpPermission,
  restoreAcpPermissionRequestsForSession,
  cancelAcpPermissionRequestsForSession,
} from '../permissionRequests';
import type { Session } from '../../types/session';
import {
  acpElicitationUserInputRequestId,
  acpChatSessionActions,
  acpPermissionUserInputRequestId,
  acpChatSessionStore,
  useAcpChatSessionSnapshot,
  subscribeToAcpChatSession,
} from '../chatSessionStore';

it('separates a streamed work caption from reply text without consuming user text or examples', () => {
  const id = 'caption-chunks';
  const send = (text: string, messageId: string, user = false) =>
    acpChatSessionActions.applyAcpSessionNotification({ sessionId: id, update: {
      sessionUpdate: user ? 'user_message_chunk' : 'agent_message_chunk',
      messageId, content: { type: 'text', text },
    } }).messages;
  try {
    acpChatSessionActions.startSessionLoad(id);
    const label = '⏵ 核对库存';
    expect(send(label, 'u', true)[0].content[0]).toMatchObject({ text: label });
    send('⏵ 核对', 'a');
    expect(send('库存\n正在核对清单。', 'a')[1].content[0]).toMatchObject({ text: '正在核对清单。' });
    expect(send('示例：\n' + label, 'b')[2].content[0]).toMatchObject({ text: '示例：\n' + label });
    expect(send('<!--progress: 核对库存 -->\n结果', 'c')[3].content[0]).toMatchObject({ text: '结果' });
  } finally {
    acpChatSessionActions.deleteSnapshot(id);
  }
});

it('keeps replayed usage paired with its window until the model changes or a new request starts', () => {
  const id = 'replayed-window';
  try {
    for (const action of ['model', 'send']) {
      acpChatSessionActions.startSessionLoad(id);
      acpChatSessionActions.applyAcpGooseSessionNotification({ sessionId: id, update: {
        sessionUpdate: 'status_message', status: { type: 'progress', message: '', data: {
          schema_version: 1, event: 'context_meter', used: 3361, contextLimit: 262144, source: 'local_estimate',
        } },
      } });
      acpChatSessionActions.finishSessionLoad(id, session(id));
      expect(acpChatSessionActions.setSessionMetadata(id, session(id)).tokenState.replayedContext).toBe(true);
      if (action === 'model') acpChatSessionActions.setSessionMetadata(id, { ...session(id), provider_name: 'other' });
      else acpChatSessionActions.startPromptRequest(id, 'next');
      expect(acpChatSessionStore.getSnapshot(id)?.tokenState.replayedContext).toBe(false);
    }
  } finally {
    acpChatSessionActions.deleteSnapshot(id);
  }
});

it('preserves a final single-line answer on replay without exposing a streaming caption', () => {
  const id = 'caption-only-reply';
  try {
    acpChatSessionActions.startSessionLoad(id);
    const add = (messageId: string, text: string, user = false) =>
      acpChatSessionActions.applyAcpSessionNotification({ sessionId: id, update: {
        sessionUpdate: user ? 'user_message_chunk' : 'agent_message_chunk',
        messageId, content: { type: 'text', text },
      } });
    add('u1', '第一步？', true);
    const pending = add('a1', '⏵ 先写清玩法。');
    expect(pending.messages[1].content[0]).toMatchObject({ text: '' });
    add('u2', '下一步？', true);
    add('a2', '⏵ 制作原型。');
    const done = acpChatSessionActions.finishSessionLoad(id, session(id));
    expect(done.messages[1].content[0]).toMatchObject({ text: '先写清玩法。' });
    expect(done.messages[3].content[0]).toMatchObject({ text: '制作原型。' });
  } finally {
    acpChatSessionActions.deleteSnapshot(id);
  }
});

it('keeps an unread notification snapshot isolated from subsequent streaming and deletion', () => {
  const id = 'deferred-snapshot-isolation';
  const chunk = (text: string): SessionNotification => ({ sessionId: id, update: {
    sessionUpdate: 'agent_message_chunk', messageId: 'reply', content: { type: 'text', text },
  } });
  try {
    acpChatSessionActions.startSessionLoad(id);
    const early = acpChatSessionActions.applyAcpSessionNotification(chunk('first'));
    const later = acpChatSessionActions.applyAcpSessionNotification(chunk(' second'));
    acpChatSessionActions.deleteSnapshot(id);
    expect(early.messages[0].content).toEqual([{ type: 'text', text: 'first' }]);
    expect(later.messages[0].content).toEqual([{ type: 'text', text: 'first second' }]);
    const array = early.messages;
    expect(early.messages).toBe(array);
    array.splice(0);
    expect(later.messages).toHaveLength(1);
  } finally { acpChatSessionActions.deleteSnapshot(id); }
});

it('bounds inactive history while keeping observed, loading and executing sessions pinned', () => {
  const ids = Array.from({ length: 30 }, (_, i) => `bounded-history-${i}`);
  const observed = 'bounded-observed', loading = 'bounded-loading', active = 'bounded-active';
  const unsubscribe = subscribeToAcpChatSession(observed, () => {});
  try {
    acpChatSessionActions.finishSessionLoad(observed, session(observed));
    acpChatSessionActions.startSessionLoad(loading);
    acpChatSessionActions.finishSessionLoad(active, session(active));
    acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(active, 'native-active'));
    for (const id of ids) acpChatSessionActions.finishSessionLoad(id, session(id));
    expect(ids.filter(id => acpChatSessionStore.getSnapshot(id))).toHaveLength(9);
    expect(acpChatSessionStore.getSnapshot(ids[0])).toBeUndefined();
    expect(acpChatSessionStore.getSnapshot(ids[ids.length - 1])).toBeDefined();
    expect(acpChatSessionStore.getSnapshot(observed)?.session?.id).toBe(observed);
    expect(acpChatSessionStore.getSnapshot(loading)?.chatState).toBe(ChatState.LoadingConversation);
    expect(acpChatSessionStore.getSnapshot(active)?.activeRunId).toBe('native-active');
    // An evicted chat can replay normally without deleting or truncating history.
    acpChatSessionActions.startSessionLoad(ids[0]);
    acpChatSessionActions.applyAcpSessionNotification({ sessionId: ids[0], update: {
      sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'restored' },
    } });
    const restored = acpChatSessionActions.finishSessionLoad(ids[0], session(ids[0]));
    expect(restored.messages[0].content).toEqual([{ type: 'text', text: 'restored' }]);
  } finally {
    unsubscribe();
    for (const id of [...ids, observed, loading, active]) acpChatSessionActions.deleteSnapshot(id);
  }
});

it.each(['complete', 'failed'] as const)('publishes intact replay at the %s boundary while permissions stay immediate', (outcome) => {
  const id = `replay-publication-${outcome}`;
  const listener = vi.fn();
  const unsubscribe = subscribeToAcpChatSession(id, listener);
  try {
    acpChatSessionActions.startSessionLoad(id);
    listener.mockClear();
    const apply = (update: SessionNotification['update']) =>
      acpChatSessionActions.applyAcpSessionNotification({ sessionId: id, update });
    apply({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'Historical question' } });
    apply({ sessionUpdate: 'tool_call', toolCallId: 'old-tool', title: 'Read', status: 'in_progress' });
    apply({ sessionUpdate: 'tool_call_update', toolCallId: 'old-tool', status: 'completed',
      content: [{ type: 'content', content: { type: 'text', text: '完整工具结果'.repeat(1000) } }] });
    acpChatSessionActions.applyAcpGooseSessionNotification({ sessionId: id, update: {
      sessionUpdate: 'usage_update', used: 800, contextLimit: 128_000,
      accumulatedInputTokens: 70_000, accumulatedOutputTokens: 2_000,
    } });
    const restored = acpChatSessionStore.getSnapshot(id)!.messages;
    expect(JSON.stringify(restored)).toContain('完整工具结果'.repeat(1000));
    expect(listener).not.toHaveBeenCalled();
    acpChatSessionActions.applyPermissionRequest(permissionRequest(id, 'live-permission'));
    expect(listener).toHaveBeenCalledTimes(1);
    listener.mockClear();
    const beforeBoundary = acpChatSessionStore.getSnapshot(id)!.messages;
    const final = outcome === 'complete'
      ? acpChatSessionActions.finishSessionLoad(id, session(id))
      : acpChatSessionActions.failSessionLoad(id, 'Disconnected during replay');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(final.messages).toEqual(beforeBoundary);
    expect(final.chatState).not.toBe(ChatState.LoadingConversation);
    if (outcome === 'failed') expect(final.sessionLoadError).toBe('Disconnected during replay');
    listener.mockClear();
    apply({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'Live follow-up' } });
    expect(listener).toHaveBeenCalledTimes(1);
  } finally {
    unsubscribe();
    acpChatSessionActions.deleteSnapshot(id);
  }
});

it('isolates published list edits and invalidates cached history after replacement and live updates', () => {
  const id = 'published-list-isolation';
  try {
    const first = acpChatSessionActions.setMessages(id, [message('first', 'original')]);
    first.messages.splice(0);
    expect(acpChatSessionStore.getSnapshot(id)!.messages.map(m => m.id)).toEqual(['first']);
    acpChatSessionActions.setMessages(id, [message('replacement', 'new history')]);
    const replaced = acpChatSessionStore.getSnapshot(id)!;
    expect(replaced.messages.map(m => m.id)).toEqual(['replacement']);
    acpChatSessionActions.applyAcpSessionNotification({ sessionId: id, update: {
      sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'live reply' },
    } });
    expect(replaced.messages).toHaveLength(1);
    const live = acpChatSessionStore.getSnapshot(id)!;
    expect(live.messages).toHaveLength(2);
    expect(live.messages[1].content).toContainEqual({ type: 'text', text: 'live reply' });
  } finally {
    acpChatSessionActions.deleteSnapshot(id);
  }
});

it('keeps the last valid speed across request boundaries in its own chat', () => {
  const first = 'speed-first';
  const second = 'speed-second';
  const speed = (id: string, rate: number | null, estimated = false) =>
    acpChatSessionActions.applyAcpGooseSessionNotification({ sessionId: id, update: {
      sessionUpdate: 'status_message', status: { type: 'progress', message: '', data: {
        event: 'context_meter', schema_version: 1, used: 10, contextLimit: 1000, liveSpeed: { rate, estimated },
      } },
    } }).tokenState;
  try {
    for (const id of [first, second]) acpChatSessionActions.startPromptAttempt(id, 'attempt', 'user');
    speed(first, 25, true);
    expect(speed(second, null).lastSampledSpeed).toBeUndefined();
    speed(second, 80);
    acpChatSessionActions.applyAcpGooseSessionNotification({ sessionId: first, update: {
      sessionUpdate: 'status_message', status: { type: 'progress', message: '', data: {
        event: 'live_decode_speed', schema_version: 1, liveSpeed: null,
      } },
    } });
    expect(speed(first, null)).toMatchObject({ liveSpeed: { rate: null }, lastSampledSpeed: { rate: 25, estimated: true } });
    expect(speed(first, 0).lastSampledSpeed).toEqual({ rate: 0, estimated: false });
    expect(speed(second, null).lastSampledSpeed?.rate).toBe(80);
  } finally {
    for (const id of [first, second]) acpChatSessionActions.deleteSnapshot(id);
  }
});

function message(id: string, text: string): Message {
  return {
    id,
    role: 'user',
    created: 123,
    content: [{ type: 'text', text }],
    metadata: { userVisible: true, agentVisible: true },
  };
}

it('reconciles missing native tool terminals without changing receipts, direct calls or another turn', () => {
  const id = 'native-tool-activity-reconciliation';
  const call = (toolCallId: string, direct = false): SessionNotification => ({
    sessionId: id,
    update: {
      sessionUpdate: 'tool_call',
      toolCallId,
      title: 'generate_image',
      status: 'in_progress',
      _meta: { goose: { ...(direct ? { directToolCall: true } : {}) } },
    },
  });
  const activity = (ids: unknown, run = 'run', user = 'user') =>
    acpChatSessionActions.applyAcpGooseSessionNotification({
      sessionId: id,
      update: {
        sessionUpdate: 'status_message',
        status: {
          type: 'progress',
          message: '',
          data: {
            schema_version: 1,
            event: 'execution_activity',
            run_id: run,
            source_user_message_id: user,
            phase: 'model',
            child_count: 0,
            active_tool_call_ids: ids,
          },
        },
      },
    });
  try {
    acpChatSessionActions.startPromptAttempt(id, 'attempt', 'user');
    acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(id, 'run'));
    for (const name of ['a', 'b']) acpChatSessionActions.applyAcpSessionNotification(call(name));
    acpChatSessionActions.applyAcpSessionNotification(call('direct', true));
    expect(activity(['a', 'b']).activeToolCallIds).toEqual(['a', 'b', 'direct']);
    expect(activity([], 'old-run').activeToolCallIds).toEqual(['a', 'b', 'direct']);
    expect(activity([], 'run', 'old-user').activeToolCallIds).toEqual(['a', 'b', 'direct']);
    expect(activity(['b', 42]).activeToolCallIds).toEqual(['a', 'b', 'direct']);
    const reconciled = activity(['b']);
    expect(reconciled.activeToolCallIds).toEqual(['b', 'direct']);
    expect(
      reconciled.messages.flatMap((m) => m.content).filter((c) => c.type === 'toolResponse')
    ).toEqual([]);
    expect(activity([]).activeToolCallIds).toEqual(['direct']);
    acpChatSessionActions.applyAcpSessionNotification(call('c'));
    expect(activity(['c']).activeToolCallIds).toEqual(['direct', 'c']);
    acpChatSessionActions.applyAcpSessionNotification(call('a'));
    expect(acpChatSessionStore.getSnapshot(id)?.activeToolCallIds).toEqual(['direct', 'c']);
  } finally {
    acpChatSessionActions.deleteSnapshot(id);
  }
});

it('keeps an explicitly older run out of the current activity set while retaining its history', () => {
  const id = 'foreign-run-tool-activity';
  try {
    acpChatSessionActions.startPromptAttempt(id, 'new-attempt', 'new-user');
    acpChatSessionActions.applyAcpSessionNotification({
      sessionId: id,
      update: {
        sessionUpdate: 'session_info_update',
        _meta: { goose: { activeRunId: 'new-run' } },
      },
    });
    for (const run of ['old', 'new'])
      acpChatSessionActions.applyAcpSessionNotification({
        sessionId: id,
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: `${run}-call`,
          title: 'read_image',
          status: 'in_progress',
          _meta: { goose: { activeRunId: `${run}-run`, messageId: `${run}-message` } },
        },
      });
    const snapshot = acpChatSessionStore.getSnapshot(id)!;
    expect(snapshot.activeToolCallIds).toEqual(['new-call']);
    expect(
      snapshot.messages
        .flatMap((item) => item.content)
        .filter((item) => item.type === 'toolRequest')
        .map((item) => item.id)
    ).toEqual(['old-call', 'new-call']);
  } finally {
    acpChatSessionActions.deleteSnapshot(id);
  }
});

it.each([
  { status: 'completed' as const, preview: false },
  { status: 'failed' as const, preview: false },
  { status: 'completed' as const, preview: true },
  { status: 'failed' as const, preview: true },
])(
  'consumes a full $status snapshot after preview=$preview without keeping it active or borrowing the assistant identity',
  ({ status, preview }) => {
    const id = `first-terminal-tool-${status}-${preview}`;
    try {
      acpChatSessionActions.startPromptAttempt(id, 'attempt', 'user');
      if (preview)
        acpChatSessionActions.applyAcpSessionNotification({
          sessionId: id,
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: 'finished',
            title: 'read',
            status: 'in_progress',
            rawInput: { __inputPreview: true },
          },
        });
      const terminal: SessionNotification = {
        sessionId: id,
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'finished',
          title: 'read',
          status,
          _meta: { goose: { messageId: 'native-assistant' } },
          content: [{ type: 'content', content: { type: 'text', text: 'Tool receipt' } }],
        },
      };
      const first = acpChatSessionActions.applyAcpSessionNotification(terminal);
      expect(first.activeToolCallIds).toEqual([]);
      const responses = first.messages
        .flatMap((item) => item.content)
        .filter((item) => item.type === 'toolResponse');
      expect(responses).toHaveLength(1);
      expect(responses[0].toolResult.status).toBe(status === 'failed' ? 'error' : 'success');
      acpChatSessionActions.applyAcpSessionNotification({
        sessionId: id,
        update: {
          sessionUpdate: 'agent_message_chunk',
          messageId: 'native-assistant',
          content: { type: 'text', text: 'Next explanation' },
        },
      });
      acpChatSessionActions.applyAcpSessionNotification(terminal);
      const next = acpChatSessionActions.applyAcpSessionNotification({
        sessionId: id,
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'new-call',
          title: 'write',
          status: 'in_progress',
        },
      });
      expect(next.activeToolCallIds).toEqual(['new-call']);
      expect(
        next.messages.flatMap((item) => item.content).filter((item) => item.type === 'toolResponse')
      ).toHaveLength(1);
      const messageIds = next.messages.flatMap((item) => (item.id ? [item.id] : []));
      expect(new Set(messageIds).size).toBe(messageIds.length);
      expect(first.activeToolCallIds).toEqual([]);
    } finally {
      acpChatSessionActions.deleteSnapshot(id);
    }
  }
);

it.each([
  { status: 'completed' as const, assistantId: undefined },
  { status: 'failed' as const, assistantId: undefined },
  { status: 'completed' as const, assistantId: 'native-assistant' },
  { status: 'failed' as const, assistantId: 'native-assistant' },
])(
  'completes an initially payload-free $status result with assistantId=$assistantId without duplicating messages',
  ({ status, assistantId }) => {
    const id = `terminal-enrichment-${status}-${assistantId ?? 'unbound'}`;
    try {
      acpChatSessionActions.startPromptAttempt(id, 'attempt', 'user');
      const terminal: SessionNotification = {
        sessionId: id,
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'finished',
          title: 'read',
          status,
          ...(assistantId ? { _meta: { goose: { messageId: assistantId } } } : {}),
        },
      };
      const initial = acpChatSessionActions.applyAcpSessionNotification(terminal);
      const initialMessages = JSON.stringify(initial.messages);
      expect(initial.activeToolCallIds).toEqual([]);
      acpChatSessionActions.applyAcpSessionNotification({
        sessionId: id,
        update: {
          sessionUpdate: 'agent_message_chunk',
          messageId: 'native-assistant',
          content: { type: 'text', text: 'Explanation after the tool snapshot' },
        },
      });
      const result: SessionNotification = {
        sessionId: id,
        update: {
          sessionUpdate: 'tool_call_update',
          toolCallId: 'finished',
          status,
          content: [{ type: 'content', content: { type: 'text', text: 'Full native result' } }],
          _meta: { goose: { messageId: 'native-result' } },
        },
      };
      acpChatSessionActions.applyAcpSessionNotification(result);
      const enriched: SessionNotification = {
        sessionId: id,
        update: {
          sessionUpdate: 'tool_call_update',
          toolCallId: 'finished',
          status,
          rawOutput: { bytesRead: 42 },
          _meta: { goose: { messageId: 'native-result' } },
        },
      };
      acpChatSessionActions.applyAcpSessionNotification(enriched);
      acpChatSessionActions.applyAcpSessionNotification(enriched);
      acpChatSessionActions.applyAcpSessionNotification(terminal);
      const next = acpChatSessionActions.applyAcpSessionNotification({
        sessionId: id,
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'next',
          title: 'write',
          status: 'in_progress',
        },
      });
      const responses = next.messages
        .flatMap((item) => item.content)
        .filter((item) => item.type === 'toolResponse');
      expect(responses).toHaveLength(1);
      expect(responses[0].toolResult).toEqual(
        status === 'failed'
          ? { status: 'error', error: 'Full native result' }
          : {
              status: 'success',
              value: {
                content: [{ type: 'text', text: 'Full native result' }],
                isError: false,
                structuredContent: { bytesRead: 42 },
              },
            }
      );
      expect(responses[0].metadata?.rawOutput).toEqual({ bytesRead: 42 });
      expect(next.messages.find((item) => item.id === 'native-result')?.role).toBe('user');
      expect(next.messages.find((item) => item.id === 'native-result')?.content).toEqual([
        responses[0],
      ]);
      expect(next.messages.find((item) => item.id === 'native-assistant')?.content).toContainEqual({
        type: 'text',
        text: 'Explanation after the tool snapshot',
      });
      const messageIds = next.messages.flatMap((item) => (item.id ? [item.id] : []));
      expect(new Set(messageIds).size).toBe(messageIds.length);
      expect(next.activeToolCallIds).toEqual(['next']);
      expect(JSON.stringify(initial.messages)).toBe(initialMessages);
    } finally {
      acpChatSessionActions.deleteSnapshot(id);
    }
  }
);

it('joins initially unbound tool results to their shared native result message without duplicating responses', () => {
  const id = 'terminal-enrichment-shared-result';
  try {
    acpChatSessionActions.startPromptAttempt(id, 'attempt', 'user');
    for (const toolCallId of ['first', 'second']) {
      acpChatSessionActions.applyAcpSessionNotification({
        sessionId: id,
        update: {
          sessionUpdate: 'tool_call',
          toolCallId,
          title: 'read',
          status: 'completed',
          _meta: { goose: { messageId: 'native-assistant' } },
        },
      });
    }
    for (const toolCallId of ['first', 'second', 'first', 'second']) {
      acpChatSessionActions.applyAcpSessionNotification({
        sessionId: id,
        update: {
          sessionUpdate: 'tool_call_update',
          toolCallId,
          status: 'completed',
          content: [{ type: 'content', content: { type: 'text', text: toolCallId } }],
          _meta: { goose: { messageId: 'shared-native-result' } },
        },
      });
    }
    const snapshot = acpChatSessionStore.getSnapshot(id)!;
    expect(snapshot.messages.filter((item) => item.role === 'user')).toHaveLength(1);
    expect(
      snapshot.messages
        .find((item) => item.id === 'shared-native-result')
        ?.content.map((item) => (item.type === 'toolResponse' ? item.id : undefined))
    ).toEqual(['first', 'second']);
    expect(snapshot.activeToolCallIds).toEqual([]);
  } finally {
    acpChatSessionActions.deleteSnapshot(id);
  }
});

it('keeps late usage idle and replaces receipt-only messages at the history replay boundary', () => {
  const id = 'usage-replay-boundary';
  const receipt = {
    sessionId: id,
    update: {
      sessionUpdate: 'message_usage' as const,
      messageId: 'internal',
      usage: { inputTokens: 10, outputTokens: 2 },
    },
  };
  try {
    acpChatSessionActions.startPromptAttempt(id, 'attempt', 'user');
    acpChatSessionActions.finishPromptAttemptIfCurrent(id, 'attempt');
    const late = acpChatSessionActions.applyAcpGooseSessionNotification(receipt);
    expect(late.chatState).toBe(ChatState.Idle);
    expect(late.activeToolCallIds).toEqual([]);
    expect(conversationUsage(late.messages)).toEqual({ inputTokens: 10, outputTokens: 2 });

    acpChatSessionActions.startSessionLoad(id);
    acpChatSessionActions.applyAcpSessionNotification({
      sessionId: id,
      update: {
        sessionUpdate: 'session_info_update',
        _meta: { goose: { transcriptReplayStarted: true } },
      },
    });
    const replayed = acpChatSessionActions.applyAcpGooseSessionNotification({
      ...receipt,
      update: {
        ...receipt.update,
        messageId: 'restored',
        usage: { inputTokens: 20, outputTokens: 3 },
      },
    });
    expect(replayed.messages.map((item) => item.id)).toEqual(['restored']);
    expect(conversationUsage(replayed.messages)).toEqual({ inputTokens: 20, outputTokens: 3 });
    expect(late.messages[0].metadata.usage).toEqual({ inputTokens: 10, outputTokens: 2 });
  } finally {
    acpChatSessionActions.deleteSnapshot(id);
  }
});

it('accepts only current-turn file preparation metadata without adding a request or persisting it in history', () => {
  const id = 'tool-input-display';
  const now = vi.spyOn(Date, 'now').mockReturnValue(100_000);
  try {
    acpChatSessionActions.startPromptAttempt(id, 'a', 'u');
    const update = (source: string, tool_input: unknown) =>
      acpChatSessionActions.applyAcpGooseSessionNotification({
        sessionId: id,
        update: {
          sessionUpdate: 'status_message',
          status: {
            type: 'progress',
            message: '',
            data: {
              schema_version: 1,
              event: 'execution_activity',
              source_user_message_id: source,
              run_id: 'run',
              phase: 'model',
              child_count: 0,
              tool_input,
            },
          },
        },
      } as never);
    update('other-turn', { id: 'w', name: 'write', kilobytes: 4 });
    expect(
      acpChatSessionStore.getSnapshot(id)?.promptActivity?.execution?.toolInput
    ).toBeUndefined();
    update('u', { id: 'w', name: 'write', kilobytes: 4, rawArguments: 'PRIVATE' });
    const snapshot = acpChatSessionStore.getSnapshot(id)!;
    expect(snapshot.promptActivity?.execution?.toolInput).toEqual({
      id: 'w',
      name: 'write',
      kilobytes: 4,
    });
    expect(snapshot.messages).toHaveLength(0);
    expect(snapshot.activeToolCallIds).toEqual([]);
    expect(snapshot.promptActivity?.receivedAt).toBe(100_000);
    now.mockReturnValue(125_000);
    update('u', { id: 'w', name: 'write', kilobytes: 4 });
    expect(acpChatSessionStore.getSnapshot(id)?.promptActivity?.receivedAt).toBe(125_000);
    update('u', { id: null, name: 'write' });
    expect(
      acpChatSessionStore.getSnapshot(id)?.promptActivity?.execution?.toolInput
    ).toBeUndefined();
    acpChatSessionActions.finishPromptAttemptIfCurrent(id, 'a');
    update('u', { id: 'late', name: 'write', kilobytes: 5 });
    expect(acpChatSessionStore.getSnapshot(id)?.promptActivity).toBeUndefined();
  } finally {
    now.mockRestore();
    acpChatSessionActions.deleteSnapshot(id);
  }
});

it('publishes appended text without mutating earlier snapshots or replacing unchanged history', () => {
  const id = 'stream-snapshot-isolation';
  try {
    acpChatSessionActions.setMessages(id, [message('user', 'question')]);
    const delta = (text: string) =>
      acpChatSessionActions.applyAcpSessionNotification({
        sessionId: id,
        update: {
          sessionUpdate: 'agent_message_chunk',
          messageId: 'answer',
          content: { type: 'text', text },
        },
      });
    const first = delta('first');
    const second = delta(' second');
    expect(first.messages[1].content).toEqual([{ type: 'text', text: 'first' }]);
    expect(second.messages[1].content).toEqual([{ type: 'text', text: 'first second' }]);
    expect(second.messages[0]).toBe(first.messages[0]);
    expect(second.messages[1]).not.toBe(first.messages[1]);
    acpChatSessionActions.setMessages(id, [message('replacement', 'restored')]);
    const restored = delta('new');
    expect(restored.messages[0].id).toBe('replacement');
    expect(restored.messages[1].content).toEqual([{ type: 'text', text: 'new' }]);
  } finally {
    acpChatSessionActions.deleteSnapshot(id);
  }
});

function runningActivityMessage(sessionId: string): Message {
  return {
    id: 'activity-1',
    role: 'assistant',
    created: 123,
    content: [
      {
        type: 'systemNotification',
        notificationType: 'codeProActivity',
        msg: 'CodePro · 正在运行测试\n活动ID：event-1',
        data: {
          schema_version: 1,
          event_id: 'event-1',
          event_type: 'test_started',
          session_id: sessionId,
          run_id: 'run-1',
          task_id: 'task-1',
          parent_task_id: null,
          agent_role: 'tester',
          effective_model: 'ollama_cloud/deepseek-v4-flash',
          status: 'running',
          started_at: '2026-07-30T10:00:00Z',
          finished_at: null,
          title: '正在运行测试',
          technical_details: null,
          path: null,
          command_summary: 'cargo test',
          exit_code: null,
          diff_summary: null,
          include_in_model_context: true,
          retryable: false,
          retry_from_event_id: null,
        },
      },
    ],
    metadata: { userVisible: true, agentVisible: false },
  };
}

function session(id: string, conversation: Message[] = []): Session {
  return {
    id,
    name: `Session ${id}`,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    working_dir: '/tmp',
    message_count: conversation.length,
    extension_data: {},
    source: 'test',
    conversation,
    usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 },
    accumulated_usage: { input_tokens: 4, output_tokens: 5, total_tokens: 9 },
  } as Session;
}

function permissionRequest(sessionId: string, toolCallId = 'tool-1'): RequestPermissionRequest {
  return {
    sessionId,
    options: [{ optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' }],
    toolCall: {
      toolCallId,
      title: 'Edit file',
      rawInput: { path: 'README.md' },
      content: [
        {
          type: 'content',
          content: { type: 'text', text: 'Allow editing README.md?' },
        },
      ],
      _meta: {
        goose: {
          toolCall: {
            toolName: 'edit_file',
          },
        },
      },
    },
  };
}

function elicitationRequest(sessionId: string): {
  id: string;
  sessionId: string;
  expiresAt: number;
  request: CreateElicitationRequest & {
    mode: 'form';
    sessionId: string;
  };
} {
  return {
    id: 'acp_elicitation_1',
    sessionId,
    expiresAt: Date.now() + 300_000,
    request: {
      mode: 'form',
      sessionId,
      message: 'Choose a project',
      requestedSchema: {
        type: 'object',
        properties: {
          project: {
            type: 'string',
          },
        },
      },
    },
  };
}

function toolProgressNotification(sessionId: string): SessionNotification {
  return {
    sessionId,
    update: {
      sessionUpdate: 'tool_call_update',
      toolCallId: 'tool-1',
      status: 'in_progress',
      _meta: {
        toolNotification: {
          type: 'progress',
          params: {
            progressToken: 'scan-repo',
            progress: 3,
          },
        },
      },
    },
  };
}

function agentMessageChunkNotification(
  sessionId: string,
  messageId: string,
  text: string
): SessionNotification {
  return {
    sessionId,
    update: {
      sessionUpdate: 'agent_message_chunk',
      messageId,
      content: {
        type: 'text',
        text,
      },
    },
  };
}

function userSteerChunkNotification(
  sessionId: string,
  messageId: string,
  text: string
): SessionNotification {
  return {
    sessionId,
    update: {
      sessionUpdate: 'user_message_chunk',
      messageId,
      content: {
        type: 'text',
        text,
      },
      _meta: {
        goose: {
          messageId,
          steer: true,
        },
      },
    } as SessionNotification['update'],
  };
}

it('withdraws only the definitely rejected preview, retaining other pending messages', () => {
  const id = 'rejected-preview';
  try {
    for (const key of ['first', 'second']) {
      const local = message(key, 'same text');
      local.metadata = { ...local.metadata, steer: true, pendingDelivery: 'unconfirmed', agentVisible: false };
      acpChatSessionActions.addPendingLocalSteerMessage(id, local);
    }
    acpChatSessionActions.rejectPendingLocalSteerMessage(id, 'first');
    expect(acpChatSessionStore.getSnapshot(id)?.messages.map(m => m.id)).toEqual(['second']);
  } finally { acpChatSessionActions.deleteSnapshot(id); }
});

it.each([true, false])('confirms an early steering bubble once when its native echo uses steer=%s', steer => {
  const id = `early-steering-confirmation-${steer}`;
  const local = message('early-bubble', 'New correction');
  local.metadata = { ...local.metadata, steer: true, pendingDelivery: 'unconfirmed', agentVisible: false };
  try {
    acpChatSessionActions.addPendingLocalSteerMessage(id, local);
    expect(acpChatSessionStore.getSnapshot(id)?.messages[0].metadata.pendingDelivery).toBe('unconfirmed');
    for (const text of ['New ', 'correction']) {
      acpChatSessionActions.applyAcpSessionNotification({ sessionId: id, update: {
        sessionUpdate: 'user_message_chunk', messageId: local.id, content: { type: 'text', text },
        _meta: { goose: { messageId: local.id, steer } },
      } });
    }
    acpChatSessionActions.rejectPendingLocalSteerMessage(id, local.id!);
    const messages = acpChatSessionStore.getSnapshot(id)!.messages;
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toEqual([{ type: 'text', text: 'New correction' }]);
    expect(messages[0].metadata.pendingDelivery).toBeUndefined();
    expect(messages[0].metadata.agentVisible).toBe(true);
    expect(messages[0].metadata.steer).toBe(steer);
  } finally { acpChatSessionActions.deleteSnapshot(id); }
});

it('does not duplicate an ordinary full echo after an early steering bubble is requeued', () => {
  const sessionId = 'early-bubble-requeued-echo';
  const local = message('requeued-bubble', 'hello');
  local.metadata = { ...local.metadata, steer: true, pendingDelivery: 'unconfirmed', agentVisible: false };
  try {
    acpChatSessionActions.addPendingLocalSteerMessage(sessionId, local);
    const notification: SessionNotification = { sessionId, update: {
      sessionUpdate: 'user_message_chunk', messageId: local.id,
      content: { type: 'text', text: 'hello' },
    } };
    acpChatSessionActions.applyAcpSessionNotification(notification);
    acpChatSessionActions.applyAcpSessionNotification(notification);
    const messages = acpChatSessionStore.getSnapshot(sessionId)!.messages;
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toEqual([{ type: 'text', text: 'hello' }]);
    expect(messages[0].metadata.pendingDelivery).toBeUndefined();
    expect(messages[0].metadata.steer).toBe(false);
  } finally { acpChatSessionActions.deleteSnapshot(sessionId); }
});

it('preserves an ordinary partial echo and its image when a second local bubble is staged', () => {
  const sessionId = 'early-bubble-partial-with-image';
  const local = message('partial-bubble', 'hello');
  const image = { type: 'image' as const, data: 'cG5n', mimeType: 'image/png' };
  local.content.push(image);
  local.metadata = { ...local.metadata, steer: true, pendingDelivery: 'unconfirmed', agentVisible: false };
  const echo = (text: string): SessionNotification => ({ sessionId, update: {
    sessionUpdate: 'user_message_chunk', messageId: local.id, content: { type: 'text', text },
  } });
  try {
    acpChatSessionActions.addPendingLocalSteerMessage(sessionId, local);
    acpChatSessionActions.applyAcpSessionNotification(echo('hel'));
    acpChatSessionActions.addPendingLocalSteerMessage(sessionId, message('second-bubble', 'another message'));
    acpChatSessionActions.applyAcpSessionNotification(echo('lo'));
    const messages = acpChatSessionStore.getSnapshot(sessionId)!.messages;
    expect(messages).toHaveLength(2);
    expect(messages[0].content).toEqual([{ type: 'text', text: 'hello' }, image]);
  } finally { acpChatSessionActions.deleteSnapshot(sessionId); }
});

function activeRunNotification(sessionId: string, activeRunId: string | null): SessionNotification {
  return {
    sessionId,
    update: {
      sessionUpdate: 'session_info_update',
      _meta: {
        goose: {
          activeRunId,
        },
      },
    } as SessionNotification['update'],
  };
}

function runningActivityNotification(sessionId: string, runId = 'run-1', eventId = 'event-1') {
  return {
    sessionId,
    update: {
      sessionUpdate: 'status_message',
      status: {
        type: 'progress',
        message: 'CodePro · 正在运行测试\n活动ID：event-1',
        data: {
          schema_version: 1,
          event_id: eventId,
          event_type: 'test_started',
          session_id: sessionId,
          run_id: runId,
          task_id: 'task-1',
          parent_task_id: null,
          agent_role: 'tester',
          effective_model: 'ollama_cloud/deepseek-v4-flash',
          status: 'running',
          started_at: '2026-07-30T10:00:00Z',
          finished_at: null,
          title: '正在运行测试',
          technical_details: null,
          path: null,
          command_summary: 'cargo test',
          exit_code: null,
          diff_summary: null,
          include_in_model_context: true,
          retryable: false,
          retry_from_event_id: null,
        },
      },
    },
  } as never;
}

function turnTerminalNotification(
  sessionId: string,
  runId: string,
  terminalMessageId: string,
  status: 'cancelled' | 'interrupted' = 'cancelled'
) {
  return {
    sessionId,
    update: {
      sessionUpdate: 'status_message',
      status: {
        type: 'progress',
        message: 'CodePro turn stopped',
        data: {
          schema_version: 1,
          session_id: sessionId,
          run_id: runId,
          terminal_message_id: terminalMessageId,
          source_user_message_id: 'user-1',
          status,
          checkpoint_id: null,
          retry_strategy: 'replay_user_request',
          visible_text_available: false,
          tool_action_count: 1,
          copy_artifact_ref: null,
          finished_at: '2026-08-01T08:00:01Z',
        },
      },
    },
  } as never;
}

function completedSkippedTurnTerminalNotification(
  sessionId: string,
  runId: string,
  sourceUserMessageId = 'user-1'
) {
  return {
    sessionId,
    update: {
      sessionUpdate: 'status_message',
      status: {
        type: 'progress',
        message: 'CodePro terminal report',
        data: {
          schema_version: 1,
          session_id: sessionId,
          run_id: runId,
          terminal_message_id: 'terminal-skipped',
          source_user_message_id: sourceUserMessageId,
          status: 'completed',
          checkpoint_id: null,
          retry_strategy: 'not_available',
          visible_text_available: true,
          tool_action_count: 1,
          copy_artifact_ref: null,
          finished_at: '2026-08-27T08:00:01Z',
          report: {
            outcome: 'skipped',
            classification_counts: {
              confirmed_bug: 0,
              test_failure: 0,
              environment_problem: 0,
              codepro_incomplete: 0,
              unverified: 0,
            },
            changed_files: [],
            verification_summary: [
              {
                task_id: 'task-1',
                verdict: 'skipped',
                command: null,
                exit_code: null,
                evidence_ref: 'verify-1',
              },
            ],
            limitations: [],
            recovery_action: 'none',
          },
        },
      },
    },
  } as never;
}

describe('acpChatSessionStore', () => {
  it('keeps the published task working while its transcript is being restored', () => {
    const id = sessionId('restore-working-indicator');
    const petSignal = vi.fn();
    const original = window.electron;
    window.electron = { ...original, desktopPet: vi.fn(), petSignal };
    try {
      acpChatSessionActions.startPromptAttempt(id, 'attempt', 'request');
      acpChatSessionActions.startSessionLoad(id);
      acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(id, 'run'));
      acpChatSessionActions.finishSessionLoad(id, session(id));
      const states = () => petSignal.mock.calls.map(([, task]) => task.state);
      expect(states()).toContain('working');
      expect(states()).not.toContain('idle');
      acpChatSessionActions.finishPromptAttemptIfCurrent(id, 'attempt');
      expect(states().pop()).toBe('idle');
    } finally { window.electron = original; }
  });
  it('observes a delegated project independently of the manager without occupying a local prompt', () => {
    const main = sessionId('manager'), child = sessionId('project');
    acpChatSessionActions.startPromptAttempt(main, 'main-attempt', 'assignment');
    const admission = (requestId: string): SessionNotification => ({
      sessionId: child, update: { sessionUpdate: 'session_info_update',
        _meta: { 'codebuddy/agent-input': { requestId, seq: 9 } } },
    });
    acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(child, 'run-1'));
    const working = acpChatSessionActions.applyAcpSessionNotification(admission('child-1'));
    expect(working).toMatchObject({ chatState: ChatState.Streaming, activePromptAttemptId: null, promptRequestId: null });
    acpChatSessionActions.finishPromptAttemptIfCurrent(main, 'main-attempt');
    expect(acpChatSessionStore.getSnapshot(child)?.chatState).toBe(ChatState.Streaming);
    acpChatSessionActions.applyAcpGooseSessionNotification(completedSkippedTurnTerminalNotification(child, 'run-1', 'child-1'));
    expect(acpChatSessionActions.applyAcpSessionNotification(admission('child-1')).chatState).toBe(ChatState.Idle);
    expect(acpChatSessionActions.applyAcpSessionNotification(admission('child-2')).chatState).toBe(ChatState.Streaming);
    expect(acpChatSessionStore.getSnapshot(main)?.chatState).toBe(ChatState.Idle);
  });
  it('restores one live background approval after loading its history', async () => {
    const id = sessionId('background-permission-replay');
    const response = requestAcpPermission(permissionRequest(id));
    try {
      acpChatSessionActions.startSessionLoad(id);
      acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(id, 'scheduled-run'));
      acpChatSessionActions.finishSessionLoad(id, session(id));
      restoreAcpPermissionRequestsForSession(id);
      restoreAcpPermissionRequestsForSession(id);
      const snapshot = acpChatSessionStore.getSnapshot(id)!;
      expect(snapshot.chatState).toBe(ChatState.WaitingForUserInput);
      expect(
        snapshot.messages
          .flatMap((message) => message.content)
          .filter((content) => content.type === 'actionRequired' && content.data.id === 'tool-1')
      ).toHaveLength(1);
    } finally {
      cancelAcpPermissionRequestsForSession(id);
      await response;
    }
  });
  it('applies mode updates after cancellation only to the addressed session', () => {
    const first = sessionId('mode-first');
    const second = sessionId('mode-second');
    acpChatSessionActions.finishSessionLoad(first, {
      ...session(first),
      goose_mode: 'danger-full-access',
    });
    acpChatSessionActions.finishSessionLoad(second, {
      ...session(second),
      goose_mode: 'read-only',
    });
    acpChatSessionActions.startPromptAttempt(first, 'mode-attempt', 'user-1');
    acpChatSessionActions.startPromptCancellation(first, 'mode-attempt');
    acpChatSessionActions.clearPromptCancellation(first, 'mode-attempt');
    acpChatSessionActions.applyAcpSessionNotification({
      sessionId: first,
      update: { sessionUpdate: 'current_mode_update', currentModeId: 'workspace-write' },
    });
    expect(acpChatSessionStore.getSnapshot(first)?.session?.goose_mode).toBe('workspace-write');
    expect(acpChatSessionStore.getSnapshot(second)?.session?.goose_mode).toBe('read-only');
    acpChatSessionActions.applyAcpSessionNotification({
      sessionId: first,
      update: { sessionUpdate: 'current_mode_update', currentModeId: 'future-mode' },
    });
    expect(acpChatSessionStore.getSnapshot(first)?.session?.goose_mode).toBeUndefined();
    expect(acpChatSessionStore.getSnapshot(second)?.session?.goose_mode).toBe('read-only');
  });

  const sessionIds = new Set<string>();
  const sessionId = (id: string): string => {
    sessionIds.add(id);
    return id;
  };

  afterEach(() => {
    for (const id of sessionIds) {
      acpChatSessionActions.deleteSnapshot(id);
    }
    sessionIds.clear();
  });

  it('keeps request occupancy after a live terminal and history reload until that RPC settles', () => {
    const id = sessionId('terminal-before-prompt-settle');
    expect(acpChatSessionActions.startPromptRequest(id, 'request-1')).toBe(true);
    acpChatSessionActions.startPromptAttempt(id, 'request-1', 'user-1');
    acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(id, 'run-1'));
    const ended = acpChatSessionActions.applyAcpGooseSessionNotification(
      completedSkippedTurnTerminalNotification(id, 'run-1')
    );
    expect(ended.chatState).toBe(ChatState.Idle);
    expect(ended.activePromptAttemptId).toBeNull();
    expect(ended.thinkingActivity).toBeUndefined();
    expect(ended.promptRequestId).toBe('request-1');
    expect(acpChatSessionActions.startPromptRequest(id, 'request-2')).toBe(false);
    acpChatSessionActions.startSessionLoad(id);
    acpChatSessionActions.finishSessionLoad(id, session(id));
    expect(acpChatSessionStore.getSnapshot(id)?.promptRequestId).toBe('request-1');
    acpChatSessionActions.finishPromptRequest(id, 'stale-request');
    expect(acpChatSessionStore.getSnapshot(id)?.promptRequestId).toBe('request-1');
    acpChatSessionActions.finishPromptRequest(id, 'request-1');
    expect(acpChatSessionStore.getSnapshot(id)?.promptRequestId).toBeNull();
    expect(acpChatSessionActions.startPromptRequest(id, 'request-2')).toBe(true);
    acpChatSessionActions.finishPromptRequest(id, 'request-1');
    expect(acpChatSessionStore.getSnapshot(id)?.promptRequestId).toBe('request-2');
    acpChatSessionActions.finishPromptRequest(id, 'request-2');
  });

  it.each(['cancelled', 'interrupted'] as const)(
    'ends a disconnected prompt after replaying its bound %s terminal',
    (status) => {
      const id = sessionId('disconnected-terminal-' + status);
      acpChatSessionActions.startPromptAttempt(id, 'disconnected-attempt', 'user-1');
      acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(id, 'run-1'));
      acpChatSessionActions.startSessionLoad(id);
      acpChatSessionActions.applyAcpGooseSessionNotification(
        turnTerminalNotification(id, 'run-1', 'native-terminal', status)
      );
      const restored = acpChatSessionActions.finishSessionLoad(id, session(id));
      expect(restored).toMatchObject({
        chatState: ChatState.Idle,
        activePromptAttemptId: null,
        activeRunId: null,
        promptRequestId: null,
      });
    }
  );

  it('does not create request occupancy when replaying history', () => {
    const id = sessionId('history-has-no-request');
    acpChatSessionActions.startSessionLoad(id);
    acpChatSessionActions.applyAcpGooseSessionNotification(
      completedSkippedTurnTerminalNotification(id, 'run-1')
    );
    const ended = acpChatSessionActions.finishSessionLoad(id, session(id));
    expect(ended.chatState).toBe(ChatState.Idle);
    expect(ended.promptRequestId).toBeNull();
  });

  it('finishes session load with session metadata', () => {
    const currentSessionId = sessionId('session-1');
    const initialMessage = message('message-1', 'Hello');

    acpChatSessionActions.setMessages(currentSessionId, [initialMessage]);

    const snapshot = acpChatSessionActions.finishSessionLoad(
      currentSessionId,
      session(currentSessionId)
    );

    expect(snapshot.session?.id).toBe(currentSessionId);
    expect(snapshot.messages).toEqual([initialMessage]);
    expect(snapshot.chatState).toBe(ChatState.Idle);
    expect(snapshot.sessionLoadError).toBeUndefined();
  });

  it('stores workspace re-confirmation separately from generic session load errors', () => {
    const currentSessionId = sessionId('codepro-resume-session');
    const request = {
      sessionId: currentSessionId,
      workingDir: 'D:\\Projects\\Ledger',
    };

    const blocked = acpChatSessionActions.requireWorkspaceReconfirmation(currentSessionId, request);

    expect(blocked.workspaceReconfirmation).toEqual(request);
    expect(blocked.sessionLoadError).toBeUndefined();
    expect(blocked.chatState).toBe(ChatState.Idle);

    const loading = acpChatSessionActions.startSessionLoad(currentSessionId);
    expect(loading.workspaceReconfirmation).toBeUndefined();
  });

  it('keeps multiple session snapshots isolated', () => {
    const firstSessionId = sessionId('session-1');
    const secondSessionId = sessionId('session-2');

    acpChatSessionActions.setMessages(firstSessionId, [message('message-1', 'One')]);
    acpChatSessionActions.setMessages(secondSessionId, [message('message-2', 'Two')]);

    expect(acpChatSessionStore.getSnapshot(firstSessionId)?.messages[0].id).toBe('message-1');
    expect(acpChatSessionStore.getSnapshot(secondSessionId)?.messages[0].id).toBe('message-2');
  });

  it('deletes session snapshots', () => {
    const currentSessionId = sessionId('session-1');

    acpChatSessionActions.setMessages(currentSessionId, [message('message-1', 'One')]);

    acpChatSessionActions.deleteSnapshot(currentSessionId);

    expect(acpChatSessionStore.getSnapshot(currentSessionId)).toBeUndefined();
  });

  it('scopes live tool presentation to new calls in the current session attempt', () => {
    const first = sessionId('tool-presentation');
    const other = sessionId('tool-presentation-other');
    const call = (id: string): SessionNotification => ({
      sessionId: first,
      update: { sessionUpdate: 'tool_call', toolCallId: id, title: 'Read file', status: 'pending' },
    });
    acpChatSessionActions.applyAcpSessionNotification(call('historical'));
    acpChatSessionActions.startPromptAttempt(first, 'attempt-1', 'user-1');
    acpChatSessionActions.applyAcpSessionNotification(call('historical'));
    acpChatSessionActions.applyAcpSessionNotification(call('parallel-a'));
    acpChatSessionActions.applyAcpSessionNotification(call('parallel-b'));
    expect(acpChatSessionStore.getSnapshot(first)?.activeToolCallIds).toEqual([
      'parallel-a',
      'parallel-b',
    ]);
    acpChatSessionActions.applyPermissionRequest(permissionRequest(first, 'parallel-a'));
    expect(acpChatSessionStore.getSnapshot(first)?.activeToolCallIds).toEqual([
      'parallel-a',
      'parallel-b',
    ]);
    acpChatSessionActions.startPromptAttempt(other, 'other-attempt', 'other-user');
    expect(acpChatSessionStore.getSnapshot(other)?.activeToolCallIds).toEqual([]);
    acpChatSessionActions.finishPromptAttemptIfCurrent(first, 'attempt-1');
    expect(acpChatSessionStore.getSnapshot(first)?.activeToolCallIds).toEqual([]);
    acpChatSessionActions.startPromptAttempt(first, 'attempt-2', 'user-2');
    acpChatSessionActions.applyAcpSessionNotification({
      sessionId: first,
      update: { sessionUpdate: 'tool_call_update', toolCallId: 'parallel-a', status: 'completed' },
    });
    acpChatSessionActions.applyAcpSessionNotification(call('parallel-b'));
    expect(acpChatSessionStore.getSnapshot(first)?.activeToolCallIds).toEqual([]);
    acpChatSessionActions.applyAcpSessionNotification(call('new-call'));
    expect(acpChatSessionStore.getSnapshot(first)?.activeToolCallIds).toEqual(['new-call']);
  });

  it('exposes only the current prompt source message id for terminal correlation', () => {
    const currentSessionId = sessionId('source-correlation');

    expect(acpChatSessionStore.getActivePromptSourceUserMessageId(currentSessionId)).toBeNull();
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'source-user-1');
    expect(acpChatSessionStore.getActivePromptSourceUserMessageId(currentSessionId)).toBe(
      'source-user-1'
    );

    acpChatSessionActions.finishPromptAttemptIfCurrent(currentSessionId, 'attempt-1');
    expect(acpChatSessionStore.getActivePromptSourceUserMessageId(currentSessionId)).toBeNull();
  });

  it('ignores stale prompt attempts and leaves the current attempt active', () => {
    const currentSessionId = sessionId('session-1');

    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-a', 'user-a');
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-b', 'user-b');

    expect(
      acpChatSessionActions.finishPromptAttemptIfCurrent(
        currentSessionId,
        'attempt-a',
        'late error'
      )
    ).toBe(false);

    expect(acpChatSessionStore.getSnapshot(currentSessionId)).toMatchObject({
      activePromptAttemptId: 'attempt-b',
      chatState: ChatState.Streaming,
      sessionLoadError: undefined,
    });

    expect(acpChatSessionActions.finishPromptAttemptIfCurrent(currentSessionId, 'attempt-b')).toBe(
      true
    );
    expect(acpChatSessionStore.getSnapshot(currentSessionId)).toMatchObject({
      activePromptAttemptId: null,
      chatState: ChatState.Idle,
    });
  });

  it('stores prompt failures separately from fatal session load errors', () => {
    const currentSessionId = sessionId('session-1');
    const loadedSession = session(currentSessionId);
    acpChatSessionActions.setSessionMetadata(currentSessionId, loadedSession);
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');

    expect(
      acpChatSessionActions.finishPromptAttemptIfCurrent(
        currentSessionId,
        'attempt-1',
        'Submit error: workspace rejected'
      )
    ).toBe(true);

    expect(acpChatSessionStore.getSnapshot(currentSessionId)).toMatchObject({
      session: loadedSession,
      activePromptAttemptId: null,
      chatState: ChatState.Idle,
      promptError: 'Submit error: workspace rejected',
      sessionLoadError: undefined,
    });

    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-2', 'user-2');
    expect(acpChatSessionStore.getSnapshot(currentSessionId)?.promptError).toBeUndefined();
  });

  it('dismisses a prompt error without clearing session state', () => {
    const currentSessionId = sessionId('session-1');
    const loadedSession = session(currentSessionId);
    acpChatSessionActions.setSessionMetadata(currentSessionId, loadedSession);
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.finishPromptAttemptIfCurrent(
      currentSessionId,
      'attempt-1',
      'Submit error: retry available'
    );

    const snapshot = acpChatSessionActions.clearPromptError(currentSessionId);

    expect(snapshot.session).toEqual(loadedSession);
    expect(snapshot.promptError).toBeUndefined();
    expect(snapshot.sessionLoadError).toBeUndefined();
  });

  it('keeps loaded sessions streaming when a prompt attempt is active', () => {
    const currentSessionId = sessionId('session-1');

    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');

    const snapshot = acpChatSessionActions.finishSessionLoad(
      currentSessionId,
      session(currentSessionId)
    );

    expect(snapshot.activePromptAttemptId).toBe('attempt-1');
    expect(snapshot.chatState).toBe(ChatState.Streaming);
  });

  it('tracks prompt cancellation separately from visible prompt activity', () => {
    const currentSessionId = sessionId('session-1');

    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    const cancellationSnapshot = acpChatSessionActions.startPromptCancellation(
      currentSessionId,
      'attempt-1'
    );

    expect(cancellationSnapshot).toMatchObject({
      activePromptAttemptId: null,
      pendingCancelPromptAttemptId: 'attempt-1',
      chatState: ChatState.Idle,
    });

    const staleClearSnapshot = acpChatSessionActions.clearPromptCancellation(
      currentSessionId,
      'attempt-2'
    );
    expect(staleClearSnapshot).toBeUndefined();
    expect(acpChatSessionStore.getSnapshot(currentSessionId)?.pendingCancelPromptAttemptId).toBe(
      'attempt-1'
    );

    const clearedSnapshot = acpChatSessionActions.clearPromptCancellation(
      currentSessionId,
      'attempt-1'
    );

    expect(clearedSnapshot?.pendingCancelPromptAttemptId).toBeNull();
  });

  it('terminalizes running CodePro activities when prompt cancellation starts', () => {
    const currentSessionId = sessionId('session-1');
    acpChatSessionActions.setMessages(currentSessionId, [runningActivityMessage(currentSessionId)]);
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');

    const beforeCancellation = acpChatSessionStore.getSnapshot(currentSessionId);
    const cancellationSnapshot = acpChatSessionActions.startPromptCancellation(
      currentSessionId,
      'attempt-1'
    );
    const activity = cancellationSnapshot?.messages[0].content[0];

    expect(beforeCancellation?.messages[0].content[0]).toMatchObject({
      data: { status: 'running' },
    });

    expect(activity).toMatchObject({
      type: 'systemNotification',
      notificationType: 'codeProActivity',
      data: {
        event_id: 'event-1',
        status: 'stopped',
      },
    });
    expect(
      activity?.type === 'systemNotification' &&
        typeof activity.data === 'object' &&
        activity.data !== null &&
        'finished_at' in activity.data
        ? activity.data.finished_at
        : null
    ).toEqual(expect.any(String));
  });

  it('marks dangling CodePro activities interrupted after a crashed session is restored', () => {
    const currentSessionId = sessionId('crash-recovery-session');

    acpChatSessionActions.startSessionLoad(currentSessionId);
    acpChatSessionActions.setMessages(currentSessionId, [runningActivityMessage(currentSessionId)]);
    const restored = acpChatSessionActions.finishSessionLoad(
      currentSessionId,
      session(currentSessionId)
    );

    expect(restored.chatState).toBe(ChatState.Idle);
    expect(restored.messages[0].content[0]).toMatchObject({
      type: 'systemNotification',
      notificationType: 'codeProActivity',
      data: {
        event_id: 'event-1',
        status: 'interrupted',
        finished_at: expect.any(String),
      },
    });
  });

  it('restores one structured process interruption after replaying an earlier sealed turn, without reopening execution', () => {
    const id = sessionId('process-interruption-replay');
    acpChatSessionActions.startSessionLoad(id);
    acpChatSessionActions.applyAcpGooseSessionNotification(
      turnTerminalNotification(id, 'previous-run', 'previous-terminal')
    );
    const recovered = turnTerminalNotification(
      id,
      'interrupted-run',
      'recovered-terminal',
      'interrupted'
    );
    const record = recovered as unknown as {
      update: { status: { message: string; data: Record<string, unknown> } };
    };
    record.update.status.message = '运行服务中断，请核对已有工作。';
    record.update.status.data.stop_reason = 'process_interrupted';
    record.update.status.data.retry_strategy = 'not_available';
    record.update.status.data.source_user_message_id = 'later-user';
    acpChatSessionActions.applyAcpGooseSessionNotification(recovered);
    acpChatSessionActions.applyAcpGooseSessionNotification(recovered);
    const restored = acpChatSessionActions.finishSessionLoad(id, session(id));
    expect(restored.chatState).toBe(ChatState.Idle);
    expect(restored.activeRunId).toBeNull();
    expect(restored.messages.filter((message) => message.id === 'recovered-terminal')).toHaveLength(
      1
    );
    expect(
      restored.messages.find((message) => message.id === 'recovered-terminal')?.content[0]
    ).toMatchObject({
      type: 'systemNotification',
      notificationType: 'turnTerminal',
      data: {
        status: 'interrupted',
        stop_reason: 'process_interrupted',
        retry_strategy: 'not_available',
      },
    });
  });

  it('updates context usage during a running task and finishes idle compaction without reopening a sealed task', () => {
    const id = sessionId('live-context-maintenance');
    acpChatSessionActions.setMessages(id, [message('user-1', 'Preserve my draft')]);
    acpChatSessionActions.startPromptAttempt(id, 'attempt-1', 'user-1');
    acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(id, 'run-1'));
    for (const used of [21_000, 45_000]) {
      acpChatSessionActions.applyAcpGooseSessionNotification({
        sessionId: id,
        update: {
          sessionUpdate: 'usage_update',
          used,
          contextLimit: 128_000,
          accumulatedInputTokens: used,
          accumulatedOutputTokens: 0,
        },
      });
      expect(acpChatSessionStore.getSnapshot(id)?.tokenState.totalTokens).toBe(used);
      expect(acpChatSessionStore.getSnapshot(id)?.activeRunId).toBe('run-1');
    }
    acpChatSessionActions.startPromptCancellation(id, 'attempt-1');
    acpChatSessionActions.clearPromptCancellation(id, 'attempt-1');
    acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(id, null));
    for (const status of ['started', 'completed'] as const) {
      acpChatSessionActions.applyAcpGooseSessionNotification({
        sessionId: id,
        update: {
          sessionUpdate: 'status_message',
          status: {
            type: 'progress',
            message: 'Context maintenance',
            data: {
              schema_version: 1,
              event: 'compaction_lifecycle',
              operation_id: 'idle-compact',
              status,
              trigger: 'auto',
              started_at: '2026-09-30T03:00:00Z',
            },
          },
        },
      });
      expect(acpChatSessionStore.getSnapshot(id)?.chatState).toBe(
        status === 'started' ? ChatState.Compacting : ChatState.Idle
      );
    }
    acpChatSessionActions.applyAcpGooseSessionNotification({
      sessionId: id,
      update: {
        sessionUpdate: 'usage_update',
        used: 800,
        contextLimit: 128_000,
        accumulatedInputTokens: 70_000,
        accumulatedOutputTokens: 2_000,
      },
    });
    acpChatSessionActions.applyAcpSessionNotification(
      agentMessageChunkNotification(id, 'stale', 'must stay sealed')
    );
    expect(acpChatSessionStore.getSnapshot(id)?.messages.some((m) => m.id === 'stale')).toBe(false);
    expect(acpChatSessionStore.getSnapshot(id)?.tokenState.totalTokens).toBe(800);
    acpChatSessionActions.applyAcpGooseSessionNotification({
      sessionId: id,
      update: {
        sessionUpdate: 'status_message',
        status: {
          type: 'progress',
          message: '',
          data: {
            schema_version: 1,
            event: 'context_meter',
            used: 800,
            contextLimit: 128_000,
            source: 'local_estimate',
            contextSource: 'configured',
          },
        },
      },
    });
    expect(acpChatSessionStore.getSnapshot(id)?.tokenState.contextUsageSource).toBe(
      'local_estimate'
    );
    expect(acpChatSessionStore.getSnapshot(id)?.tokenState.contextCapacitySource).toBe(
      'configured'
    );
    expect(acpChatSessionStore.getSnapshot(id)?.chatState).toBe(ChatState.Idle);
  });

  it('keeps a cancelled turn sealed after late provider and tool events arrive', () => {
    const currentSessionId = sessionId('sealed-session');
    acpChatSessionActions.setMessages(currentSessionId, [message('user-1', 'Run the tests')]);
    acpChatSessionActions.applyAcpGooseSessionNotification(
      runningActivityNotification(currentSessionId)
    );
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-1')
    );
    acpChatSessionActions.startPromptCancellation(currentSessionId, 'attempt-1');
    acpChatSessionActions.clearPromptCancellation(currentSessionId, 'attempt-1');
    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, null)
    );

    const sealedSnapshot = acpChatSessionStore.getSnapshot(currentSessionId);
    const sealedMessageCount = sealedSnapshot?.messages.length;

    acpChatSessionActions.applyAcpSessionNotification(
      agentMessageChunkNotification(currentSessionId, 'late-assistant', 'late response')
    );
    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-1')
    );
    const snapshot = acpChatSessionActions.applyAcpGooseSessionNotification(
      runningActivityNotification(currentSessionId)
    );
    const activity = snapshot.messages
      .find((candidate) => candidate.id === `acp_codepro_activity_${currentSessionId}_event-1`)
      ?.content.find(
        (content) =>
          content.type === 'systemNotification' && content.notificationType === 'codeProActivity'
      );

    expect(snapshot.messages).toHaveLength(sealedMessageCount ?? 0);
    expect(snapshot.messages.some((candidate) => candidate.id === 'late-assistant')).toBe(false);
    expect(snapshot.activeRunId).toBeNull();
    expect(snapshot.chatState).toBe(ChatState.Idle);
    expect(activity).toMatchObject({
      type: 'systemNotification',
      data: { run_id: 'run-1', status: 'stopped' },
    });
  });

  it('accepts the authoritative terminal record while a cancelled turn is sealed', () => {
    const currentSessionId = sessionId('authoritative-terminal-session');
    const toolMessage: Message = {
      id: 'assistant-tool-1',
      role: 'assistant',
      created: 124,
      content: [
        {
          type: 'toolRequest',
          id: 'tool-1',
          toolCall: { name: 'developer__shell', arguments: { command: 'pnpm test' } },
        },
      ],
      metadata: { userVisible: true, agentVisible: true },
    };
    acpChatSessionActions.setMessages(currentSessionId, [
      message('user-1', 'Run the tests'),
      toolMessage,
    ]);
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-1')
    );
    acpChatSessionActions.startPromptCancellation(currentSessionId, 'attempt-1');
    acpChatSessionActions.clearPromptCancellation(currentSessionId, 'attempt-1');

    const snapshot = acpChatSessionActions.applyAcpGooseSessionNotification(
      turnTerminalNotification(currentSessionId, 'run-1', 'persisted-terminal')
    );
    const terminalMessages = snapshot.messages.filter((candidate) =>
      candidate.content.some(
        (content) =>
          content.type === 'systemNotification' && content.notificationType === 'turnTerminal'
      )
    );

    expect(terminalMessages).toHaveLength(1);
    expect(terminalMessages[0]).toMatchObject({
      id: 'persisted-terminal',
      content: [
        {
          type: 'systemNotification',
          data: { run_id: 'run-1', status: 'cancelled' },
        },
      ],
    });
    expect(snapshot.chatState).toBe(ChatState.Idle);
  });

  it('stops showing a running prompt as soon as a completed skipped terminal arrives', () => {
    const currentSessionId = sessionId('completed-skipped-terminal-session');
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-1')
    );

    const snapshot = acpChatSessionActions.applyAcpGooseSessionNotification(
      completedSkippedTurnTerminalNotification(currentSessionId, 'run-1')
    );

    expect(snapshot.activeRunId).toBeNull();
    expect(snapshot.chatState).toBe(ChatState.Idle);
    expect(snapshot.progressMessage).toBeUndefined();
  });

  it.each(['answer-1', 'user-1', null])(
    'restores replay order with active source %s when a live completed terminal arrives before history',
    (sourceId) => {
      const currentSessionId = sessionId('live-terminal-before-history');
      const completed = completedSkippedTurnTerminalNotification(currentSessionId, 'run-1');
      if (sourceId !== null) {
        acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', sourceId);
      }
      acpChatSessionActions.startSessionLoad(currentSessionId);
      acpChatSessionActions.applyAcpGooseSessionNotification(completed);

      const replayUser = (id: string, text: string) =>
        acpChatSessionActions.applyAcpSessionNotification({
          sessionId: currentSessionId,
          update: {
            sessionUpdate: 'user_message_chunk',
            content: { type: 'text', text },
            _meta: { goose: { messageId: id, created: 123 } },
          },
        });
      replayUser('user-1', 'Test add after confirming the command');
      acpChatSessionActions.applyAcpGooseSessionNotification(
        turnTerminalNotification(currentSessionId, 'run-1', 'previous-terminal')
      );
      replayUser('answer-1', 'focused-test: node tests.js');
      acpChatSessionActions.applyAcpSessionNotification({
        sessionId: currentSessionId,
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'The test passed once.' },
          _meta: { goose: { messageId: 'terminal-skipped', created: 124 } },
        },
      });
      acpChatSessionActions.applyAcpGooseSessionNotification(completed);
      const restored = acpChatSessionActions.finishSessionLoad(
        currentSessionId,
        session(currentSessionId)
      );

      expect(restored.messages.map((item) => item.id)).toEqual([
        'user-1',
        'previous-terminal',
        'answer-1',
        'terminal-skipped',
      ]);
      expect(restored.messages[restored.messages.length - 1]?.content).toContainEqual({
        type: 'text',
        text: 'The test passed once.',
      });

      acpChatSessionActions.addPendingLocalSteerMessage(
        currentSessionId,
        message('next-user', 'A different task')
      );
      const repeated = acpChatSessionActions.applyAcpGooseSessionNotification(completed);
      expect(repeated.messages.map((item) => item.id)).toEqual([
        'user-1',
        'previous-terminal',
        'answer-1',
        'terminal-skipped',
        'next-user',
      ]);
      if (sourceId !== 'answer-1') {
        const late = acpChatSessionActions.applyAcpSessionNotification(
          agentMessageChunkNotification(currentSessionId, 'late-message', 'stale output')
        );
        expect(late.messages.map((item) => item.id)).not.toContain('late-message');
      }
    }
  );

  it('replaces deltas received before the authoritative replay boundary without duplicating or reordering them', () => {
    const id = sessionId('schedule-replay-race');
    acpChatSessionActions.startSessionLoad(id);
    acpChatSessionActions.applyAcpSessionNotification(
      agentMessageChunkNotification(id, 'answer', 'Hello')
    );
    const boundary: SessionNotification = {
      sessionId: id,
      update: {
        sessionUpdate: 'session_info_update',
        _meta: { goose: { transcriptReplayStarted: true } },
      },
    };
    acpChatSessionActions.applyAcpSessionNotification(boundary);
    acpChatSessionActions.applyAcpSessionNotification({
      sessionId: id,
      update: {
        sessionUpdate: 'user_message_chunk',
        content: { type: 'text', text: 'Run report' },
        messageId: 'user',
      },
    });
    acpChatSessionActions.applyAcpSessionNotification(
      agentMessageChunkNotification(id, 'answer', 'Hello')
    );
    acpChatSessionActions.applyAcpSessionNotification(
      agentMessageChunkNotification(id, 'answer', ' world')
    );
    const restored = acpChatSessionActions.finishSessionLoad(id, session(id));
    expect(restored.messages.map((item) => item.id)).toEqual(['user', 'answer']);
    expect(restored.messages[1].content).toContainEqual({ type: 'text', text: 'Hello world' });
    // Late markers outside an explicit history load never erase live messages.
    expect(acpChatSessionActions.applyAcpSessionNotification(boundary).messages).toEqual(
      restored.messages
    );
  });

  it('does not reposition a live terminal after a failed history load', () => {
    const currentSessionId = sessionId('failed-load-terminal-order');
    const completed = completedSkippedTurnTerminalNotification(currentSessionId, 'run-1');
    acpChatSessionActions.startSessionLoad(currentSessionId);
    acpChatSessionActions.applyAcpGooseSessionNotification(completed);
    acpChatSessionActions.failSessionLoad(currentSessionId, 'Disconnected');
    acpChatSessionActions.addPendingLocalSteerMessage(
      currentSessionId,
      message('next-user', 'A different task')
    );
    const repeated = acpChatSessionActions.applyAcpGooseSessionNotification(completed);
    expect(repeated.messages.map((item) => item.id)).toEqual(['terminal-skipped', 'next-user']);
  });

  it('keeps a replayed terminal idle after a disconnected prompt is restored', () => {
    const currentSessionId = sessionId('replayed-terminal-session');
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-1')
    );

    acpChatSessionActions.startSessionLoad(currentSessionId);
    const terminalSnapshot = acpChatSessionActions.applyAcpGooseSessionNotification(
      completedSkippedTurnTerminalNotification(currentSessionId, 'run-1')
    );
    const restoredSnapshot = acpChatSessionActions.finishSessionLoad(
      currentSessionId,
      session(currentSessionId)
    );

    expect(terminalSnapshot).toMatchObject({
      activePromptAttemptId: null,
      activeRunId: null,
      pendingCancelPromptAttemptId: null,
      chatState: ChatState.LoadingConversation,
    });
    expect(restoredSnapshot).toMatchObject({
      activePromptAttemptId: null,
      activeRunId: null,
      chatState: ChatState.Idle,
    });
  });

  it('unseals notifications when prompt cancellation is restored', () => {
    const currentSessionId = sessionId('restored-cancellation-session');
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.startPromptCancellation(currentSessionId, 'attempt-1');
    acpChatSessionActions.restorePromptCancellation(currentSessionId, 'attempt-1');

    const snapshot = acpChatSessionActions.applyAcpSessionNotification(
      agentMessageChunkNotification(currentSessionId, 'assistant-after-restore', 'still running')
    );

    expect(snapshot.messages.some((candidate) => candidate.id === 'assistant-after-restore')).toBe(
      true
    );
    expect(snapshot.chatState).toBe(ChatState.Streaming);
  });

  it('keeps answer deltas flowing after the presentation boundary and seals only on the real terminal', () => {
    const id = sessionId('answer-phase-stream');
    acpChatSessionActions.startPromptAttempt(id, 'attempt-1', 'user-1');
    acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(id, 'run-1'));
    acpChatSessionActions.applyAcpSessionNotification(
      agentMessageChunkNotification(id, 'answer', 'FIRST.')
    );
    const phase = acpChatSessionActions.applyAcpGooseSessionNotification({
      sessionId: id,
      update: {
        sessionUpdate: 'status_message',
        status: {
          type: 'progress',
          message: '',
          data: {
            type: 'codepro_response_phase',
            schema_version: 1,
            event_type: 'response_phase',
            event_id: 'phase-1',
            session_id: id,
            run_id: 'run-1',
            source_user_message_id: 'user-1',
            phase: 'answer',
            created_at: 200,
          },
        },
      },
    });
    expect(phase.chatState).toBe(ChatState.Streaming);
    expect(phase.activePromptAttemptId).toBe('attempt-1');
    const streamed = acpChatSessionActions.applyAcpSessionNotification(
      agentMessageChunkNotification(id, 'answer', 'LAST.')
    );
    expect(streamed.messages.find((message) => message.id === 'answer')?.content).toContainEqual({
      type: 'text',
      text: 'FIRST.LAST.',
    });
    const finished = acpChatSessionActions.applyAcpGooseSessionNotification(
      completedSkippedTurnTerminalNotification(id, 'run-1')
    );
    expect(finished.activeRunId).toBeNull();
    const late = acpChatSessionActions.applyAcpSessionNotification(
      agentMessageChunkNotification(id, 'late', 'MUST NOT APPEND')
    );
    expect(late.messages.some((message) => message.id === 'late')).toBe(false);
  });

  it('does not restore a prompt after its authoritative terminal record arrives', () => {
    const currentSessionId = sessionId('terminal-before-restore-session');
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-1')
    );
    acpChatSessionActions.startPromptCancellation(currentSessionId, 'attempt-1');
    acpChatSessionActions.applyAcpGooseSessionNotification(
      turnTerminalNotification(currentSessionId, 'run-1', 'persisted-terminal')
    );

    acpChatSessionActions.applyAcpSessionNotification({
      sessionId: currentSessionId,
      update: { sessionUpdate: 'session_info_update', _meta: { goose: { activeRunId: null } } },
    } as SessionNotification);
    const restoredSnapshot = acpChatSessionActions.restorePromptCancellation(
      currentSessionId,
      'attempt-1'
    );
    const snapshot = acpChatSessionActions.applyAcpGooseSessionNotification(
      runningActivityNotification(currentSessionId, 'run-1', 'late-event')
    );

    expect(restoredSnapshot).toBeUndefined();
    expect(acpChatSessionStore.getSnapshot(currentSessionId)).toMatchObject({
      activePromptAttemptId: null,
      activeRunId: null,
      pendingCancelPromptAttemptId: null,
      chatState: ChatState.Idle,
    });
    expect(
      snapshot.messages.some(
        (candidate) => candidate.id === `acp_codepro_activity_${currentSessionId}_late-event`
      )
    ).toBe(false);
  });

  it('keeps an old run sealed after a new prompt starts', () => {
    const currentSessionId = sessionId('new-prompt-session');
    acpChatSessionActions.applyAcpGooseSessionNotification(
      runningActivityNotification(currentSessionId)
    );
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-1')
    );
    acpChatSessionActions.startPromptCancellation(currentSessionId, 'attempt-1');
    acpChatSessionActions.clearPromptCancellation(currentSessionId, 'attempt-1');

    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-2', 'user-2');
    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-2')
    );
    acpChatSessionActions.applyAcpGooseSessionNotification(
      runningActivityNotification(currentSessionId, 'run-1', 'event-1')
    );
    const snapshot = acpChatSessionActions.applyAcpGooseSessionNotification(
      runningActivityNotification(currentSessionId, 'run-2', 'event-2')
    );

    const activities = snapshot.messages
      .flatMap((candidate) => candidate.content)
      .filter(
        (content) =>
          content.type === 'systemNotification' && content.notificationType === 'codeProActivity'
      );
    expect(snapshot.activeRunId).toBe('run-2');
    expect(snapshot.chatState).toBe(ChatState.Streaming);
    expect(activities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          data: expect.objectContaining({ run_id: 'run-1', status: 'stopped' }),
        }),
        expect.objectContaining({
          data: expect.objectContaining({ run_id: 'run-2', status: 'running' }),
        }),
      ])
    );
  });

  it('accepts host direct-tool approval after a sealed turn without reopening late model activity', () => {
    const id = sessionId('direct-git-after-turn');
    acpChatSessionActions.startPromptAttempt(id, 'attempt-1', 'user-1');
    acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(id, 'run-1'));
    acpChatSessionActions.applyAcpGooseSessionNotification(
      completedSkippedTurnTerminalNotification(id, 'run-1')
    );
    acpChatSessionActions.finishPromptAttemptIfCurrent(id, 'attempt-1');
    const meta = { goose: { directToolCall: true } };
    acpChatSessionActions.applyAcpSessionNotification({
      sessionId: id,
      update: {
        sessionUpdate: 'tool_call',
        toolCallId: 'direct-git',
        title: 'git_stage',
        status: 'in_progress',
        _meta: meta,
      },
    });
    const pending = acpChatSessionActions.applyPermissionRequest({
      ...permissionRequest(id, 'direct-git'),
      _meta: meta,
    });
    expect(pending.chatState).toBe(ChatState.WaitingForUserInput);
    expect(pending.activePromptAttemptId).toBeNull();
    expect(pending.activeRunId).toBeNull();
    expect(pending.messages.flatMap((m) => m.content)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'actionRequired',
          data: expect.objectContaining({ id: 'direct-git' }),
        }),
      ])
    );
    acpChatSessionActions.resolveUserInputRequest(
      id,
      acpPermissionUserInputRequestId('direct-git')
    );
    const finished = acpChatSessionActions.applyAcpSessionNotification({
      sessionId: id,
      update: {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'direct-git',
        status: 'completed',
        _meta: meta,
      },
    });
    expect(finished.chatState).toBe(ChatState.Idle);
    expect(finished.activeToolCallIds).toEqual([]);
    const late = acpChatSessionActions.applyPermissionRequest(
      permissionRequest(id, 'late-model-call')
    );
    expect(late.chatState).toBe(ChatState.Idle);
    expect(JSON.stringify(late.messages)).not.toContain('late-model-call');
  });

  it('keeps the current prompt interactive when an old run terminal arrives late', () => {
    const currentSessionId = sessionId('late-old-terminal-session');
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-1')
    );
    acpChatSessionActions.startPromptCancellation(currentSessionId, 'attempt-1');
    acpChatSessionActions.clearPromptCancellation(currentSessionId, 'attempt-1');

    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-2', 'user-2');
    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-2')
    );
    acpChatSessionActions.applyAcpGooseSessionNotification(
      completedSkippedTurnTerminalNotification(currentSessionId, 'run-1')
    );
    const snapshot = acpChatSessionActions.applyPermissionRequest(
      permissionRequest(currentSessionId, 'computer-focus')
    );

    expect(snapshot).toMatchObject({
      activePromptAttemptId: 'attempt-2',
      activeRunId: 'run-2',
      chatState: ChatState.WaitingForUserInput,
    });
    expect(snapshot.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          content: expect.arrayContaining([
            expect.objectContaining({
              type: 'actionRequired',
              data: expect.objectContaining({ id: 'computer-focus' }),
            }),
          ]),
        }),
      ])
    );
  });

  it('keeps a resumed prompt interactive when an earlier terminal for the same run arrives late', () => {
    const currentSessionId = sessionId('late-same-run-terminal-session');
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-1')
    );
    acpChatSessionActions.startPromptCancellation(currentSessionId, 'attempt-1');
    acpChatSessionActions.clearPromptCancellation(currentSessionId, 'attempt-1');

    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-2', 'user-2');
    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-1')
    );
    acpChatSessionActions.applyAcpGooseSessionNotification(
      completedSkippedTurnTerminalNotification(currentSessionId, 'run-1')
    );
    const snapshot = acpChatSessionActions.applyPermissionRequest(
      permissionRequest(currentSessionId, 'computer-focus')
    );

    expect(snapshot).toMatchObject({
      activePromptAttemptId: 'attempt-2',
      activeRunId: 'run-1',
      chatState: ChatState.WaitingForUserInput,
    });
    expect(snapshot.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          content: expect.arrayContaining([
            expect.objectContaining({
              type: 'actionRequired',
              data: expect.objectContaining({ id: 'computer-focus' }),
            }),
          ]),
        }),
      ])
    );
  });

  it('third repair batch accepts new activity when a sealed run is explicitly resumed', () => {
    const currentSessionId = sessionId('resumed-same-run-activity-session');
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-1')
    );
    acpChatSessionActions.startPromptCancellation(currentSessionId, 'attempt-1');
    acpChatSessionActions.clearPromptCancellation(currentSessionId, 'attempt-1');

    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-2', 'user-2');
    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-1')
    );
    const snapshot = acpChatSessionActions.applyAcpGooseSessionNotification(
      runningActivityNotification(currentSessionId, 'run-1', 'resumed-event')
    );

    expect(snapshot.activeRunId).toBe('run-1');
    expect(snapshot.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: `acp_codepro_activity_${currentSessionId}_resumed-event`,
        }),
      ])
    );
  });

  it('creates one structured terminal anchor for a cancelled tool turn without final text', () => {
    const currentSessionId = sessionId('session-1');
    const userRequest = message('user-1', 'Read the project');
    const firstToolMessage: Message = {
      id: 'assistant-tool-1',
      role: 'assistant',
      created: 124,
      content: [
        {
          type: 'toolRequest',
          id: 'tool-1',
          toolCall: { name: 'developer__text_editor', arguments: { path: 'README.md' } },
        },
      ],
      metadata: { userVisible: true, agentVisible: true },
    };
    const secondToolMessage: Message = {
      id: 'assistant-tool-2',
      role: 'assistant',
      created: 125,
      content: [
        {
          type: 'toolRequest',
          id: 'tool-2',
          toolCall: { name: 'developer__shell', arguments: { command: 'pnpm test' } },
        },
      ],
      metadata: { userVisible: true, agentVisible: true },
    };
    const toolResponseMessage: Message = {
      id: 'tool-response-2',
      role: 'user',
      created: 126,
      content: [
        {
          type: 'toolResponse',
          id: 'tool-2',
          toolResult: { status: 'success', value: { content: 'done' } },
        },
      ],
      metadata: { userVisible: false, agentVisible: true },
    };

    acpChatSessionActions.setMessages(currentSessionId, [
      userRequest,
      firstToolMessage,
      secondToolMessage,
      toolResponseMessage,
    ]);
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');

    const cancellationSnapshot = acpChatSessionActions.startPromptCancellation(
      currentSessionId,
      'attempt-1'
    );
    const terminalMessages = cancellationSnapshot?.messages.filter((candidate) =>
      candidate.content.some(
        (content) =>
          content.type === 'systemNotification' && content.notificationType === 'turnTerminal'
      )
    );

    expect(terminalMessages).toHaveLength(1);
    expect(terminalMessages?.[0]).toMatchObject({
      role: 'assistant',
      metadata: { userVisible: true, agentVisible: false },
      content: [
        {
          type: 'systemNotification',
          notificationType: 'turnTerminal',
          data: {
            schema_version: 1,
            session_id: currentSessionId,
            run_id: 'attempt-1',
            source_user_message_id: 'user-1',
            status: 'cancelled',
            retry_strategy: 'replay_user_request',
            visible_text_available: false,
            tool_action_count: 2,
          },
        },
      ],
    });
  });

  it('restores pending user input tracking when prompt cancellation is restored', () => {
    const currentSessionId = sessionId('session-1');

    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.applyPermissionRequest(permissionRequest(currentSessionId, 'tool-1'));
    acpChatSessionActions.applyElicitationRequest(elicitationRequest(currentSessionId));
    acpChatSessionActions.startPromptCancellation(currentSessionId, 'attempt-1');

    const restoredSnapshot = acpChatSessionActions.restorePromptCancellation(
      currentSessionId,
      'attempt-1'
    );

    expect(restoredSnapshot?.chatState).toBe(ChatState.WaitingForUserInput);

    const afterPermission = acpChatSessionActions.resolveUserInputRequest(
      currentSessionId,
      acpPermissionUserInputRequestId('tool-1')
    );

    expect(afterPermission?.chatState).toBe(ChatState.WaitingForUserInput);

    const afterElicitation = acpChatSessionActions.resolveUserInputRequest(
      currentSessionId,
      acpElicitationUserInputRequestId('acp_elicitation_1')
    );

    expect(afterElicitation?.chatState).toBe(ChatState.Streaming);
  });

  it('removes the terminal anchor when a prompt cancellation is rolled back', () => {
    const currentSessionId = sessionId('session-1');
    const toolMessage: Message = {
      id: 'assistant-tool-1',
      role: 'assistant',
      created: 124,
      content: [
        {
          type: 'toolRequest',
          id: 'tool-1',
          toolCall: { name: 'developer__text_editor', arguments: { path: 'README.md' } },
        },
      ],
      metadata: { userVisible: true, agentVisible: true },
    };
    acpChatSessionActions.setMessages(currentSessionId, [
      message('user-1', 'Read the project'),
      toolMessage,
    ]);
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.startPromptCancellation(currentSessionId, 'attempt-1');

    const restoredSnapshot = acpChatSessionActions.restorePromptCancellation(
      currentSessionId,
      'attempt-1'
    );
    const terminalMessages = restoredSnapshot?.messages.filter((candidate) =>
      candidate.content.some(
        (content) =>
          content.type === 'systemNotification' && content.notificationType === 'turnTerminal'
      )
    );

    expect(restoredSnapshot?.chatState).toBe(ChatState.Streaming);
    expect(terminalMessages).toEqual([]);
  });

  it('waits for prompt cancellation to clear', async () => {
    const currentSessionId = sessionId('session-1');

    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.startPromptCancellation(currentSessionId, 'attempt-1');

    let didResolve = false;
    const waitPromise = acpChatSessionActions
      .waitForPromptCancellation(currentSessionId, 'attempt-1')
      .then(() => {
        didResolve = true;
      });

    await Promise.resolve();
    expect(didResolve).toBe(false);

    acpChatSessionActions.clearPromptCancellation(currentSessionId, 'attempt-1');

    await waitPromise;
    expect(didResolve).toBe(true);
  });

  it('removes pending local steer messages when cancellation starts', () => {
    const currentSessionId = sessionId('session-1');
    const localSteerMessage = {
      ...message('steer-1', 'hello'),
      metadata: { userVisible: true, agentVisible: true, steer: true },
    };

    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.addPendingLocalSteerMessage(currentSessionId, localSteerMessage);

    expect(acpChatSessionStore.getSnapshot(currentSessionId)?.messages).toHaveLength(1);

    const cancellationSnapshot = acpChatSessionActions.startPromptCancellation(
      currentSessionId,
      'attempt-1'
    );

    expect(cancellationSnapshot?.messages).toEqual([]);
  });

  it('keeps confirmed local steer messages when cancellation starts', () => {
    const currentSessionId = sessionId('session-1');
    const localSteerMessage = {
      ...message('steer-1', 'hello'),
      metadata: { userVisible: true, agentVisible: true, steer: true },
    };

    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.addPendingLocalSteerMessage(currentSessionId, localSteerMessage);
    acpChatSessionActions.applyAcpSessionNotification(
      userSteerChunkNotification(currentSessionId, 'steer-1', 'hello')
    );

    const cancellationSnapshot = acpChatSessionActions.startPromptCancellation(
      currentSessionId,
      'attempt-1'
    );

    expect(cancellationSnapshot?.messages).toHaveLength(1);
    expect(cancellationSnapshot?.messages[0].id).toBe('steer-1');
  });

  it('preserves steer text accumulation when another local steer is added', () => {
    const currentSessionId = sessionId('session-1');
    const firstSteerMessage = {
      ...message('steer-1', 'hello'),
      metadata: { userVisible: true, agentVisible: true, steer: true },
    };
    const secondSteerMessage = {
      ...message('steer-2', 'second'),
      metadata: { userVisible: true, agentVisible: true, steer: true },
    };

    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.addPendingLocalSteerMessage(currentSessionId, firstSteerMessage);
    acpChatSessionActions.applyAcpSessionNotification(
      userSteerChunkNotification(currentSessionId, 'steer-1', 'hel')
    );

    acpChatSessionActions.addPendingLocalSteerMessage(currentSessionId, secondSteerMessage);
    const snapshot = acpChatSessionActions.applyAcpSessionNotification(
      userSteerChunkNotification(currentSessionId, 'steer-1', 'lo')
    );

    const firstMessage = snapshot.messages.find((item) => item.id === 'steer-1');
    expect(firstMessage?.content[0]).toMatchObject({ type: 'text', text: 'hello' });
  });

  it('stores active run ids from session info notifications', () => {
    const currentSessionId = sessionId('session-1');

    const snapshot = acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-1')
    );

    expect(snapshot.activeRunId).toBe('run-1');
    expect(acpChatSessionStore.getSnapshot(currentSessionId)?.activeRunId).toBe('run-1');

    const clearedSnapshot = acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, null)
    );

    expect(clearedSnapshot.activeRunId).toBeNull();
  });

  it('settles an ordinary detached prompt on the server release without an old RPC response', () => {
    const id = sessionId('detached-ordinary');
    acpChatSessionActions.startPromptAttempt(id, 'old-attempt', 'user-1');
    acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(id, 'native-operation'));
    const released = acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(id, null));
    expect(released.activePromptAttemptId).toBeNull();
    expect(released.activeRunId).toBeNull();
    expect(released.chatState).toBe(ChatState.Idle);
  });

  it('keeps the active run visible during cancellation until the backend clears it', () => {
    const currentSessionId = sessionId('session-cancelling-run');
    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-1')
    );

    const cancelling = acpChatSessionActions.startPromptCancellation(currentSessionId, 'attempt-1');
    expect(cancelling).toMatchObject({
      activePromptAttemptId: null,
      activeRunId: 'run-1',
      pendingCancelPromptAttemptId: 'attempt-1',
      chatState: ChatState.Idle,
    });

    const cleared = acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, null)
    );
    expect(cleared.activeRunId).toBeNull();
  });

  it('clears active run ids when the prompt attempt finishes', () => {
    const currentSessionId = sessionId('session-1');

    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-1')
    );

    expect(acpChatSessionActions.finishPromptAttemptIfCurrent(currentSessionId, 'attempt-1')).toBe(
      true
    );
    expect(acpChatSessionStore.getSnapshot(currentSessionId)?.activeRunId).toBeNull();
  });

  it('clears active run ids before replaying a session load', () => {
    const currentSessionId = sessionId('session-1');

    acpChatSessionActions.applyAcpSessionNotification(
      activeRunNotification(currentSessionId, 'run-1')
    );

    const snapshot = acpChatSessionActions.startSessionLoad(currentSessionId);

    expect(snapshot.activeRunId).toBeNull();
  });

  it('stores ACP tool notifications and clears them for a new prompt attempt', () => {
    const currentSessionId = sessionId('session-1');

    const snapshot = acpChatSessionActions.applyAcpSessionNotification(
      toolProgressNotification(currentSessionId)
    );

    expect(snapshot.notifications).toHaveLength(1);
    expect(snapshot.notifications[0]).toMatchObject({
      type: 'Notification',
      request_id: 'tool-1',
      message: {
        method: 'notifications/progress',
        params: {
          progressToken: 'scan-repo',
          progress: 3,
        },
      },
    });

    const nextSnapshot = acpChatSessionActions.startPromptAttempt(
      currentSessionId,
      'attempt-1',
      'user-1'
    );

    expect(nextSnapshot.notifications).toEqual([]);
  });

  it('resets replayed messages before starting an unloaded session load', () => {
    const currentSessionId = sessionId('session-1');
    const replayedChunk = agentMessageChunkNotification(currentSessionId, 'message-1', 'Hello');

    acpChatSessionActions.startSessionLoad(currentSessionId);
    acpChatSessionActions.applyAcpSessionNotification(replayedChunk);

    const loadingSnapshot = acpChatSessionActions.startSessionLoad(currentSessionId);
    expect(loadingSnapshot.messages).toEqual([]);

    const replayedSnapshot = acpChatSessionActions.applyAcpSessionNotification(replayedChunk);

    expect(replayedSnapshot.messages).toHaveLength(1);
    expect(replayedSnapshot.messages[0].content).toEqual([{ type: 'text', text: 'Hello' }]);
  });

  it('keeps replay loading until the load response even when historical activity changes state', () => {
    const id = sessionId('replay-presentation-boundary');
    acpChatSessionActions.startSessionLoad(id);
    acpChatSessionActions.applyAcpSessionNotification(
      agentMessageChunkNotification(id, 'history', 'Retained history')
    );
    for (const status of ['started', 'completed'] as const) {
      const snapshot = acpChatSessionActions.applyAcpGooseSessionNotification({
        sessionId: id,
        update: {
          sessionUpdate: 'status_message',
          status: {
            type: 'progress',
            message: 'Historical context maintenance',
            data: {
              schema_version: 1,
              event: 'compaction_lifecycle',
              operation_id: 'old-compaction',
              status,
              trigger: 'auto',
              started_at: '2026-09-30T03:00:00Z',
            },
          },
        },
      });
      expect(snapshot.chatState).toBe(ChatState.LoadingConversation);
      expect(snapshot.messages.some((item) => item.id === 'history')).toBe(true);
    }
    const loaded = acpChatSessionActions.finishSessionLoad(id, session(id));
    expect(loaded.chatState).toBe(ChatState.Idle);
    expect(loaded.messages.some((item) => item.id === 'history')).toBe(true);
  });

  it('keeps a live compaction visible when history loading finishes', () => {
    const id = sessionId('live-compaction-reload');
    acpChatSessionActions.startSessionLoad(id);
    acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(id, 'live-run'));
    acpChatSessionActions.applyAcpGooseSessionNotification({
      sessionId: id,
      update: {
        sessionUpdate: 'status_message',
        status: {
          type: 'progress',
          message: 'Compacting',
          data: {
            schema_version: 1,
            event: 'compaction_lifecycle',
            operation_id: 'live-compact',
            status: 'started',
            trigger: 'manual',
            started_at: '2026-10-15T00:00:00Z',
          },
        },
      },
    });
    expect(acpChatSessionActions.finishSessionLoad(id, session(id)).chatState).toBe(
      ChatState.Compacting
    );
  });

  it('applies permission requests as waiting action-required messages', () => {
    const currentSessionId = sessionId('session-1');

    const snapshot = acpChatSessionActions.applyPermissionRequest(
      permissionRequest(currentSessionId, 'tool-1')
    );

    expect(snapshot.chatState).toBe(ChatState.WaitingForUserInput);
    expect(snapshot.messages).toHaveLength(1);
    expect(snapshot.messages[0].role).toBe('assistant');
    expect(snapshot.messages[0].content[0]).toMatchObject({
      type: 'actionRequired',
      data: {
        actionType: 'toolConfirmation',
        id: 'tool-1',
      },
    });
  });

  it('resumes streaming only after the final pending user input request resolves', () => {
    const currentSessionId = sessionId('session-1');

    acpChatSessionActions.startPromptAttempt(currentSessionId, 'attempt-1', 'user-1');
    acpChatSessionActions.applyPermissionRequest(permissionRequest(currentSessionId, 'tool-1'));
    acpChatSessionActions.applyElicitationRequest(elicitationRequest(currentSessionId));

    const afterElicitation = acpChatSessionActions.resolveUserInputRequest(
      currentSessionId,
      acpElicitationUserInputRequestId('acp_elicitation_1')
    );

    expect(afterElicitation?.chatState).toBe(ChatState.WaitingForUserInput);

    const afterPermission = acpChatSessionActions.resolveUserInputRequest(
      currentSessionId,
      acpPermissionUserInputRequestId('tool-1')
    );

    expect(afterPermission?.chatState).toBe(ChatState.Streaming);
  });

  it('does not resume streaming after user input resolves without an active prompt', () => {
    const currentSessionId = sessionId('session-1');

    acpChatSessionActions.applyPermissionRequest(permissionRequest(currentSessionId, 'tool-1'));

    const snapshot = acpChatSessionActions.resolveUserInputRequest(
      currentSessionId,
      acpPermissionUserInputRequestId('tool-1')
    );

    expect(snapshot?.chatState).toBe(ChatState.WaitingForUserInput);
  });

  it('retains live CodePro task progress while tool and message updates stream', () => {
    const currentSessionId = sessionId('codepro-progress');

    acpChatSessionActions.applyAcpGooseSessionNotification({
      sessionId: currentSessionId,
      update: {
        sessionUpdate: 'status_message',
        status: {
          type: 'progress',
          message: 'CodePro · 正在执行任务\n⏳ task-1: 运行测试',
        },
      },
    } as never);

    const snapshot = acpChatSessionActions.applyAcpSessionNotification(
      agentMessageChunkNotification(currentSessionId, 'assistant-1', '正在检查测试输出')
    );

    expect(snapshot.progressMessage).toContain('task-1');
  });

  it('applies elicitation requests as waiting action-required messages', () => {
    const currentSessionId = sessionId('session-1');

    const snapshot = acpChatSessionActions.applyElicitationRequest(
      elicitationRequest(currentSessionId)
    );

    expect(snapshot.chatState).toBe(ChatState.WaitingForUserInput);
    expect(snapshot.messages).toHaveLength(1);
    expect(snapshot.messages[0].role).toBe('assistant');
    expect(snapshot.messages[0].content[0]).toMatchObject({
      type: 'actionRequired',
      data: {
        actionType: 'elicitation',
        id: 'acp_elicitation_1',
        message: 'Choose a project',
      },
    });
  });

  it('stores submitted elicitation status', () => {
    const currentSessionId = sessionId('session-1');

    acpChatSessionActions.applyElicitationRequest(elicitationRequest(currentSessionId));

    const snapshot = acpChatSessionActions.setElicitationStatus(
      currentSessionId,
      'acp_elicitation_1',
      'submitted'
    );

    expect(snapshot?.messages[0].content[0]).toMatchObject({
      type: 'actionRequired',
      data: {
        actionType: 'elicitation',
        id: 'acp_elicitation_1',
        isSubmitted: true,
        isCancelled: false,
      },
    });
  });

  it('stores cancelled elicitation status', () => {
    const currentSessionId = sessionId('session-1');

    acpChatSessionActions.applyElicitationRequest(elicitationRequest(currentSessionId));

    const snapshot = acpChatSessionActions.setElicitationStatus(
      currentSessionId,
      'acp_elicitation_1',
      'cancelled'
    );

    expect(snapshot?.messages[0].content[0]).toMatchObject({
      type: 'actionRequired',
      data: {
        actionType: 'elicitation',
        id: 'acp_elicitation_1',
        isSubmitted: false,
        isCancelled: true,
      },
    });
  });
});

describe('useAcpChatSessionSnapshot', () => {
  const sessionId = 'hook-session-1';

  it('paints the latest burst once and never delays or overwrites a stop', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    try {
      const id = 'paint-burst';
      acpChatSessionActions.setChatState(id, ChatState.Streaming);
      const view = renderHook(() => useAcpChatSessionSnapshot(id));
      const burst = () => act(() => {
        for (let i = 0; i < 20; i++) acpChatSessionActions.applyAcpSessionNotification({
          sessionId: id,
          update: { sessionUpdate: 'agent_message_chunk', messageId: 'stream', content: { type: 'text', text: 'a' } },
        });
      });
      burst();
      expect(vi.getTimerCount()).toBe(1);
      act(() => { vi.advanceTimersByTime(17); });
      expect(view.result.current?.messages[0].content).toEqual([{ type: 'text', text: 'a'.repeat(20) }]);
      burst();
      act(() => { acpChatSessionActions.setChatState(id, ChatState.Idle); });
      expect(view.result.current?.chatState).toBe(ChatState.Idle);
      expect(view.result.current?.messages[0].content).toEqual([{ type: 'text', text: 'a'.repeat(40) }]);
      expect(vi.getTimerCount()).toBe(0);
      view.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps live meters in the composer without waking progress or hiding the next tool', () => {
    const id = 'streaming-meters';
    acpChatSessionActions.setChatState(id, ChatState.Streaming);
    const progress = renderHook(() => useAcpChatSessionSnapshot(id, true));
    const composer = renderHook(() => useAcpChatSessionSnapshot(id));
    const initial = progress.result.current;
    act(() => {
      acpChatSessionActions.applyAcpGooseSessionNotification({ sessionId: id, update: {
        sessionUpdate: 'usage_update', used: 800, contextLimit: 128_000,
        accumulatedInputTokens: 800, accumulatedOutputTokens: 0,
      } });
    });
    expect(composer.result.current?.tokenState.totalTokens).toBe(800);
    expect(progress.result.current).toBe(initial);
    act(() => {
      acpChatSessionActions.applyAcpSessionNotification({ sessionId: id, update: {
        sessionUpdate: 'tool_call', toolCallId: 'live', title: 'Read', status: 'in_progress',
      } });
    });
    expect(progress.result.current?.messages).toHaveLength(1);
    expect(progress.result.current?.tokenState.totalTokens).toBe(800);
    progress.unmount();
    composer.unmount();
  });

  it('skips hidden text paints, keeps the store live and catches up on activation', async () => {
    const id = 'background-stream';
    acpChatSessionActions.setChatState(id, ChatState.Streaming);
    const view = renderHook((hidden) => useAcpChatSessionSnapshot(id, hidden), { initialProps: true });
    const chunk = () => act(() => {
      acpChatSessionActions.applyAcpSessionNotification({
        sessionId: id,
        update: { sessionUpdate: 'agent_message_chunk', messageId: 'reply', content: { type: 'text', text: 'x' } },
      });
    });
    chunk();
    const first = view.result.current;
    for (let i = 0; i < 50; i++) chunk();
    expect(view.result.current).toBe(first);
    const text = [{ type: 'text', text: 'x'.repeat(51) }];
    expect(acpChatSessionStore.getSnapshot(id)?.messages[0].content).toEqual(text);
    view.rerender(false);
    expect(view.result.current?.messages[0].content).toEqual(text);
    chunk();
    await act(async () => { await new Promise<void>(resolve => requestAnimationFrame(() => resolve())); });
    expect(view.result.current?.messages[0].content).toEqual([{ type: 'text', text: 'x'.repeat(52) }]);
    view.rerender(true);
    act(() => { acpChatSessionActions.setChatState(id, ChatState.WaitingForUserInput); });
    expect(view.result.current?.chatState).toBe(ChatState.WaitingForUserInput);
  });

  it.each(['complete', 'fail'])(
    'applies every history chunk while rendering only load boundaries: %s',
    (outcome) => {
      const { result } = renderHook(() => useAcpChatSessionSnapshot(sessionId));
      act(() => {
        acpChatSessionActions.startSessionLoad(sessionId);
      });
      const loadingSnapshot = result.current;
      for (const text of ['first ', 'second']) {
        act(() => {
          acpChatSessionActions.applyAcpSessionNotification({
            sessionId,
            update: {
              sessionUpdate: 'agent_message_chunk',
              messageId: 'history-answer',
              content: { type: 'text', text },
            },
          });
        });
      }
      expect(result.current).toBe(loadingSnapshot);
      expect(result.current?.chatState).toBe(ChatState.LoadingConversation);
      expect(acpChatSessionStore.getSnapshot(sessionId)?.messages[0].content).toEqual([
        { type: 'text', text: 'first second' },
      ]);
      act(() => {
        if (outcome === 'complete')
          acpChatSessionActions.finishSessionLoad(sessionId, { id: sessionId } as Session);
        else acpChatSessionActions.failSessionLoad(sessionId, 'connection interrupted');
      });
      expect(result.current?.messages[0].content).toEqual([{ type: 'text', text: 'first second' }]);
      expect(result.current?.chatState).toBe(ChatState.Idle);
      if (outcome === 'fail')
        expect(result.current?.sessionLoadError).toBe('connection interrupted');
      act(() => {
        acpChatSessionActions.applyAcpSessionNotification({
          sessionId,
          update: {
            sessionUpdate: 'agent_message_chunk',
            messageId: 'history-answer',
            content: { type: 'text', text: ' live' },
          },
        });
      });
      expect(result.current?.messages[0].content).toEqual([
        { type: 'text', text: 'first second live' },
      ]);
    }
  );

  afterEach(() => {
    acpChatSessionActions.deleteSnapshot(sessionId);
  });

  it('animates live reasoning received from a host-owned run without a local prompt attempt', () => {
    acpChatSessionActions.applyAcpSessionNotification({ sessionId, update: {
      sessionUpdate: 'session_info_update', _meta: { goose: { activeRunId: 'native-run' } },
    } });
    acpChatSessionActions.setChatState(sessionId, ChatState.Thinking);
    acpChatSessionActions.applyAcpSessionNotification({ sessionId, update: {
      sessionUpdate: 'agent_thought_chunk', messageId: 'native-thought',
      content: { type: 'text', text: 'Inspect' },
    } });
    expect(acpChatSessionStore.getSnapshot(sessionId)?.thinkingActivity?.messageId).toBe('native-thought');
    acpChatSessionActions.applyAcpSessionNotification({ sessionId, update: {
      sessionUpdate: 'session_info_update', _meta: { goose: { activeRunId: null } },
    } });
    expect(acpChatSessionStore.getSnapshot(sessionId)?.thinkingActivity).toBeUndefined();
  });

  it('displays one delegated result after the main turn stops and keeps the main chat idle', () => {
    acpChatSessionActions.startPromptAttempt(sessionId, 'main-attempt', 'main-user');
    acpChatSessionActions.startPromptCancellation(sessionId, 'main-attempt');
    const notice = { sessionId, update: { sessionUpdate: 'status_message' as const, status: {
      type: 'notice' as const, message: '项目对话「开发」的本轮任务已完成。',
      data: { event: 'managed_turn_result', requestId: 'assignment-1', finishedAt: '2026-11-12T03:00:00Z' },
    } } };
    acpChatSessionActions.applyAcpGooseSessionNotification(notice);
    const state = acpChatSessionActions.applyAcpGooseSessionNotification(notice);
    expect(state.messages.filter(m => m.id === 'managed_turn_result_assignment-1')).toHaveLength(1);
    expect(state.chatState).toBe(ChatState.Idle);
  });

  it('tracks only live thought arrivals and clears them on tool activity, stop and replay', () => {
    const thought: SessionNotification = {
      sessionId,
      update: {
        sessionUpdate: 'agent_thought_chunk',
        content: { type: 'text', text: 'Inspecting' },
        _meta: { goose: { messageId: 'thought-1' } },
      },
    };
    acpChatSessionActions.applyAcpSessionNotification(thought);
    expect(acpChatSessionStore.getSnapshot(sessionId)?.thinkingActivity).toBeUndefined();
    acpChatSessionActions.startPromptAttempt(sessionId, 'attempt', 'user');
    acpChatSessionActions.applyAcpSessionNotification(thought);
    expect(acpChatSessionStore.getSnapshot(sessionId)?.thinkingActivity?.messageId).toBe(
      'thought-1'
    );
    acpChatSessionActions.applyAcpSessionNotification({
      sessionId,
      update: {
        sessionUpdate: 'tool_call',
        toolCallId: 'write-1',
        title: 'write',
        status: 'pending',
        rawInput: { __inputPreview: true, path: 'app.js', content: 'first' },
      },
    });
    const first = acpChatSessionStore.getSnapshot(sessionId)!;
    expect(first.thinkingActivity).toBeUndefined();
    expect(first.activeToolCallIds).toEqual(['write-1']);
    acpChatSessionActions.applyAcpSessionNotification({
      sessionId,
      update: {
        sessionUpdate: 'tool_call',
        toolCallId: 'write-1',
        title: 'write',
        status: 'pending',
        rawInput: { __inputPreview: true, path: 'app.js', content: 'first\nsecond' },
      },
    });
    const preview = acpChatSessionStore.getSnapshot(sessionId)!;
    const previewCall = preview.messages
      .flatMap((m) => m.content)
      .filter((c) => c.type === 'toolRequest');
    expect(previewCall).toHaveLength(1);
    expect(previewCall[0]).toMatchObject({
      toolCall: { value: { arguments: { content: 'first\nsecond' } } },
    });
    expect(
      first.messages.flatMap((m) => m.content).find((c) => c.type === 'toolRequest')
    ).toMatchObject({ toolCall: { value: { arguments: { content: 'first' } } } });
    acpChatSessionActions.applyAcpSessionNotification({
      sessionId,
      update: {
        sessionUpdate: 'tool_call',
        toolCallId: 'write-1',
        title: 'write',
        status: 'in_progress',
        rawInput: { path: 'app.js', content: 'first\nsecond' },
      },
    });
    const real = acpChatSessionStore
      .getSnapshot(sessionId)!
      .messages.flatMap((m) => m.content)
      .find((c) => c.type === 'toolRequest');
    expect(real).not.toMatchObject({
      toolCall: { value: { arguments: { __inputPreview: true } } },
    });
    acpChatSessionActions.applyAcpSessionNotification({
      sessionId,
      update: {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'write-1',
        status: 'completed',
        content: [],
      },
    });
    expect(acpChatSessionStore.getSnapshot(sessionId)?.activeToolCallIds).toEqual([]);
    acpChatSessionActions.applyAcpSessionNotification(thought);
    acpChatSessionActions.finishPromptAttemptIfCurrent(sessionId, 'attempt');
    expect(acpChatSessionStore.getSnapshot(sessionId)?.thinkingActivity).toBeUndefined();
    acpChatSessionActions.startSessionLoad(sessionId);
    acpChatSessionActions.applyAcpSessionNotification(thought);
    expect(acpChatSessionStore.getSnapshot(sessionId)?.thinkingActivity).toBeUndefined();
  });

  it('subscribes to session store snapshots', () => {
    const { result } = renderHook(() => useAcpChatSessionSnapshot(sessionId));

    expect(result.current).toBeUndefined();

    const nextMessage = message('message-1', 'Hello from hook');
    act(() => {
      acpChatSessionActions.setMessages(sessionId, [nextMessage]);
    });

    expect(result.current?.messages).toEqual([nextMessage]);
  });
});

it('admits a new native scheduled turn after a completed human turn and does not reopen it on duplicate delivery', () => {
  const id = 'native-reminder-after-terminal';
  acpChatSessionActions.startPromptAttempt(id, 'human-attempt', 'user-1');
  acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(id, 'human-run'));
  acpChatSessionActions.applyAcpGooseSessionNotification(
    completedSkippedTurnTerminalNotification(id, 'human-run')
  );
  const reminder: SessionNotification = {
    sessionId: id,
    update: {
      sessionUpdate: 'user_message_chunk',
      content: { type: 'text', text: 'NATIVE_REMINDER' },
      messageId: 'native-source',
      _meta: { goose: { messageId: 'native-source', scheduled: true } },
    },
  };
  const admitted = acpChatSessionActions.applyAcpSessionNotification(reminder);
  expect(admitted.chatState).toBe(ChatState.Streaming);
  expect(admitted.promptRequestId).toBeNull();
  expect(
    admitted.messages.find((message) => message.id === 'native-source')?.metadata.scheduled
  ).toBe(true);
  acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(id, 'native-run'));
  const streamed = acpChatSessionActions.applyAcpSessionNotification(
    agentMessageChunkNotification(id, 'native-answer', 'VISIBLE_NATIVE_ANSWER')
  );
  expect(JSON.stringify(streamed.messages)).toContain('VISIBLE_NATIVE_ANSWER');
  const finished = acpChatSessionActions.applyAcpGooseSessionNotification(
    completedSkippedTurnTerminalNotification(id, 'native-run', 'native-source')
  );
  expect(finished.chatState).toBe(ChatState.Idle);
  acpChatSessionActions.applyAcpSessionNotification(reminder);
  const late = acpChatSessionActions.applyAcpSessionNotification(
    agentMessageChunkNotification(id, 'late-answer', 'MUST_NOT_REOPEN')
  );
  expect(late.chatState).toBe(ChatState.Idle);
  expect(JSON.stringify(late.messages)).not.toContain('MUST_NOT_REOPEN');
  expect(late.messages.filter((message) => message.id === 'native-source')).toHaveLength(1);
});

it('retains capacity provenance across partial usage updates, but never carries it to a different capacity', () => {
  const id = 'capacity-source-partial';
  acpChatSessionActions.setMessages(id, []);
  const initialUpdate = {
    sessionUpdate: 'usage_update' as const,
    used: 100,
    contextLimit: 262144,
    accumulatedInputTokens: 100,
    accumulatedOutputTokens: 0,
    _meta: { harness: { source: 'provider_actual', contextSource: 'fallback' } },
  };
  acpChatSessionActions.applyAcpGooseSessionNotification({ sessionId: id, update: initialUpdate });
  const update = (limit: number) =>
    acpChatSessionActions.applyAcpGooseSessionNotification({
      sessionId: id,
      update: {
        sessionUpdate: 'usage_update',
        used: 200,
        contextLimit: limit,
        accumulatedInputTokens: 200,
        accumulatedOutputTokens: 0,
      },
    });
  update(262144);
  expect(acpChatSessionStore.getSnapshot(id)?.tokenState.contextCapacitySource).toBe('fallback');
  update(1048576);
  expect(acpChatSessionStore.getSnapshot(id)?.tokenState.contextCapacitySource).toBeUndefined();
});

it('settles queued chat on host release without a CodePro run id', () => {
  const id = 'queued-without-run';
  const source: SessionNotification = {
    sessionId: id,
    update: {
      sessionUpdate: 'user_message_chunk',
      content: { type: 'text', text: 'queued question' },
      messageId: 'queued-id',
      _meta: { goose: { messageId: 'queued-id', queuedWhileBusy: true } },
    },
  };
  acpChatSessionActions.applyAcpSessionNotification(source);
  const reply = acpChatSessionActions.applyAcpSessionNotification(
    agentMessageChunkNotification(id, 'reply-id', 'queued answer')
  );
  expect(reply.chatState).toBe(ChatState.Streaming);
  const released = acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(id, null));
  expect(released.chatState).toBe(ChatState.Idle);
  expect(JSON.stringify(released.messages)).toContain('queued answer');
  expect(acpChatSessionActions.applyAcpSessionNotification(source).chatState).toBe(ChatState.Idle);
});

it('shows an automatically delivered queued user bubble after terminal sealing without reopening duplicate input', () => {
  const id = 'queued-human-after-terminal';
  acpChatSessionActions.startPromptAttempt(id, 'human-attempt', 'user-1');
  acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(id, 'human-run'));
  acpChatSessionActions.applyAcpGooseSessionNotification(
    completedSkippedTurnTerminalNotification(id, 'human-run')
  );
  const reminder: SessionNotification = {
    sessionId: id,
    update: {
      sessionUpdate: 'user_message_chunk',
      content: { type: 'text', text: 'NATIVE_REMINDER' },
      messageId: 'native-source',
      _meta: { goose: { messageId: 'native-source', queuedWhileBusy: true } },
    },
  };
  const admitted = acpChatSessionActions.applyAcpSessionNotification(reminder);
  expect(admitted.chatState).toBe(ChatState.Streaming);
  expect(admitted.promptRequestId).toBeNull();
  expect(
    admitted.messages.find((message) => message.id === 'native-source')?.metadata.queuedWhileBusy
  ).toBe(true);
  acpChatSessionActions.applyAcpSessionNotification(activeRunNotification(id, 'native-run'));
  const streamed = acpChatSessionActions.applyAcpSessionNotification(
    agentMessageChunkNotification(id, 'native-answer', 'VISIBLE_NATIVE_ANSWER')
  );
  expect(JSON.stringify(streamed.messages)).toContain('VISIBLE_NATIVE_ANSWER');
  const finished = acpChatSessionActions.applyAcpGooseSessionNotification(
    completedSkippedTurnTerminalNotification(id, 'native-run', 'native-source')
  );
  expect(finished.chatState).toBe(ChatState.Idle);
  acpChatSessionActions.applyAcpSessionNotification(reminder);
  const late = acpChatSessionActions.applyAcpSessionNotification(
    agentMessageChunkNotification(id, 'late-answer', 'MUST_NOT_REOPEN')
  );
  expect(late.chatState).toBe(ChatState.Idle);
  expect(JSON.stringify(late.messages)).not.toContain('MUST_NOT_REOPEN');
  expect(late.messages.filter((message) => message.id === 'native-source')).toHaveLength(1);
});
