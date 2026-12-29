import type { TokenState } from './chat';
import type { BusinessApproval } from './businessApproval';

type JsonObject = Record<string, unknown>;
export type Role = 'user' | 'assistant';

export type Annotations = {
  audience?: Role[];
  lastModified?: string;
  priority?: number;
};

type ContentAnnotations =
  | {
      audience?: Role[];
      lastModified?: string;
      priority?: number;
      _meta?: JsonObject;
    }
  | JsonObject;

export type TextContent = {
  _meta?: JsonObject;
  annotations?: Annotations | JsonObject;
  text: string;
};

export type ImageContent = {
  _meta?: JsonObject;
  annotations?: Annotations | JsonObject;
  data: string;
  mimeType: string;
};

export type ContentBlock =
  | ({ type: 'text' } & RawTextContent)
  | ({ type: 'image' } & RawImageContent)
  | ({ type: 'resource' } & RawEmbeddedResource)
  | ({ type: 'audio' } & RawAudioContent)
  | ({ type: 'resource_link' } & RawResource);

type RawTextContent = {
  _meta?: JsonObject;
  annotations?: ContentAnnotations;
  text: string;
};

type RawImageContent = {
  _meta?: JsonObject;
  annotations?: ContentAnnotations;
  data: string;
  mimeType: string;
};

type RawAudioContent = {
  data: string;
  mimeType: string;
};

type RawEmbeddedResource = {
  _meta?: JsonObject;
  resource: ResourceContents;
};

type RawResource = {
  _meta?: JsonObject;
  description?: string;
  icons?: ContentIcon[];
  mimeType?: string;
  name: string;
  size?: number;
  title?: string;
  uri: string;
};

type ResourceContents =
  | {
      _meta?: JsonObject;
      mimeType?: string;
      text: string;
      uri: string;
    }
  | {
      _meta?: JsonObject;
      blob: string;
      mimeType?: string;
      uri: string;
    };

type ContentIcon = {
  mimeType?: string;
  sizes?: string[];
  src: string;
  theme?: 'light' | 'dark' | JsonObject;
};

export type SystemNotificationType =
  | 'thinkingMessage'
  | 'progressMessage'
  | 'codeProActivity'
  | 'turnTerminal'
  | 'inlineMessage'
  | 'creditsExhausted';

export type SystemNotificationContent = {
  data?: unknown;
  msg: string;
  notificationType: SystemNotificationType;
};

export type ActionRequired = {
  data: ActionRequiredData;
};

export type ToolPermissionClass =
  | 'read_only'
  | 'workspace_write'
  | 'external_write'
  | 'high_risk'
  | 'forbidden'
  | 'legacy';

export type ToolExtensionSource =
  | 'platform'
  | 'builtin'
  | 'external_stdio'
  | 'external_http'
  | 'frontend'
  | 'inline_python'
  | 'unknown';

export type ToolAuthorizationScope = 'task' | 'session' | 'global' | 'unknown';

export type ToolPermissionAction = 'allow_once' | 'always_allow' | 'deny_once' | 'always_deny';

export type ActionRequiredData =
  | {
      actionType: 'toolConfirmation';
      arguments: JsonObject;
      id: string;
      prompt?: string | null;
      toolName: string;
      permissionClass?: ToolPermissionClass;
      extensionSource?: ToolExtensionSource;
      authorizationScope?: ToolAuthorizationScope;
      authorizationGroup?: 'computer_control' | 'mcp_module' | 'web_read';
      authorizationModule?: { name: string; displayName: string };
      authorizationTarget?: string;
      taskWorkspaceRoot?: string;
      businessApproval?: BusinessApproval;
      availableActions?: ToolPermissionAction[];
    }
  | {
      actionType: 'elicitation';
      id: string;
      message: string;
      requested_schema: unknown;
      expiresAt?: number;
      isExpired?: boolean;
      nativeQuestion?: boolean;
      continued?: boolean;
    }
  | {
      action?: string;
      actionType: 'elicitationResponse';
      id: string;
      user_data: unknown;
    };

export type FrontendToolRequest = {
  id: string;
  toolCall: JsonObject;
};

export type ThinkingContent = {
  signature: string;
  thinking: string;
};

