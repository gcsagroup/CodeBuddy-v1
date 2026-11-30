import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientSideConnection } from '@agentclientprotocol/sdk';
import { AcpTransportError, createWebSocketStream } from '../createWebSocketStream';

class FakeWebSocket extends window.EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readonly sent: string[] = [];
  readyState = FakeWebSocket.CONNECTING;

  constructor(readonly url: string) {
    super();
    fakeWebSockets.push(this);
  }

  open(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.dispatchEvent(new Event('open'));
  }

  send(message: string): void {
    this.sent.push(message);
  }

  close(): void {
    if (this.readyState === FakeWebSocket.CLOSED) {
      return;
    }
    this.readyState = FakeWebSocket.CLOSED;
    this.dispatchEvent(new Event('close'));
  }

  fail(): void {
    this.dispatchEvent(new Event('error'));
    this.close();
  }
}

const fakeWebSockets: FakeWebSocket[] = [];

function latestWebSocket(): FakeWebSocket {
  const ws = fakeWebSockets[fakeWebSockets.length - 1];
  if (!ws) {
    throw new Error('Expected a WebSocket to be created');
  }
  return ws;
}

function testRequest() {
  return {
    jsonrpc: '2.0' as const,
    id: 1,
    method: 'test',
  };
}

describe('createWebSocketStream', () => {
  it('preserves mixed legacy and ordered batch notifications, including complete large results, before closing', async () => {
    const stream = createWebSocketStream('ws://localhost/acp');
    const ws = latestWebSocket(); ws.open();
    const reader = stream.readable.getReader();
    const messages = Array.from({ length: 130 }, (_, i) => ({ jsonrpc: '2.0', method: 'session/update',
      params: { index: i, result: i === 64 ? '完整工具结果'.repeat(100000) : `结果${i}` } }));
    for (const packet of [messages.slice(0, 64), messages[64], messages.slice(65, 129), messages[129]])
      ws.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(packet) }));
    ws.close();
    for (const expected of messages) expect((await reader.read()).value).toEqual(expected);
    await expect(reader.read()).rejects.toBeInstanceOf(AcpTransportError);
  });

  it('does not turn a disconnected partial replay into successful SDK completion', async () => {
    const received: unknown[] = [];
    const stream = createWebSocketStream('ws://localhost/acp');
    const connection = new ClientSideConnection(() => ({ sessionUpdate: (value: unknown) => { received.push(value); } }) as never, stream);
    const ws = latestWebSocket(); ws.open();
    const pending = connection.extMethod('session/load', { sessionId: 'old' });
    const failed = expect(pending).rejects.toMatchObject({ dispatchState: 'unknown' });
    await vi.waitFor(() => expect(ws.sent).toHaveLength(1));
    const params = { sessionId: 'old', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '完整内容' } } };
    ws.dispatchEvent(new MessageEvent('message', { data: JSON.stringify([{ jsonrpc: '2.0', method: 'session/update', params }]) }));
    ws.close();
    await failed;
    expect(received).toEqual([params]);
    await connection.closed;
  });

  it('rejects an invalid batch without accepting its partial contents', async () => {
    const stream = createWebSocketStream('ws://localhost/acp');
    const ws = latestWebSocket(); ws.open();
    const reader = stream.readable.getReader();
    ws.dispatchEvent(new MessageEvent('message', { data: JSON.stringify([
      { jsonrpc: '2.0', method: 'session/update', params: {} },
      { jsonrpc: '2.0', id: 1, result: {} },
    ]) }));
    await expect(reader.read()).rejects.toThrow('Invalid ACP notification batch');
  });
  it('preserves every frame in a burst and drains received messages before disconnect', async () => {
    const stream = createWebSocketStream('ws://localhost/acp');
    const ws = latestWebSocket();
    ws.open();
    const reader = stream.readable.getReader();
    const first = reader.read();
    const messages = Array.from({ length: 3000 }, (_, index) => ({
      jsonrpc: '2.0', method: 'session/update', params: { index, content: `result-${index}` },
    }));
    for (const message of messages)
      ws.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
    ws.close();
    const received = [(await first).value];
    for (let index = 1; index < messages.length; index++) received.push((await reader.read()).value);
    expect(received).toEqual(messages);
    await expect(reader.read()).rejects.toMatchObject({ code: 'ACP_TRANSPORT_NOT_SENT' });
  });

  beforeEach(() => {
    fakeWebSockets.length = 0;
    vi.stubGlobal('WebSocket', FakeWebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('waits for the socket to open before sending JSON', async () => {
    const stream = createWebSocketStream('ws://localhost/acp');
    const writer = stream.writable.getWriter();
    const write = writer.write(testRequest());
    const ws = latestWebSocket();

    expect(ws.sent).toEqual([]);

    ws.open();
    await write;

    expect(ws.sent).toEqual(['{"jsonrpc":"2.0","id":1,"method":"test"}']);
  });

  it('closes an idle readable stream with a stable not-sent transport error', async () => {
    const stream = createWebSocketStream('ws://localhost/acp');
    const reader = stream.readable.getReader();
    const ws = latestWebSocket();

    ws.open();
    ws.close();

    await expect(reader.read()).rejects.toMatchObject({
      name: 'AcpTransportError',
      code: 'ACP_TRANSPORT_NOT_SENT',
      dispatchState: 'not_sent',
    });
  });

  it.each([
    {
      event: 'closes',
      trigger: (ws: FakeWebSocket) => ws.close(),
      error: 'ACP WebSocket closed before connection opened',
    },
    {
      event: 'errors',
      trigger: (ws: FakeWebSocket) => ws.fail(),
      error: 'ACP WebSocket connection failed',
    },
  ])(
    'rejects a pending write when the socket $event before opening',
    async ({ trigger, error }) => {
      const stream = createWebSocketStream('ws://localhost/acp');
      const writer = stream.writable.getWriter();
      const write = writer.write(testRequest());

      trigger(latestWebSocket());

      await expect(write).rejects.toMatchObject({
        name: 'AcpTransportError',
        code: 'ACP_TRANSPORT_NOT_SENT',
        dispatchState: 'not_sent',
        message: error,
      });
    }
  );

  it('rejects a write when the socket has closed', async () => {
    const stream = createWebSocketStream('ws://localhost/acp');
    const writer = stream.writable.getWriter();
    const ws = latestWebSocket();

    ws.open();
    ws.close();

    await expect(writer.write(testRequest())).rejects.toMatchObject({
      name: 'AcpTransportError',
      code: 'ACP_TRANSPORT_NOT_SENT',
      dispatchState: 'not_sent',
      message: 'ACP WebSocket connection lost',
    });
  });

  it('propagates submission-unknown through a real pending ACP request', async () => {
    const stream = createWebSocketStream('ws://localhost/acp');
    const connection = new ClientSideConnection(() => ({}) as never, stream);
    const ws = latestWebSocket();
    const pending = connection.extMethod('test/pending', {});

    ws.open();
    await vi.waitFor(() => expect(ws.sent).toHaveLength(1));
    ws.close();

    await expect(pending).rejects.toBeInstanceOf(AcpTransportError);
    await expect(pending).rejects.toMatchObject({
      code: 'ACP_TRANSPORT_SUBMISSION_UNKNOWN',
      dispatchState: 'unknown',
      message: 'ACP WebSocket connection lost',
    });
  });

  it('delivers a received response to the SDK even when the socket closes in the same burst', async () => {
    const stream = createWebSocketStream('ws://localhost/acp');
    const connection = new ClientSideConnection(() => ({}) as never, stream);
    const ws = latestWebSocket();
    ws.open();
    const pending = connection.extMethod('test/complete', {});
    await vi.waitFor(() => expect(ws.sent).toHaveLength(1));
    const { id } = JSON.parse(ws.sent[0]);
    ws.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ jsonrpc: '2.0', id, result: { complete: true } }),
    }));
    ws.close();
    await expect(pending).resolves.toEqual({ complete: true });
    await connection.closed;
  });

  it('propagates not-sent when an ACP request loses the socket before dispatch', async () => {
    const stream = createWebSocketStream('ws://localhost/acp');
    const connection = new ClientSideConnection(() => ({}) as never, stream);
    const pending = connection.extMethod('test/not-sent', {});

    latestWebSocket().close();

    await expect(pending).rejects.toBeInstanceOf(AcpTransportError);
    await expect(pending).rejects.toMatchObject({
      code: 'ACP_TRANSPORT_NOT_SENT',
      dispatchState: 'not_sent',
      message: 'ACP WebSocket closed before connection opened',
    });
  });
});
