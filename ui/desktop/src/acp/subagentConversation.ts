import type { SessionNotification } from '@agentclientprotocol/sdk';
import type { Message } from '../types/message';
import type { PromptActivity } from './chatSessionStore';
import { createAcpSessionNotificationAdapter } from './sessionNotificationAdapter';
import { getAcpControlClient } from './acpConnection';
import { parseToolInputPreview, type ToolInputPreview } from '../types/toolInputPreview';

export interface SubagentConversationEvent {
  seq: number;
  type: string;
  time?: number | string;
  data: Record<string, unknown>;
  truncated?: boolean;
}

export interface SubagentConversationPage {
  sessionId: string;
  childSessionId: string;
  ancestorSessionIds?: string[];
  throughSeq: number;
  hasMore: boolean;
  attributionUnavailable?: boolean;
  memberSource?: SubagentMemberSource;
  events: SubagentConversationEvent[];
}

export interface SubagentMemberSource {
  profileId: string;
  profileRevision: number;
  profileName: string;
  memberName: string;
  sourceKey?: string;
  slotId?: string;
  modelSource: 'slot' | 'role' | 'caller' | 'unknown';
}
export interface SubagentRequestModel {
  seq: number;
  provider: string;
  model: string;
  reasoningEffort?: string;
}

export interface SubagentViewUpdate {
  type: 'reset' | 'history' | 'ready' | 'stream' | 'error';
  events?: SubagentConversationEvent[];
  message?: string;
  active?: {
    attemptId: string;
    turn: number;
    step: number;
    chunks: { type: string; text: string; preview?: ToolInputPreview }[];
  };
  frame?: {
    type: string;
    attemptId: string;
    turn?: number;
    step?: number;
    chunk?: { type: string; text: string; preview?: ToolInputPreview };
  };
}
type Viewer = {
  parent: string;
  child: string;
  receive: (value: SubagentViewUpdate) => void;
  bind: (signal: globalThis.AbortSignal) => void;
};
const viewers = new Map<string, Viewer>();

export function applySubagentViewNotification(
  notification: SessionNotification,
  signal?: globalThis.AbortSignal
) {
  if (notification.update.sessionUpdate !== 'session_info_update') return false;
  const value = notification.update._meta?.['codebuddy/subagent-view'];
  if (!value || typeof value !== 'object' || !('subscriptionId' in value)) return false;
  const viewer = viewers.get(String(value.subscriptionId));
  if (
    !viewer ||
    signal?.aborted ||
    notification.sessionId !== viewer.parent ||
    !('childSessionId' in value) ||
    value.childSessionId !== viewer.child
  )
    return true;
  const update = value as unknown as SubagentViewUpdate;
  if (signal) viewer.bind(signal);
  if (['reset', 'history', 'ready', 'stream', 'error'].includes(update.type))
    viewer.receive(update);
  return true;
}

export function watchSubagentConversation(
  parent: string,
  child: string,
  ancestors: readonly string[] | undefined,
  receive: (value: SubagentViewUpdate) => void
) {
  const subscriptionId = globalThis.crypto.randomUUID();
  let disposed = false;
  let client = getAcpControlClient();
  let detach = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  let boundSignal: globalThis.AbortSignal | undefined;
  const bind = (signal: globalThis.AbortSignal) => {
    if (signal === boundSignal) return;
    detach();
    boundSignal = signal;
    const disconnected = () => {
      if (disposed) return;
      receive({ type: 'error', message: 'Subagent viewing connection closed' });
      // Reopen only the read-only observer after transport recovery. The native
      // snapshot replaces its projection without resuming the child.
      timer = setTimeout(() => {
        client = getAcpControlClient();
        void start();
      }, 1500);
    };
    signal.addEventListener('abort', disconnected, { once: true });
    detach = () => signal.removeEventListener('abort', disconnected);
  };
  viewers.set(subscriptionId, { parent, child, receive, bind });
  const stop = async () => {
    const connection = await client;
    await connection.extMethod('_goose/unstable/subagent/conversation/unfollow', {
      subscriptionId,
    });
  };
  const start = () =>
    client
      .then(async (connection) => {
        if (disposed) return;
        if (connection.signal) bind(connection.signal);
        await connection.extMethod('_goose/unstable/subagent/conversation/follow', {
          sessionId: parent,
          childSessionId: child,
          subscriptionId,
          ...(ancestors ? { ancestorSessionIds: [...ancestors] } : {}),
        });
        if (disposed) await stop();
      })
      .catch((error) => {
        if (!disposed) receive({ type: 'error', message: String(error) });
      });
  void start();
  return () => {
    disposed = true;
    detach();
    clearTimeout(timer);
    viewers.delete(subscriptionId);
    void stop().catch(() => {});
  };
}