export type RedactedThinkingContent = {
  data: string;
};

export type ToolConfirmationRequest = {
  arguments: JsonObject;
  id: string;
  prompt?: string | null;
  toolName: string;
};

export type ToolRequest = {
  _meta?: JsonObject;
  id: string;
  metadata?: JsonObject;
  toolCall: JsonObject;
};

export type ToolResponse = {
  id: string;
  metadata?: JsonObject;
  toolResult: JsonObject;
};

export type InferenceMetadata = {
  provider: string;
  requestedModel: string;
  resolvedModel?: string | null;
};

/** Mirrors the backend `MessageUsage` schema (camelCase). */
export type MessageUsage = {
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
  cacheReadTokens?: number | null;
  cacheWriteTokens?: number | null;
  cost?: number | null;
  costSource?: 'provider_reported' | 'estimated' | null;
  elapsedMs?: number | null;
  timeToFirstTokenMs?: number | null;
  isCompaction?: boolean;
};

export type MessageMetadata = {
  queuedWhileBusy?: true;
  desktopGeneration?: string;
  goalRequest?: GoalRequest;
  planMode?: boolean;
  agentVisible: boolean;
  // Presentation only: a queued request is not yet admitted to the model.
  pendingDelivery?: 'pending' | 'unconfirmed';
  scheduled?: true;
  presentation?: {
    afterMessageId?: string;
    continuation?: true;
    retryOf?: string;
    inlineSkills?: InlineSkill[];
    inlineFiles?: { token: string; directory: boolean }[];
  };
  resumedRequestId?: string;
  retryAnswerOnly?: true;
  inference?: InferenceMetadata | null;
  steer?: boolean;
  // Read-only native transcript projection; never an execution or persistence fact.
  nativeTurn?: { start: boolean; ended: boolean };
  usage?: MessageUsage | null;
  // Replay-only presentation fact: the receipt has no matching source message.
  usageUnattributed?: true;
  userVisible: boolean;
};

export type MessageContent =
  | (TextContent & { type: 'text' })
  | (ImageContent & { type: 'image' })
  | (ToolRequest & { type: 'toolRequest' })
  | (ToolResponse & { type: 'toolResponse' })
  | (ToolConfirmationRequest & { type: 'toolConfirmationRequest' })
  | (ActionRequired & { type: 'actionRequired' })
  | (FrontendToolRequest & { type: 'frontendToolRequest' })
  | (ThinkingContent & { type: 'thinking' })
  | (RedactedThinkingContent & { type: 'redactedThinking' })
  | (SystemNotificationContent & { type: 'systemNotification' });

export type Message = {
  content: MessageContent[];
  created: number;
  id?: string | null;
  metadata: MessageMetadata;
  role: Role;
};

export type Conversation = Message[];

export type MessageEvent =
  | {
      message: Message;
      token_state: TokenState;
      type: 'Message';
    }
  | {
      message_id?: string | null;
      usage: MessageUsage;
      type: 'MessageUsage';
    }
  | {
      error: string;
      type: 'Error';
    }
  | {
      reason: string;
      token_state: TokenState;
      type: 'Finish';
    }
  | {
      message: JsonObject;
      request_id: string;
      type: 'Notification';
    }
  | {
      conversation: Conversation;
      type: 'UpdateConversation';
    }
  | {
      request_ids: string[];
      type: 'ActiveRequests';
    }
  | {
      type: 'Ping';
    };

export type ToolRequestMessageContent = ToolRequest & { type: 'toolRequest' };
export type ToolResponseMessageContent = ToolResponse & { type: 'toolResponse' };
export type ToolConfirmationRequestContent = ToolConfirmationRequest & {
  type: 'toolConfirmationRequest';
};
export type NotificationEvent = Extract<MessageEvent, { type: 'Notification' }>;

export interface ImageData {
  data: string; // base64 encoded image data
  mimeType: string;
}

export type InlineSkill = { name: string; label: string; token: string };

export interface UserInput {
  queuedWhileBusy?: true;
  desktopGeneration?: string;
  msg: string;
  images: ImageData[];
  goalRequest?: GoalRequest;
  planMode?: boolean;
  messageId?: string;
  presentation?: MessageMetadata['presentation'];
}

