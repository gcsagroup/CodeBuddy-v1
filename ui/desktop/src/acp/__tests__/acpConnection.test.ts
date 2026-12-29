import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GOOSE_SERVE_EXITED_USER_MESSAGE } from '../../gooseServeLeaseRegistry';
import type { GooseClientCallbacks } from '@aaif/goose-sdk';

const sdk = vi.hoisted(() => {
  const initialize = vi.fn();
  const instances: MockGooseClient[] = [];

  class MockGooseClient {
    readonly callbacks: GooseClientCallbacks;
    readonly initialize = initialize;
    readonly goose = { toolsCall_unstable: vi.fn() };
    readonly extMethod = vi.fn(async () => ({ paused: false, revision: null, generation: 'current-desktop', owner: null, queue: [] }));
    readonly closed: Promise<void>;
    resolveClosed: () => void = () => undefined;

    constructor(callbacks: () => GooseClientCallbacks) {
      this.callbacks = callbacks();
      this.closed = new Promise<void>((resolve) => {
        this.resolveClosed = resolve;
      });
      instances.push(this);
    }
  }

  return { GooseClient: MockGooseClient, initialize, instances };
});

const transport = vi.hoisted(() => ({
  createWebSocketStream: vi.fn(),
}));

vi.mock('@aaif/goose-sdk', () => ({
  DEFAULT_GOOSE_MCP_HOST_CAPABILITIES: {},
  GooseClient: sdk.GooseClient,
}));

vi.mock('../createWebSocketStream', () => ({
  createWebSocketStream: transport.createWebSocketStream,
}));

