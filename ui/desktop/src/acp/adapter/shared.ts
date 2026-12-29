import { isInlineSkillToken } from '../../../../../runtime/inline-skill.mjs';
import type { ToolCall, ToolCallUpdate } from '@agentclientprotocol/sdk';
import type { TokenState } from '../../types/chat';
import type { Message, NotificationEvent } from '../../types/message';
import type { CompactionLifecycle } from '../../types/compactionLifecycle';

export type AcpChatStateChange =
  | { type: 'messages'; messages: Message[] }
  | { type: 'tokenState'; tokenState: Partial<TokenState> }
  | { type: 'progressMessage'; message: string | undefined }
  | { type: 'compactionLifecycle'; lifecycle: CompactionLifecycle }
  | {
      type: 'sessionInfo';
      name?: string;
      activeRunId?: string | null;
    }
  | { type: 'localSteerConfirmed'; messageId: string }
  | { type: 'notification'; notification: NotificationEvent };

export interface AdapterState {
  messages: Message[];
  localSteerTextByMessageId: Map<string, string>;
}

export interface GooseMessageMeta {
  inference?: Message['metadata']['inference'];
  messageId?: string;
  created?: number;
  steer?: boolean;
  presentation?: Message['metadata']['presentation'];
  transcriptReplayStarted?: boolean;
  scheduled?: true;
  queuedWhileBusy?: true;
}

export interface ToolIdentity {
  toolName?: string;
  extensionName?: string;
}

export const DEFAULT_VISIBLE_MESSAGE_METADATA: Message['metadata'] = {
  userVisible: true,
  agentVisible: true,
};

type PublishedMessages = {
  source: Message[];
  messages: Message[];
  positions: Map<Message, number>;
  identities: Map<Message, Message['id']>;
  byId: Map<string, Message[]>;
};
const publishedMessages = new WeakMap<AdapterState, PublishedMessages>();

export function findMessageById(state: AdapterState, id: string, role?: Message['role']): Message | undefined {
  const previous = publishedMessages.get(state);
  if (previous?.source === state.messages && previous.messages.length === state.messages.length) {
    return previous.byId.get(id)?.find(message => !role || message.role === role);
  }
  return state.messages.find(message => message.id === id && (!role || message.role === role));
}

// The adapter still owns mutable input. Publish isolated snapshots, retaining
// unchanged owners when the caller knows every changed message. Unknown or
// merged changes retain the conservative full-copy path.
export function messagesChange(
  state: AdapterState,
  changed?: Message | Message[]
): AcpChatStateChange[] {
  let previous = publishedMessages.get(state);
  const dirty = changed ? (Array.isArray(changed) ? changed : [changed]) : undefined;
  // Adapter owners replace the source array on insertion/removal/reordering.
  // Appends and edits update only their owners; each published list remains
  // isolated, without walking every historical message on every stream chunk.
  const incremental = previous && dirty && previous.source === state.messages &&
    previous.messages.length <= state.messages.length && dirty.every(message => {
      const index = previous!.positions.get(message);
      return index === undefined || (state.messages[index] === message &&
        previous!.identities.get(message) === message.id);
    });
  let messages: Message[];
  if (incremental && previous) {
    messages = previous.messages.slice();
    for (let i = messages.length; i < state.messages.length; i++) {
      const message = state.messages[i];
      previous.positions.set(message, i);
      previous.identities.set(message, message.id);
      if (message.id) {
        const owners = previous.byId.get(message.id) ?? [];
        owners.push(message);
        previous.byId.set(message.id, owners);
      }
      messages.push(cloneMessage(message));
    }
    for (const message of dirty!) {
      const index = previous.positions.get(message);
      if (index !== undefined) messages[index] = cloneMessage(message);
    }
    previous.messages = messages;
  } else {
    const old = previous;
    previous = { source: state.messages, messages: [], positions: new Map(), identities: new Map(), byId: new Map() };
    messages = state.messages.map((message, index) => {
      previous!.positions.set(message, index);
      previous!.identities.set(message, message.id);
      if (message.id) {
        const owners = previous!.byId.get(message.id) ?? [];
        owners.push(message);
        previous!.byId.set(message.id, owners);
      }
      const oldIndex = old?.positions.get(message);
      return dirty && !dirty.includes(message) && oldIndex !== undefined
        ? old!.messages[oldIndex] : cloneMessage(message);
    });
    previous.messages = messages;
    publishedMessages.set(state, previous);
  }
  return [{ type: 'messages', messages }];
}

