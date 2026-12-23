import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionNotification } from '@agentclientprotocol/sdk';
import { inputQueueRequest } from '../inputQueue';
import { acpTruncateSessionConversation } from '../sessions';
import { acpChatSessionController } from '../chatSessionController';
import { acpChatSessionActions, acpChatSessionStore } from '../chatSessionStore';
import { acpCancelPrompt, acpPromptSession } from '../prompt';
import { getAcpClient, isAcpRecovering } from '../acpConnection';
import { ChatState } from '../../types/chatState';
import { createUserMessage } from '../../types/message';
import { petTaskFromSnapshot } from '../../pets/petTaskAdapter';

vi.mock('../inputQueue', () => ({ inputQueueRequest: vi.fn() }));
vi.mock('../sessions', async importOriginal => ({
  ...await importOriginal<typeof import('../sessions')>(),
  acpTruncateSessionConversation: vi.fn(),
}));
vi.mock('../prompt', () => ({ acpPromptSession: vi.fn(), acpCancelPrompt: vi.fn() }));
vi.mock('../acpConnection', () => ({ getAcpClient: vi.fn(), isAcpRecovering: vi.fn(() => false) }));
vi.mock('../permissionRequests', () => ({
  cancelAcpPermissionRequestsForSession: vi.fn(),
  restoreAcpPermissionRequestsForSession: vi.fn(),
}));
vi.mock('../elicitationRequests', () => ({ cancelAcpElicitationRequestsForSession: vi.fn() }));

const id = 'isolated-request-barrier';
async function pendingPrompt(acknowledged = true) {
  let resolve!: (value: { stopReason: 'end_turn' | 'cancelled' | 'max_tokens' }) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<{ stopReason: 'end_turn' | 'cancelled' | 'max_tokens' }>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  let signalStart!: () => void;
  const started = new Promise<void>(resolveStart => { signalStart = resolveStart; });
  vi.mocked(acpPromptSession).mockImplementationOnce((...args) => {
    args[5]?.();
    signalStart();
    return promise;
  });
  const user = createUserMessage('isolated queued request');
  const onAccepted = vi.fn();
  const onRejectedBeforeAcceptance = vi.fn();
  const submission = acpChatSessionController.submitMessage(id, user, {
    getCurrentSnapshot: () => acpChatSessionStore.getSnapshot(id),
    onFinish: vi.fn(),
    onAccepted,
    onRejectedBeforeAcceptance,
  });
  await started;
  if (acknowledged)
    acpChatSessionActions.applyAcpSessionNotification({
      sessionId: id,
      update: { sessionUpdate: 'session_info_update', _meta: { goose: { activeRunId: 'run-1' } } },
    } as SessionNotification);
  return { resolve, reject, submission, user, onAccepted, onRejectedBeforeAcceptance };
}