export async function readSubagentConversation(
  sessionId: string,
  childSessionId: string,
  afterSeq: number,
  ancestorSessionIds?: readonly string[]
): Promise<SubagentConversationPage> {
  const ancestors = ancestorSessionIds && [...ancestorSessionIds];
  const client = await getAcpControlClient();
  const value = (await client.extMethod('_goose/unstable/subagent/conversation/get', {
    sessionId,
    childSessionId,
    afterSeq,
    ...(ancestors ? { ancestorSessionIds: ancestors } : {}),
  })) as unknown as SubagentConversationPage;
  if (
    value.sessionId !== sessionId ||
    value.childSessionId !== childSessionId ||
    (ancestors !== undefined &&
      (!Array.isArray(value.ancestorSessionIds) ||
        value.ancestorSessionIds.length !== ancestors.length ||
        value.ancestorSessionIds.some((id, index) => id !== ancestors[index]))) ||
    !Number.isSafeInteger(value.throughSeq) ||
    value.throughSeq < afterSeq ||
    !Array.isArray(value.events)
  )
    throw new Error('Invalid subagent conversation response');
  const { memberSource: source, ...page } = value;
  const memberSource = parseSubagentMemberSource(source);
  return { ...page, ...(memberSource ? { memberSource } : {}) };
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const displayString = (value: unknown, limit = 256): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= limit;
function parseSubagentMemberSource(value: unknown): SubagentMemberSource | undefined {
  const source = record(value);
  if (
    !displayString(source.profileId) ||
    !Number.isSafeInteger(source.profileRevision) ||
    Number(source.profileRevision) < 1 ||
    !displayString(source.profileName, 80) ||
    !displayString(source.memberName, 80) ||
    typeof source.modelSource !== 'string' ||
    !['slot', 'role', 'caller', 'unknown'].includes(source.modelSource) ||
    (source.sourceKey !== undefined && !displayString(source.sourceKey, 512)) ||
    (source.slotId !== undefined && !displayString(source.slotId, 64))
  )
    return;
  return {
    profileId: source.profileId,
    profileRevision: Number(source.profileRevision),
    profileName: source.profileName,
    memberName: source.memberName,
    modelSource: source.modelSource as SubagentMemberSource['modelSource'],
    ...(typeof source.sourceKey === 'string' ? { sourceKey: source.sourceKey } : {}),
    ...(typeof source.slotId === 'string' ? { slotId: source.slotId } : {}),
  };
}

// This header records native request configuration, not HTTP delivery or success.
export function subagentRequestModelEvent(
  event: SubagentConversationEvent
): SubagentRequestModel | undefined {
  if (event.type !== 'request/header' || !Number.isSafeInteger(event.seq) || event.seq < 0) return;
  const config = record(record(event.data).config);
  if (
    !displayString(config.provider) ||
    !displayString(config.model) ||
    (config.reasoningEffort !== undefined && !displayString(config.reasoningEffort))
  )
    return;
  return {
    seq: event.seq,
    provider: config.provider,
    model: config.model,
    ...(typeof config.reasoningEffort === 'string'
      ? { reasoningEffort: config.reasoningEffort }
      : {}),
  };
}

export function subagentTurnEvent(event: SubagentConversationEvent) {
  if (event.type === 'turn/start') return { status: 'running' as const };
  if (event.type !== 'turn/end') return;
  const kind = record(event.data.reason).kind;
  const status =
    kind === 'completed'
      ? ('completed' as const)
      : kind === 'aborted' || kind === 'interrupted'
        ? ('interrupted' as const)
        : kind === 'max-tokens' ||
            (kind === 'error' &&
              [
                'OUTPUT_LIMIT_REACHED',
                'OUTPUT_TRUNCATED',
                'OUTPUT_LENGTH_STOP',
                'LOCAL_OUTPUT_BUDGET_EXHAUSTED',
              ].includes(String(record(record(event.data.reason).error).code)))
          ? ('limited' as const)
          : kind === 'blocked'
            ? ('blocked' as const)
            : kind === 'error'
              ? ('failed' as const)
              : undefined;
  const time = new Date(event.time ?? NaN).getTime();
  return { status, endedAt: Number.isFinite(time) ? time : undefined };
}

// A display projection only: it never registers, loads or activates an Agent.
export function createSubagentConversationProjection(sessionId: string) {
  const adapter = createAcpSessionNotificationAdapter();
  let throughSeq = -1;
  let messages: Message[] = [];
  let activity: PromptActivity | undefined;
  let pendingTool: { id: string; name: string; arguments: Record<string, unknown> } | undefined;
  let live:
    | {
        attemptId: string;
        turn?: number;
        step?: number;
        adapter: ReturnType<typeof createAcpSessionNotificationAdapter>;
      }
    | undefined;
  let status:
    | 'running'
    | 'completed'
    | 'failed'
    | 'interrupted'
    | 'limited'
    | 'blocked'
    | undefined;
  const parentInputs = new Map<string, string>();
  let nativeTurn: number | undefined;
  const messageTurns = new Map<string, number | undefined>();
  const endedTurns = new Set<number>();
  const apply = (update: SessionNotification['update']) => {
    for (const change of adapter.apply({ sessionId, update })) {
      if (change.type !== 'messages') continue;
      for (const message of change.messages) {
        if (message.id && !messageTurns.has(message.id)) messageTurns.set(message.id, nativeTurn);
      }
    }
  };
  return {
    append(events: SubagentConversationEvent[], realtime = false): Message[] {
      for (const event of events) {
        // A background reread can recover optional attribution after the
        // transcript was already displayed. Never replay its native messages.
        if (
          event.type === 'tool/call' &&
          typeof event.data.callId === 'string' &&
          typeof event.data.parentUserMessageId === 'string'
        )
          parentInputs.set(event.data.callId, event.data.parentUserMessageId);
        if (event.seq <= throughSeq) continue;
        throughSeq = event.seq;
        const data = event.data;
        const created = new Date(event.time ?? 0).getTime() / 1000;
        const message = record(event.type === 'user/message' ? data : data.message);
        if (
          event.type === 'assistant/message' &&
          live?.turn === data.turn &&
          live?.step === data.step
        ) {
          live = undefined;
          activity = undefined;
        }
        const id = typeof message.id === 'string' ? message.id : `child:${event.seq}`;
        const meta = { goose: { messageId: id, created } };
        const turn = subagentTurnEvent(event);
        if (turn) status = turn.status;
        if (event.type === 'turn/start') nativeTurn = event.seq;
        if (event.type === 'turn/end') {
          if (nativeTurn !== undefined && turn?.status) endedTurns.add(nativeTurn);
          activity = undefined;
          pendingTool = undefined;
          live = undefined;
        }
        if (event.type === 'user/message' || event.type === 'assistant/message') {
          for (const item of Array.isArray(message.content) ? message.content : []) {
            const block = record(item);
            if (
              ['text', 'reasoning'].includes(String(block.type)) &&
              typeof block.text === 'string'
            ) {
              apply({
                sessionUpdate:
                  event.type === 'user/message'
                    ? 'user_message_chunk'
                    : block.type === 'reasoning'
                      ? 'agent_thought_chunk'
                      : 'agent_message_chunk',
                content: { type: 'text', text: block.text },
                messageId: id,
                _meta: meta,
              });
            }
          }
        } else if (
          event.type === 'tool/call' &&
          typeof data.callId === 'string' &&
          typeof data.name === 'string'
        ) {
          let rawInput = {};
          try {
            rawInput =
              typeof data.arguments === 'string'
                ? JSON.parse(data.arguments)
                : record(data.arguments);
          } catch {
            /* Partial arguments remain unavailable. */
          }
          if (realtime) {
            pendingTool = { id: data.callId, name: data.name, arguments: rawInput };
            activity = {
              promptAttemptId: `child-tool:${data.callId}`,
              sourceUserMessageId: '',
              startedAt: Date.now(),
              receivedAt: Date.now(),
              kind: 'tool',
            };
          }
          apply({
            sessionUpdate: 'tool_call',
            toolCallId: data.callId,
            title: data.name,
            status: 'in_progress',
            kind: 'execute',
            rawInput,
            _meta: {
              goose: {
                messageId: `child-tool:${data.callId}`,
                created,
                toolCall: { toolName: data.name, extensionName: 'harness' },
              },
            },
          });
        } else if (event.type === 'tool/result' && typeof message.toolCallId === 'string') {
          if (pendingTool?.id === message.toolCallId) {
            pendingTool = undefined;
            activity = undefined;
          }
          const content = (Array.isArray(message.content) ? message.content : []).flatMap(
            (item) => {
              const block = record(item);
              return block.type === 'text' && typeof block.text === 'string'
                ? [
                    {
                      type: 'content' as const,
                      content: { type: 'text' as const, text: block.text },
                    },
                  ]
                : [];
            }
          );
          apply({
            sessionUpdate: 'tool_call_update',
            toolCallId: message.toolCallId,
            status: message.isError ? 'failed' : 'completed',
            content,
            ...(data.fileResult ? { rawOutput: data.fileResult } : {}),
            _meta: meta,
          });
        }
      }
      let previousTurn: number | undefined;
      messages = adapter.getMessages().map((message) => {
        const turn = message.id ? messageTurns.get(message.id) : undefined;
        const native = turn !== undefined
          ? { start: turn !== previousTurn, ended: endedTurns.has(turn) } : undefined;
        previousTurn = turn;
        return {
          ...message,
          metadata: {
            ...message.metadata,
            ...(native ? { nativeTurn: native } : {}),
          },
          content: message.content.map((entry) =>
            entry.type === 'toolRequest' && parentInputs.has(entry.id)
              ? {
                  ...entry,
                  metadata: { ...entry.metadata, parentUserMessageId: parentInputs.get(entry.id)! },
                }
              : entry
          ),
        };
      });
      return this.messages;
    },
    // Consumers read messages when publishing, not on every incoming delta.
    stream(frame: NonNullable<SubagentViewUpdate['frame']>): void {
      if (frame.type === 'start') {
        live = {
          attemptId: frame.attemptId,
          turn: frame.turn,
          step: frame.step,
          adapter: createAcpSessionNotificationAdapter(),
        };
        pendingTool = undefined;
        activity = {
          promptAttemptId: frame.attemptId,
          sourceUserMessageId: '',
          startedAt: Date.now(),
          execution: { phase: 'model', childCount: 0, modelRequestPhase: 'waiting' },
        };
      }
      if (!live || live.attemptId !== frame.attemptId) return;
      if (frame.type === 'end') {
        live = undefined;
        activity = undefined;
      } else if (frame.chunk?.type === 'tool-call-delta') {
        const preview = parseToolInputPreview(frame.chunk.preview);
        activity = {
          ...activity!,
          receivedAt: Date.now(),
          kind: 'tool',
          execution: {
            phase: 'model',
            childCount: 0,
            modelRequestPhase: 'receiving',
            ...(preview ? { toolInput: preview } : {}),
          },
        };
      } else if (frame.chunk && ['text-delta', 'reasoning-delta'].includes(frame.chunk.type)) {
        activity = {
          ...activity!,
          execution: undefined,
          receivedAt: Date.now(),
          kind: frame.chunk.type === 'text-delta' ? 'text' : 'thought',
        };
        const id = `child-live:${frame.attemptId}`;
        live.adapter.apply({
          sessionId,
          update: {
            sessionUpdate:
              frame.chunk.type === 'reasoning-delta'
                ? 'agent_thought_chunk'
                : 'agent_message_chunk',
            content: { type: 'text', text: frame.chunk.text },
            messageId: id,
            _meta: { goose: { messageId: id } },
          },
        });
      }
    },
    get messages(): Message[] {
      if (!live) return messages;
      const lastId = messages[messages.length - 1]?.id;
      const previousTurn = lastId ? messageTurns.get(lastId) : undefined;
      return [
        ...messages,
        ...live.adapter.getMessages().map((message, index) => ({
          ...message,
          metadata: {
            ...message.metadata,
            ...(nativeTurn !== undefined
              ? { nativeTurn: { start: index === 0 && nativeTurn !== previousTurn, ended: false } }
              : {}),
          },
        })),
      ];
    },
    get streaming() {
      return live !== undefined;
    },
    // Display observations only. A cold open turn alone cannot prove live work.
    get activity() {
      return activity;
    },
    get pendingTool() {
      return pendingTool;
    },
    get status() {
      return status;
    },
  };
}