describe('ACP connection ownership', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    sdk.initialize.mockReset().mockResolvedValue({});
    sdk.instances.length = 0;
    transport.createWebSocketStream.mockReset().mockImplementation(() => ({
      readable: {},
      writable: {},
      close: vi.fn(),
    }));
    window.electron.getAcpUrl = vi.fn().mockResolvedValue('ws://localhost/acp');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each(['git_push', 'git_revert'] as const)('uses a reviewed %s once on the originating control transport only', async (name) => {
    const { getAcpClient, getAcpControlClient, callConfirmedGitAction } = await import('../acpConnection');
    const fallback = vi.spyOn(await import('../permissionRequests'), 'requestAcpPermission')
      .mockResolvedValue({ outcome: { outcome: 'cancelled' } });
    await getAcpClient();
    await getAcpControlClient();
    const [chat, panel] = sdk.instances;
    const push = name === 'git_push';
    const args = push
      ? { remote: 'origin', branch: 'topic', preflight_id: 'a'.repeat(64) }
      : { commit: 'c'.repeat(40), preflight_id: 'a'.repeat(64) };
    const changes = push ? [{ remote: 'other' }, { branch: 'main' }] : [{ commit: 'd'.repeat(40) }, { extra: true }];
    const request = {
      sessionId: 'git-session',
      _meta: { goose: { directToolCall: true, acceptPushConfirmation: push, acceptRevertConfirmation: !push } },
      toolCall: { toolCallId: name, title: name, rawInput: args },
      options: [{ kind: 'allow_once' as const, optionId: 'allow_once', name: 'Allow once' }],
    };
    const ask = panel.callbacks.requestPermission!;
    panel.goose.toolsCall_unstable.mockImplementationOnce(async () => {
      await chat.callbacks.requestPermission!(request);
      await ask({ ...request, sessionId: 'other' });
      await ask({ ...request, _meta: { goose: { directToolCall: true } } });
      for (const change of [...changes, { preflight_id: 'b'.repeat(64) }]) {
        await ask({ ...request, toolCall: { ...request.toolCall, rawInput: { ...args, ...change } } });
      }
      expect(fallback).toHaveBeenCalledTimes(6);
      expect(await ask(request)).toEqual({ outcome: { outcome: 'selected', optionId: 'allow_once' } });
      await ask(request);
      expect(fallback).toHaveBeenCalledTimes(7);
    });
    await callConfirmedGitAction(request.sessionId, name, args);
    panel.goose.toolsCall_unstable.mockRejectedValueOnce(new Error('disconnected'));
    await expect(callConfirmedGitAction(request.sessionId, name, args)).rejects.toThrow('disconnected');
    await ask(request);
    expect(fallback).toHaveBeenCalledTimes(8);
  });

  it('shares one initialization between concurrent callers', async () => {
    const { getAcpClient } = await import('../acpConnection');

    const [first, second] = await Promise.all([getAcpClient(), getAcpClient()]);

    expect(first).toBe(second);
    expect(sdk.instances).toHaveLength(1);
    expect(sdk.initialize).toHaveBeenCalledTimes(1);
    expect(transport.createWebSocketStream).toHaveBeenCalledTimes(1);
    const { getDesktopOwnership } = await import('../../desktopOwnership');
    expect(getDesktopOwnership().generation).toBe('current-desktop');
  });

  it('dismisses only recipe forms owned by the closed connection', async () => {
    const { getAcpClient, getAcpControlClient } = await import('../acpConnection');
    const { getAcpRecipeParamRequestsSnapshot, cancelAcpRecipeParamRequest } =
      await import('../recipeParamRequests');
    await getAcpClient();
    await getAcpControlClient();
    const pending = sdk.instances.map((client, i) =>
      client.callbacks.unstable_sessionRecipeRequestParams!({
        sessionId: `session-${i}`,
        parameters: [],
      })
    );
    expect(getAcpRecipeParamRequestsSnapshot()).toHaveLength(2);
    sdk.instances[1].resolveClosed();
    await Promise.resolve();
    expect(getAcpRecipeParamRequestsSnapshot().map((r) => r.sessionId)).toEqual(['session-0']);
    await expect(pending[1]).resolves.toEqual({ action: 'cancel' });
    cancelAcpRecipeParamRequest(getAcpRecipeParamRequestsSnapshot()[0].id);
    await pending[0];
  });

  it('dismisses obsolete recipe forms immediately when system resume replaces the transport', async () => {
    const { getAcpClient, reconnectAcpAfterSystemResume } = await import('../acpConnection');
    const { getAcpRecipeParamRequestsSnapshot } = await import('../recipeParamRequests');
    await getAcpClient();
    const pending = sdk.instances[0].callbacks.unstable_sessionRecipeRequestParams!({
      sessionId: 'suspended-session',
      parameters: [],
    });
    reconnectAcpAfterSystemResume();
    expect(getAcpRecipeParamRequestsSnapshot()).toEqual([]);
    await expect(pending).resolves.toEqual({ action: 'cancel' });
    await getAcpClient();
  });

  it('retries an initial connection after initialization times out', async () => {
    sdk.initialize
      .mockImplementationOnce(() => new Promise(() => undefined))
      .mockResolvedValueOnce({});
    const { getAcpClient, subscribeToAcpRecovery } = await import('../acpConnection');
    const listener = vi.fn();
    subscribeToAcpRecovery(listener);

    const client = getAcpClient();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(listener).toHaveBeenCalledWith(true);
    expect(sdk.instances).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(250);
    await client;

    expect(sdk.instances).toHaveLength(2);
    expect(sdk.initialize).toHaveBeenCalledTimes(2);
    expect(transport.createWebSocketStream.mock.results[0].value.close).toHaveBeenCalledOnce();
    expect(listener.mock.calls).toEqual([[true], [false]]);
  });

  it('uses an independent connection for live CodePro control-plane polling', async () => {
    const { getAcpClient, getAcpControlClient } = await import('../acpConnection');

    const promptClient = await getAcpClient();
    const controlClient = await getAcpControlClient();

    expect(controlClient).not.toBe(promptClient);
    expect(sdk.instances).toHaveLength(2);
    expect(sdk.initialize).toHaveBeenCalledTimes(2);
    expect(transport.createWebSocketStream).toHaveBeenCalledTimes(2);
  });

  it('projects background chat broadcasts once while preserving direct control-tool receipts', async () => {
    const { getAcpClient, getAcpControlClient } = await import('../acpConnection');
    const { acpChatSessionStore } = await import('../chatSessionStore');
    await getAcpClient();
    await getAcpControlClient();
    const notification = {
      sessionId: 'scheduled-report',
      update: {
        sessionUpdate: 'agent_message_chunk' as const,
        messageId: 'report-message',
        content: { type: 'text' as const, text: '订单合计 140.00' },
      },
    };
    // Scheduled runs broadcast to both sockets in the same renderer.
    for (const client of sdk.instances) await client.callbacks.sessionUpdate!(notification);
    expect(acpChatSessionStore.getSnapshot('scheduled-report')?.messages[0].content).toEqual([
      { type: 'text', text: '订单合计 140.00' },
    ]);
    await sdk.instances[1].callbacks.sessionUpdate!({
      sessionId: 'scheduled-report',
      update: {
        sessionUpdate: 'tool_call',
        toolCallId: 'direct-git-call',
        title: 'git_commit',
        kind: 'execute',
        status: 'in_progress',
        rawInput: {},
        _meta: { goose: { directToolCall: true, messageId: 'direct-tool:direct-git-call' } },
      },
    });
    expect(
      acpChatSessionStore.getSnapshot('scheduled-report')?.messages.flatMap((m) => m.content)
    ).toContainEqual(expect.objectContaining({ type: 'toolRequest', id: 'direct-git-call' }));
  });

  it('automatically reconnects after close and shares the result between callers', async () => {
    const { getAcpClient } = await import('../acpConnection');
    const firstClient = await getAcpClient();
    const firstStream = transport.createWebSocketStream.mock.results[0].value;

    sdk.instances[0].resolveClosed();
    await Promise.resolve();
    const firstCaller = getAcpClient();
    const secondCaller = getAcpClient();

    await vi.advanceTimersByTimeAsync(249);
    expect(sdk.instances).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1);
    const [firstResult, secondResult] = await Promise.all([firstCaller, secondCaller]);

    expect(firstStream.close).toHaveBeenCalledOnce();
    expect(firstResult).toBe(secondResult);
    expect(firstResult).not.toBe(firstClient);
    expect(sdk.instances).toHaveLength(2);
    expect(transport.createWebSocketStream).toHaveBeenCalledTimes(2);
  });

  it('increases the backoff after a failed reconnect attempt', async () => {
    sdk.initialize
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error('server unavailable'))
      .mockResolvedValueOnce({});
    const { getAcpClient } = await import('../acpConnection');
    await getAcpClient();

    sdk.instances[0].resolveClosed();
    await Promise.resolve();
    const reconnected = getAcpClient();

    await vi.advanceTimersByTimeAsync(250);
    expect(sdk.instances).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(499);
    expect(sdk.instances).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(1);
    await reconnected;

    expect(sdk.instances).toHaveLength(3);
  });

  it('stops reconnecting when the Goose backend has exited', async () => {
    const { getAcpClient, subscribeToAcpRecovery } = await import('../acpConnection');
    const listener = vi.fn();
    subscribeToAcpRecovery(listener);
    await getAcpClient();

    const getAcpUrl = vi
      .fn()
      .mockRejectedValue(
        new Error(`Error invoking remote method 'get-acp-url': ${GOOSE_SERVE_EXITED_USER_MESSAGE}`)
      );
    window.electron.getAcpUrl = getAcpUrl;
    sdk.instances[0].resolveClosed();
    await Promise.resolve();

    const connection = expect(getAcpClient()).rejects.toThrow(GOOSE_SERVE_EXITED_USER_MESSAGE);
    await vi.advanceTimersByTimeAsync(250);
    await connection;

    expect(listener.mock.calls).toEqual([[true], [false]]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(getAcpUrl).toHaveBeenCalledOnce();
  });

  it('reconnects immediately after system resume', async () => {
    const { getAcpClient, reconnectAcpAfterSystemResume } = await import('../acpConnection');
    await getAcpClient();
    const firstStream = transport.createWebSocketStream.mock.results[0].value;

    reconnectAcpAfterSystemResume();
    const reconnected = getAcpClient();
    await reconnected;

    expect(firstStream.close).toHaveBeenCalledOnce();
    expect(sdk.instances).toHaveLength(2);
  });

  it('does nothing on system resume before ACP has been used', async () => {
    const { reconnectAcpAfterSystemResume } = await import('../acpConnection');

    reconnectAcpAfterSystemResume();
    await Promise.resolve();

    expect(sdk.instances).toHaveLength(0);
    expect(transport.createWebSocketStream).not.toHaveBeenCalled();
  });

  it('uses normal backoff when the immediate resume attempt fails', async () => {
    sdk.initialize
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error('network is not ready'))
      .mockResolvedValueOnce({});
    const { getAcpClient, reconnectAcpAfterSystemResume } = await import('../acpConnection');
    await getAcpClient();

    reconnectAcpAfterSystemResume();
    const reconnected = getAcpClient();
    await Promise.resolve();
    expect(sdk.instances).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(249);
    expect(sdk.instances).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(1);
    await reconnected;

    expect(sdk.instances).toHaveLength(3);
  });

  it('supersedes an older retry loop after system resume', async () => {
    const { getAcpClient, reconnectAcpAfterSystemResume } = await import('../acpConnection');
    await getAcpClient();

    sdk.instances[0].resolveClosed();
    await Promise.resolve();
    reconnectAcpAfterSystemResume();
    await getAcpClient();
    expect(sdk.instances).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(250);

    expect(sdk.instances).toHaveLength(2);
  });

  it('notifies subscribers while reconnecting and after recovery', async () => {
    const { getAcpClient, subscribeToAcpRecovery } = await import('../acpConnection');
    const listener = vi.fn();
    subscribeToAcpRecovery(listener);
    await getAcpClient();

    sdk.instances[0].resolveClosed();
    await Promise.resolve();
    expect(listener).toHaveBeenCalledWith(true);

    await vi.advanceTimersByTimeAsync(250);
    await getAcpClient();

    expect(listener).toHaveBeenLastCalledWith(false);
  });
});