describe('session prompt request barrier with the real chat store', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isAcpRecovering).mockReturnValue(false);
    vi.mocked(acpCancelPrompt).mockResolvedValue(undefined);
  });
  afterEach(() => acpChatSessionActions.deleteSnapshot(id));

  it.each(['success', 'rejected', 'stopped'] as const)('previews edits during a delayed history change (%s)', async outcome => {
    const original = createUserMessage('old question');
    const history = [createUserMessage('earlier'), original, { ...createUserMessage('old answer'), role: 'assistant' as const }];
    const snapshot = () => acpChatSessionStore.getSnapshot(id)!;
    acpChatSessionActions.setMessages(id, history);
    acpChatSessionActions.setChatState(id, ChatState.Idle);
    let finish!: () => void;
    vi.mocked(acpTruncateSessionConversation).mockReturnValueOnce(new Promise<void>((resolve, reject) => {
      finish = () => outcome === 'rejected' ? reject(new Error('edit refused')) : resolve();
    }));
    const editing = acpChatSessionController.updateMessage(id, original.id!, 'replacement', 'edit', {
      getCurrentSnapshot: snapshot, onFinish: vi.fn(),
    });
    expect(snapshot().messages.map(m => m.content)).toEqual([history[0].content, createUserMessage('replacement').content]);
    expect(acpPromptSession).not.toHaveBeenCalled();
    const editId = snapshot().messages[1].id!;
    if (outcome === 'stopped') {
      acpChatSessionController.stop(id);
      expect(snapshot().promptRequestId).toBe(editId);
      vi.mocked(inputQueueRequest).mockResolvedValueOnce({
        version: 1, paused: true, revision: 2, selection: null, activeRunId: null,
        items: ['queued', editId].map(key => ({ id: key, content: key, timestamp: 1,
          desktopGeneration: '', images: [], state: 'pending' as const })),
      });
    }
    if (outcome === 'success') vi.mocked(acpPromptSession).mockResolvedValueOnce({ stopReason: 'end_turn' });
    finish();
    if (outcome === 'rejected') {
      await expect(editing).rejects.toThrow('edit refused');
      expect(snapshot().messages).toEqual(history);
    } else await editing;
    expect(snapshot().promptRequestId).toBeNull();
    if (outcome === 'stopped') {
      expect(snapshot().messages).toEqual(history.slice(0, 1));
      expect(inputQueueRequest).toHaveBeenCalledWith(id, expect.objectContaining({
        action: 'import', items: [expect.objectContaining({ id: editId, content: 'replacement' })],
      }));
      expect(inputQueueRequest).toHaveBeenLastCalledWith(id, expect.objectContaining({
        action: 'reorder', ids: [editId, 'queued'], revision: 2,
      }));
    } else expect(inputQueueRequest).not.toHaveBeenCalled();
    expect(acpPromptSession).toHaveBeenCalledTimes(outcome === 'success' ? 1 : 0);
    expect(snapshot().chatState).toBe(ChatState.Idle);
  });

  it('exposes each plain main-chat completion once by attempt and never marks a cancelled or limited reply completed', async () => {
    acpChatSessionActions.setSessionMetadata(id, {
      id, name: '主对话', global_conversation: true, session_type: 'user',
      created_at: '', updated_at: '', working_dir: '', message_count: 0, extension_data: {},
    });
    const task = () => petTaskFromSnapshot(id, acpChatSessionStore.getSnapshot(id)!);
    const completed = new Set<string>();
    for (const stopReason of ['end_turn', 'end_turn', 'cancelled', 'max_tokens'] as const) {
      const prompt = await pendingPrompt(false);
      expect(task()).toMatchObject({ globalConversation: true, state: 'working' });
      expect(task().terminalId).toBeUndefined();
      const attempt = acpChatSessionStore.getSnapshot(id)!.activePromptAttemptId!;
      prompt.resolve({ stopReason });
      await prompt.submission;
      if (stopReason === 'end_turn') {
        expect(task()).toMatchObject({ state: 'completed', terminalId: attempt });
        completed.add(attempt);
      } else {
        expect(task().state).not.toBe('completed');
      }
    }
    expect(completed.size).toBe(2);
  });

  it('rejects a draft stopped during language lookup and permits resubmission', async () => {
    let resolveLanguage!: () => void;
    vi.mocked(window.electron.getSetting).mockReturnValueOnce(
      new Promise<'system'>(resolve => { resolveLanguage = () => resolve('system'); })
    );
    const rejected = vi.fn();
    const options = {
      getCurrentSnapshot: () => acpChatSessionStore.getSnapshot(id),
      onFinish: vi.fn(),
      onRejectedBeforeAcceptance: rejected,
    };
    const user = createUserMessage('unsent draft');
    const submitting = acpChatSessionController.submitMessage(id, user, options);
    acpChatSessionController.stop(id);
    expect(acpCancelPrompt).not.toHaveBeenCalled();
    resolveLanguage();
    await submitting;
    expect(acpPromptSession).not.toHaveBeenCalled();
    expect(rejected).toHaveBeenCalledOnce();
    expect(acpChatSessionStore.getSnapshot(id)).toMatchObject({
      pendingCancelPromptAttemptId: null, promptRequestId: null, activePromptAttemptId: null,
      messages: [], chatState: ChatState.Idle,
    });
    vi.mocked(acpPromptSession).mockResolvedValueOnce({ stopReason: 'end_turn' });
    await acpChatSessionController.submitMessage(id, user, options);
    expect(acpPromptSession).toHaveBeenCalledOnce();
  });

  it('keeps an initial message editable if stopped while network access is pending', async () => {
    const user = createUserMessage('first question');
    const prompt = vi.fn();
    const transport = await vi.importActual<typeof import('../prompt')>('../prompt');
    vi.mocked(acpPromptSession).mockImplementationOnce(transport.acpPromptSession);
    vi.mocked(getAcpClient).mockResolvedValueOnce({ prompt } as never);
    let ready!: () => void;
    let release!: () => void;
    const started = new Promise<void>(resolve => { ready = resolve; });
    vi.mocked(window.electron.requestNetworkAccess).mockImplementationOnce(() => {
      ready();
      return new Promise<boolean>(resolve => { release = () => resolve(true); });
    });
    vi.mocked(inputQueueRequest).mockResolvedValueOnce({
      version: 1, revision: 1, paused: true, selection: null, activeRunId: null, items: [],
    });
    const submission = acpChatSessionController.submitMessage(id, user, {
      getCurrentSnapshot: () => acpChatSessionStore.getSnapshot(id), onFinish: vi.fn(),
    });
    await started;
    acpChatSessionController.stop(id);
    release();
    await submission;
    expect(prompt).not.toHaveBeenCalled();
    expect(acpCancelPrompt).not.toHaveBeenCalled();
    expect(inputQueueRequest).toHaveBeenCalledWith(id, expect.objectContaining({
      action: 'import', items: [expect.objectContaining({ id: user.id, content: 'first question' })],
    }));
    expect(acpChatSessionStore.getSnapshot(id)).toMatchObject({
      chatState: ChatState.Idle, pendingCancelPromptAttemptId: null, promptRequestId: null,
    });
  });

  it('retains only the matching input acknowledged during cancellation without reopening output', async () => {
    const first = await pendingPrompt(false);
    acpChatSessionController.stop(id);
    const chunk = (messageId: string, user: boolean) => acpChatSessionActions.applyAcpSessionNotification({
      sessionId: id,
      update: { sessionUpdate: user ? 'user_message_chunk' : 'agent_message_chunk',
        messageId, content: { type: 'text', text: 'isolated queued request' } },
    });
    chunk('unrelated', true);
    chunk(first.user.id!, true);
    chunk(first.user.id!, false);
    expect(first.onAccepted).toHaveBeenCalledOnce();
    expect(acpChatSessionStore.getSnapshot(id)?.pendingCancelPromptAttemptId).toBeTruthy();
    first.resolve({ stopReason: 'cancelled' });
    await first.submission;
    chunk(first.user.id!, false);
    expect(first.onRejectedBeforeAcceptance).not.toHaveBeenCalled();
    expect(acpChatSessionStore.getSnapshot(id)).toMatchObject({
      messages: [{ id: first.user.id, role: 'user', content: first.user.content }],
      chatState: ChatState.Idle, activeRunId: null, pendingCancelPromptAttemptId: null,
    });
  });

  it('does not accept an admission-time cancellation without a native acknowledgement and allows the next explicit request', async () => {
    const first = await pendingPrompt(false);
    acpChatSessionController.stop(id);
    acpChatSessionActions.applyAcpSessionNotification({
      sessionId: id,
      update: { sessionUpdate: 'session_info_update', _meta: { goose: { activeRunId: null } } },
    } as SessionNotification);
    first.resolve({ stopReason: 'cancelled' });
    await first.submission;
    expect(first.onAccepted).not.toHaveBeenCalled();
    expect(first.onRejectedBeforeAcceptance).toHaveBeenCalledOnce();
    expect(acpChatSessionStore.getSnapshot(id)).toMatchObject({
      messages: [],
      activePromptAttemptId: null,
      activeRunId: null,
      promptRequestId: null,
      pendingCancelPromptAttemptId: null,
      chatState: ChatState.Idle,
    });
    vi.mocked(acpPromptSession).mockResolvedValueOnce({ stopReason: 'end_turn' });
    const onAccepted = vi.fn();
    await acpChatSessionController.submitMessage(
      id,
      createUserMessage('explicit replacement request'),
      {
        getCurrentSnapshot: () => acpChatSessionStore.getSnapshot(id),
        onAccepted,
        onFinish: vi.fn(),
      }
    );
    expect(onAccepted).toHaveBeenCalledOnce();
    expect(acpPromptSession).toHaveBeenCalledTimes(2);
  });

  it.each(['end_turn', 'max_tokens'] as const)('ends display on terminal but retains the original RPC result %s', async (stopReason) => {
    const first = await pendingPrompt();
    expect(first.onAccepted).toHaveBeenCalledOnce();
    acpChatSessionActions.applyAcpGooseSessionNotification({
      sessionId: id,
      update: {
        sessionUpdate: 'status_message',
        status: {
          type: 'progress',
          message: '',
          data: {
            schema_version: 1,
            session_id: id,
            run_id: 'run-1',
            terminal_message_id: 'terminal-1',
            source_user_message_id: first.user.id,
            status: 'completed',
            checkpoint_id: null,
            retry_strategy: 'not_available',
            visible_text_available: true,
            tool_action_count: 0,
            copy_artifact_ref: null,
            finished_at: '2026-10-16T04:00:00Z',
          },
        },
      },
    });
    expect(acpChatSessionStore.getSnapshot(id)).toMatchObject({
      chatState: ChatState.Idle,
      activePromptAttemptId: null,
      activeRunId: null,
    });
    expect(acpChatSessionStore.getSnapshot(id)?.promptRequestId).toBeTruthy();
    const onRejectedBeforeAcceptance = vi.fn();
    await acpChatSessionController.submitMessage(id, createUserMessage('next request'), {
      getCurrentSnapshot: () => acpChatSessionStore.getSnapshot(id),
      onFinish: vi.fn(),
      onRejectedBeforeAcceptance,
    });
    expect(acpPromptSession).toHaveBeenCalledOnce();
    expect(onRejectedBeforeAcceptance).toHaveBeenCalledOnce();
    first.resolve({ stopReason });
    await first.submission;
    expect(acpChatSessionStore.getSnapshot(id)?.promptRequestId).toBeNull();
    if (stopReason === 'max_tokens')
      expect(acpChatSessionStore.getSnapshot(id)?.promptError).toContain('输出长度限制');
    vi.mocked(acpPromptSession).mockResolvedValueOnce({ stopReason: 'end_turn' });
    await acpChatSessionController.submitMessage(id, createUserMessage('explicit next request'), {
      getCurrentSnapshot: () => acpChatSessionStore.getSnapshot(id),
      onFinish: vi.fn(),
    });
    expect(acpPromptSession).toHaveBeenCalledTimes(2);
  });

  it('does not release occupancy on cancel acknowledgement before the old prompt settles', async () => {
    const first = await pendingPrompt();
    acpChatSessionController.stop(id);
    await Promise.resolve();
    expect(acpCancelPrompt).toHaveBeenCalledWith(id);
    expect(acpChatSessionStore.getSnapshot(id)?.pendingCancelPromptAttemptId).toBeTruthy();
    expect(acpChatSessionStore.getSnapshot(id)?.promptRequestId).toBeTruthy();
    first.resolve({ stopReason: 'cancelled' });
    await first.submission;
    expect(acpChatSessionStore.getSnapshot(id)?.pendingCancelPromptAttemptId).toBeNull();
    expect(acpChatSessionStore.getSnapshot(id)?.promptRequestId).toBeNull();
    expect(acpPromptSession).toHaveBeenCalledOnce();
  });

  it('releases only transport occupancy on reconnect without replaying the accepted request', async () => {
    const first = await pendingPrompt();
    vi.mocked(isAcpRecovering).mockReturnValue(true);
    first.reject(new Error('ACP connection closed'));
    await first.submission;
    const snapshot = acpChatSessionStore.getSnapshot(id);
    expect(snapshot?.promptRequestId).toBeNull();
    expect(snapshot?.activePromptAttemptId).toBeTruthy();
    expect(snapshot?.activeRunId).toBe('run-1');
    expect(acpPromptSession).toHaveBeenCalledOnce();
    expect(first.onAccepted).toHaveBeenCalledOnce();
  });

  it('keeps an unconfirmed cancellation blocked after transport failure until native terminal arrives', async () => {
    const first = await pendingPrompt();
    acpChatSessionController.stop(id);
    first.reject(new Error('transport failed before confirmation'));
    await first.submission;
    expect(acpChatSessionStore.getSnapshot(id)?.promptRequestId).toBeNull();
    expect(acpChatSessionStore.getSnapshot(id)?.pendingCancelPromptAttemptId).toBeTruthy();
    acpChatSessionActions.applyAcpGooseSessionNotification({
      sessionId: id,
      update: {
        sessionUpdate: 'status_message',
        status: {
          type: 'progress',
          message: '',
          data: {
            schema_version: 1,
            session_id: id,
            run_id: 'run-1',
            terminal_message_id: 'cancelled-native',
            source_user_message_id: first.user.id,
            status: 'cancelled',
            checkpoint_id: null,
            retry_strategy: 'replay_user_request',
            visible_text_available: false,
            tool_action_count: 0,
            copy_artifact_ref: null,
            finished_at: '2026-10-16T04:00:00Z',
          },
        },
      },
    });
    expect(acpChatSessionStore.getSnapshot(id)?.pendingCancelPromptAttemptId).toBeTruthy();
    acpChatSessionActions.applyAcpSessionNotification({
      sessionId: id,
      update: { sessionUpdate: 'session_info_update', _meta: { goose: { activeRunId: null } } },
    } as SessionNotification);
    expect(acpChatSessionStore.getSnapshot(id)?.pendingCancelPromptAttemptId).toBeNull();
    expect(acpPromptSession).toHaveBeenCalledOnce();
  });

  it.each(['terminal-first', 'release-first'] as const)(
    'cancels a loaded active run and waits for both native facts: %s',
    async (order) => {
      acpChatSessionActions.applyAcpSessionNotification({
        sessionId: id,
        update: {
          sessionUpdate: 'session_info_update',
          _meta: { goose: { activeRunId: 'loaded-run' } },
        },
      } as SessionNotification);
      expect(acpChatSessionStore.getSnapshot(id)?.activePromptAttemptId).toBeNull();
      acpChatSessionController.stop(id);
      await Promise.resolve();
      expect(acpCancelPrompt).toHaveBeenCalledWith(id);
      expect(acpPromptSession).not.toHaveBeenCalled();
      expect(acpChatSessionStore.getSnapshot(id)).toMatchObject({
        promptRequestId: null,
        pendingCancelPromptAttemptId: 'loaded-run',
        chatState: ChatState.Idle,
      });
      const terminal = (
        runId: string,
        status: 'cancelled' | 'completed' | 'failed' = 'cancelled'
      ) =>
        acpChatSessionActions.applyAcpGooseSessionNotification({
          sessionId: id,
          update: {
            sessionUpdate: 'status_message',
            status: {
              type: 'progress',
              message: '',
              data: {
                schema_version: 1,
                session_id: id,
                run_id: runId,
                terminal_message_id: 'terminal-' + runId,
                source_user_message_id: 'native-source-user',
                status,
                checkpoint_id: null,
                retry_strategy: status === 'completed' ? 'not_available' : 'replay_user_request',
                visible_text_available: false,
                tool_action_count: 0,
                copy_artifact_ref: null,
                finished_at: '2026-10-16T04:00:00Z',
              },
            },
          },
        });
      for (const status of ['cancelled', 'completed', 'failed'] as const) {
        terminal('unrelated-old-run-' + status, status);
        expect(acpChatSessionStore.getSnapshot(id)?.pendingCancelPromptAttemptId).toBe(
          'loaded-run'
        );
        expect(acpChatSessionStore.getSnapshot(id)?.activeRunId).toBe('loaded-run');
      }
      const release = () =>
        acpChatSessionActions.applyAcpSessionNotification({
          sessionId: id,
          update: { sessionUpdate: 'session_info_update', _meta: { goose: { activeRunId: null } } },
        } as SessionNotification);
      if (order === 'release-first') {
        release();
        expect(acpChatSessionStore.getSnapshot(id)?.pendingCancelPromptAttemptId).toBe(
          'loaded-run'
        );
      }
      terminal('loaded-run');
      if (order === 'terminal-first') {
        expect(acpChatSessionStore.getSnapshot(id)?.pendingCancelPromptAttemptId).toBe(
          'loaded-run'
        );
        release();
      }
      expect(acpChatSessionStore.getSnapshot(id)).toMatchObject({
        promptRequestId: null,
        activeRunId: null,
        pendingCancelPromptAttemptId: null,
        chatState: ChatState.Idle,
      });
      expect(acpPromptSession).not.toHaveBeenCalled();
    }
  );
  it('ignores conflicting run notices while cancellation is sealed and still accepts its matching release', () => {
    acpChatSessionActions.applyAcpSessionNotification({
      sessionId: id,
      update: {
        sessionUpdate: 'session_info_update',
        _meta: { goose: { activeRunId: 'old-run' } },
      },
    } as SessionNotification);
    acpChatSessionController.stop(id);
    acpChatSessionActions.applyAcpSessionNotification({
      sessionId: id,
      update: {
        sessionUpdate: 'session_info_update',
        _meta: { goose: { activeRunId: 'replacement-run' } },
      },
    } as SessionNotification);
    expect(acpChatSessionStore.getSnapshot(id)?.activeRunId).toBe('old-run');
    expect(acpChatSessionStore.getSnapshot(id)?.pendingCancelPromptAttemptId).toBe('old-run');
    acpChatSessionActions.applyAcpGooseSessionNotification({
      sessionId: id,
      update: {
        sessionUpdate: 'status_message',
        status: {
          type: 'progress',
          message: '',
          data: {
            schema_version: 1,
            session_id: id,
            run_id: 'old-run',
            terminal_message_id: 'old-terminal',
            source_user_message_id: 'old-user',
            status: 'cancelled',
            checkpoint_id: null,
            retry_strategy: 'replay_user_request',
            visible_text_available: false,
            tool_action_count: 0,
            copy_artifact_ref: null,
            finished_at: '2026-10-16T04:00:00Z',
          },
        },
      },
    });
    acpChatSessionActions.applyAcpSessionNotification({
      sessionId: id,
      update: { sessionUpdate: 'session_info_update', _meta: { goose: { activeRunId: null } } },
    } as SessionNotification);
    expect(acpChatSessionStore.getSnapshot(id)?.pendingCancelPromptAttemptId).toBeNull();
    expect(acpPromptSession).not.toHaveBeenCalled();
  });
});