export function insertPresentedUserMessage(messages: Message[], message: Message): Message[] {
  const anchor = message.metadata.presentation?.afterMessageId;
  const index = anchor ? messages.findIndex((item) => item.id === anchor) : -1;
  return index < 0
    ? [...messages, message]
    : [...messages.slice(0, index + 1), message, ...messages.slice(index + 1)];
}

export type GoalRequest =
  | { action: 'create'; objective: string; maxGoalRounds?: number }
  | { action: 'resume'; goalId: string; revision: number };

export function createUserMessage(text: string, images?: ImageData[], presentation?: MessageMetadata['presentation']): Message {
  const content: Message['content'] = [];

  if (text.trim()) {
    content.push({ type: 'text', text });
  }

  if (images && images.length > 0) {
    images.forEach((img) => {
      content.push({
        type: 'image',
        data: img.data,
        mimeType: img.mimeType,
      });
    });
  }

  return {
    id: generateMessageId(),
    role: 'user',
    created: Math.floor(Date.now() / 1000),
    content,
    metadata: { userVisible: true, agentVisible: true, ...(presentation && { presentation }) },
  };
}

export function generateMessageId(): string {
  return Math.random().toString(36).substring(2, 10);
}

export function getTextAndImageContent(message: Message): {
  textContent: string;
  imagePaths: string[];
} {
  let textContent = '';
  const imagePaths: string[] = [];

  for (const content of message.content) {
    if (content.type === 'text') {
      textContent += content.text;
    } else if (content.type === 'image') {
      imagePaths.push(`data:${content.mimeType};base64,${content.data}`);
    }
  }

  // Strip assistant-only markup that shouldn't appear in rendered text
  if (message.role === 'assistant') {
    textContent = stripToolCallMarkers(textContent);
  }

  return { textContent, imagePaths };
}

function stripToolCallMarkers(text: string): string {
  // Remove all tool call XML markers and their content
  return text
    .replace(/<\|tool_calls_section_begin\|>[\s\S]*?<\|tool_calls_section_end\|>/g, '')
    .replace(/<\|tool_call_begin\|>[\s\S]*?<\|tool_call_end\|>/g, '')
    .replace(/<\|tool_call_argument_begin\|>[\s\S]*?<\|tool_call_argument_end\|>/g, '')
    .trim();
}

export function getThinkingContent(message: Message): string | null {
  const parts: string[] = [];

  // Structured thinking content blocks
  for (const content of message.content) {
    if (content.type === 'thinking' && 'thinking' in content && content.thinking) {
      parts.push(content.thinking);
    }
  }

  return parts.length > 0 ? parts.join('') : null;
}

export function getToolRequests(message: Message): (ToolRequest & { type: 'toolRequest' })[] {
  return message.content.filter(
    (content): content is ToolRequest & { type: 'toolRequest' } => content.type === 'toolRequest'
  );
}

export function hasDirectToolOrigin(meta: unknown): boolean {
  if (!meta || typeof meta !== 'object' || !('goose' in meta)) return false;
  const origin = meta.goose;
  return !!origin && typeof origin === 'object' && 'directToolCall' in origin && origin.directToolCall === true;
}

// Direct operations share the transcript, but do not belong to a model turn.
export function getModelToolRequests(message: Message) {
  return getToolRequests(message).filter(request => !hasDirectToolOrigin(request._meta));
}

export function getToolResponses(message: Message): (ToolResponse & { type: 'toolResponse' })[] {
  return message.content.filter(
    (content): content is ToolResponse & { type: 'toolResponse' } => content.type === 'toolResponse'
  );
}

export function getToolConfirmationContent(
  message: Message
): (ActionRequired & { type: 'actionRequired' }) | undefined {
  return message.content.find(
    (content): content is ActionRequired & { type: 'actionRequired' } =>
      content.type === 'actionRequired' && content.data.actionType === 'toolConfirmation'
  );
}

export function getToolConfirmationRequestContent(
  message: Message
): ToolConfirmationRequestContent | undefined {
  return message.content.find(
    (content): content is ToolConfirmationRequestContent =>
      content.type === 'toolConfirmationRequest'
  );
}