export function cloneMessage(message: Message): Message {
  return {
    ...message,
    content: message.content.map((content) => ({ ...content })),
    metadata: { ...message.metadata },
  };
}

export function getGooseMessageMeta(update: { _meta?: unknown }): GooseMessageMeta {
  if (!isRecord(update._meta)) {
    return {};
  }

  const goose = update._meta.goose;
  if (!isRecord(goose)) {
    return {};
  }

  const hints = isRecord(goose.presentation) ? goose.presentation : undefined;
  const anchor = typeof hints?.afterMessageId === 'string' && hints.afterMessageId.length > 0 &&
    hints.afterMessageId.length <= 2048 ? { afterMessageId: hints.afterMessageId,
      ...(hints.continuation === true ? { continuation: true as const } : {}),
      ...(hints.continuation === true && typeof hints.retryOf === 'string' && hints.retryOf.length > 0 &&
        hints.retryOf.length <= 2048 ? { retryOf: hints.retryOf } : {}) } : undefined;
  const inlineSkills = Array.isArray(hints?.inlineSkills) ? hints.inlineSkills.filter(skill =>
    isRecord(skill) && typeof skill.name === 'string' && typeof skill.label === 'string' &&
    typeof skill.token === 'string' && isInlineSkillToken(skill.name, skill.token)) : [];
  const inlineFiles = Array.isArray(hints?.inlineFiles) ? hints.inlineFiles.filter(file =>
    isRecord(file) && typeof file.token === 'string' && typeof file.directory === 'boolean') : [];
  return {
    created: typeof goose.created === 'number' ? goose.created : undefined,
    inference: isRecord(goose.inference) && typeof goose.inference.provider === 'string' &&
      typeof goose.inference.requestedModel === 'string'
      ? { provider: goose.inference.provider, requestedModel: goose.inference.requestedModel } : undefined,
    messageId: typeof goose.messageId === 'string' ? goose.messageId : undefined,
    steer: goose.steer === true ? true : undefined,
    scheduled: goose.scheduled === true ? true : undefined,
    queuedWhileBusy: goose.queuedWhileBusy === true ? true : undefined,
    presentation: inlineFiles.length || inlineSkills.length ? {
      ...anchor, ...(inlineFiles.length && { inlineFiles }), ...(inlineSkills.length && { inlineSkills }),
    } : anchor,
    transcriptReplayStarted: goose.transcriptReplayStarted === true ? true : undefined,
  };
}

export function getGooseActiveRunId(update: { _meta?: unknown }): string | null | undefined {
  if (!isRecord(update._meta)) {
    return undefined;
  }

  const goose = update._meta.goose;
  if (!isRecord(goose) || !('activeRunId' in goose)) {
    return undefined;
  }

  return typeof goose.activeRunId === 'string' || goose.activeRunId === null
    ? goose.activeRunId
    : undefined;
}

export { hasDirectToolOrigin } from '../../types/message';

export function rawInputToArguments(rawInput: unknown): Record<string, unknown> {
  return isRecord(rawInput) ? rawInput : {};
}

export function toolIdentity(update: ToolCall | ToolCallUpdate): ToolIdentity {
  if (!isRecord(update._meta)) {
    return {};
  }

  const goose = update._meta.goose;
  if (!isRecord(goose) || !isRecord(goose.toolCall)) {
    return {};
  }

  return {
    toolName: typeof goose.toolCall.toolName === 'string' ? goose.toolCall.toolName : undefined,
    extensionName:
      typeof goose.toolCall.extensionName === 'string' ? goose.toolCall.extensionName : undefined,
  };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