export interface ToolConfirmationData {
  id: string;
  toolName: string;
  arguments: Record<string, unknown>;
  prompt?: string | null;
  permissionClass?: ToolPermissionClass;
  extensionSource?: ToolExtensionSource;
  authorizationScope?: ToolAuthorizationScope;
  authorizationGroup?: 'computer_control' | 'mcp_module' | 'web_read';
  authorizationModule?: { name: string; displayName: string };
  authorizationTarget?: string;
  taskWorkspaceRoot?: string;
  businessApproval?: BusinessApproval;
  availableActions?: ToolPermissionAction[];
}

export function getAnyToolConfirmationData(message: Message): ToolConfirmationData | undefined {
  const confirmationRequest = getToolConfirmationRequestContent(message);
  if (confirmationRequest) {
    return {
      id: confirmationRequest.id,
      toolName: confirmationRequest.toolName,
      arguments: confirmationRequest.arguments,
      prompt: confirmationRequest.prompt,
    };
  }

  const actionRequired = getToolConfirmationContent(message);
  if (actionRequired && actionRequired.data.actionType === 'toolConfirmation') {
    return {
      id: actionRequired.data.id,
      toolName: actionRequired.data.toolName,
      arguments: actionRequired.data.arguments,
      prompt: actionRequired.data.prompt,
      permissionClass: actionRequired.data.permissionClass,
      extensionSource: actionRequired.data.extensionSource,
      authorizationScope: actionRequired.data.authorizationScope,
      authorizationGroup: actionRequired.data.authorizationGroup,
      authorizationModule: actionRequired.data.authorizationModule,
      authorizationTarget: actionRequired.data.authorizationTarget,
      taskWorkspaceRoot: actionRequired.data.taskWorkspaceRoot,
      businessApproval: actionRequired.data.businessApproval,
      availableActions: actionRequired.data.availableActions,
    };
  }

  return undefined;
}

export function getToolConfirmationId(
  content: ActionRequired & { type: 'actionRequired' }
): string | undefined {
  if (content.data.actionType === 'toolConfirmation') {
    return content.data.id;
  }
  return undefined;
}

export function getPendingToolConfirmationIds(messages: Message[]): Set<string> {
  const pendingIds = new Set<string>();
  const respondedIds = new Set<string>();

  for (const message of messages) {
    const responses = getToolResponses(message);
    for (const response of responses) {
      respondedIds.add(response.id);
    }
  }

  for (const message of messages) {
    const confirmationData = getAnyToolConfirmationData(message);
    if (confirmationData && !respondedIds.has(confirmationData.id)) {
      pendingIds.add(confirmationData.id);
    }
  }

  return pendingIds;
}

export function getElicitationContent(
  message: Message
): (ActionRequired & { type: 'actionRequired' }) | undefined {
  return message.content.find(
    (content): content is ActionRequired & { type: 'actionRequired' } =>
      content.type === 'actionRequired' && content.data.actionType === 'elicitation'
  );
}

export function hasCompletedToolCalls(message: Message): boolean {
  const toolRequests = getToolRequests(message);
  return toolRequests.length > 0;
}

/** Immediate steering stays inside its native execution turn. Queued inputs
 * arrive as ordinary user messages and start a new display/change ledger turn.
 */
export function isConversationTurnStart(message: Message): boolean {
  if (message.metadata.nativeTurn) return message.metadata.nativeTurn.start;
  return (
    message.role === 'user' &&
    message.metadata.userVisible &&
    !message.metadata.steer &&
    message.content.some((content) => content.type === 'text' || content.type === 'image')
  );
}

// Live-call lists can change at a step boundary before its result is presented.
// ACP's per-call status remains authoritative while this execution turn is open.
export function isToolCallInProgress(
  request: ToolRequestMessageContent,
  turnRunning: boolean,
  activeToolCallIds?: readonly string[]
): boolean {
  return (
    turnRunning &&
    (activeToolCallIds === undefined ||
      activeToolCallIds.includes(request.id) ||
      request.metadata?.status === 'in_progress' ||
      request.metadata?.status === 'pending')
  );
}
