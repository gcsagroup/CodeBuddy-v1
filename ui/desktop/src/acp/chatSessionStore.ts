import { petTaskFromSnapshot } from '../pets/petTaskAdapter';
import { recordSessionReplay, traceSessionReplayComplete } from './sessionLoadTiming';
import { useEffect, useState } from 'react';
import type { GooseSessionNotification_unstable } from '@aaif/goose-sdk';
import type { PromptResponse, RequestPermissionRequest, SessionNotification } from '@agentclientprotocol/sdk';
import type { TokenState } from '../types/chat';
import { ChatState } from '../types/chatState';
import { parseCompactionLifecycle, type CompactionLifecycle } from '../types/compactionLifecycle';
import { isConversationTurnStart, type Message, type NotificationEvent } from '../types/message';
import type { Session } from '../types/session';
import { parseToolInputPreview, type ToolInputPreview } from '../types/toolInputPreview';
import { parseSessionMode } from '../utils/sessionMode';
import { isTerminalActivityEventStatus, parseActivityEvent } from '../types/activityEvent';
import {
  createAcpSessionNotificationAdapter,
  type AcpChatStateChange,
  type AcpSessionNotificationAdapter,
} from './sessionNotificationAdapter';
import type { ElicitationStatus } from './adapter/elicitations';
import type { CodeProWorkspaceReconfirmationRequest } from '../codepro/resumeCodeProSession';
import {
  cloneMessage,
  getGooseActiveRunId,
  getGooseMessageMeta,
  hasDirectToolOrigin,
  isRecord,
} from './adapter/shared';
import { getPendingAcpElicitationRequests, type AcpElicitationRequest } from './elicitationRequests';
import {
  createCancelledToolTurnTerminalMessage,
  isTurnTerminalRecord,
} from '../types/turnTerminal';

// Reception observations only. They do not describe the model's internal work.
export interface PromptActivity {
  replyLocale?: string;
  promptAttemptId: string;
  sourceUserMessageId: string;
  startedAt: number;
  receivedAt?: number;
  kind?: 'text' | 'thought' | 'tool';
  execution?: {
    phase: 'model' | 'children' | 'child_result' | 'tool_result';
    childCount: number;
    modelRequestPhase?: 'preparing' | 'connecting' | 'waiting' | 'receiving';
    modelRequestStartedAt?: number;
    modelRequestNumber?: number;
    responseRetries?: number;
    estimatedPercent?: number;
    consecutiveToolFailures?: number;
    detail?: string;
    toolInput?: ToolInputPreview;
  };
}

export interface AcpChatSessionSnapshot {
  session: Session | undefined;
  messages: Message[];
  tokenState: TokenState;
  notifications: NotificationEvent[];
  progressMessage: string | undefined;
  compactionLifecycle?: CompactionLifecycle;
  chatState: ChatState;
  sessionLoadError: string | undefined;
  workspaceReconfirmation?: CodeProWorkspaceReconfirmationRequest;
  promptError: string | undefined;
  activePromptAttemptId: string | null;
  // Transport occupancy is independent of the authoritative display terminal.
  promptRequestId?: string | null;
  // Plain user chats acknowledge completion with the live ACP response.
  completedPromptAttemptId?: string;
  activeRunId: string | null;
  activeToolCallIds?: string[];
  pendingInputRequestIds?: string[];
  // Ephemeral UI activity, never persisted or used for execution/completion.
  thinkingActivity?: { messageId?: string; receivedAt: number };
  promptActivity?: PromptActivity;
  pendingCancelPromptAttemptId: string | null;
}

type PaintUpdate = 'text' | 'usage';
type SnapshotListener = (snapshot: AcpChatSessionSnapshot, paint?: PaintUpdate) => void;

interface StoreEntry extends AcpChatSessionSnapshot {
  liveToolCallIds: Set<string>;
  liveAgentToolCallIds: Set<string>;
  adapter: AcpSessionNotificationAdapter;
  sessionReplayActive: boolean;
  activePromptSourceUserMessageId: string | null;
  lastDetachedInputId?: string;
  promptCancellationRestoreState: {
    activeRunId: string | null;
    chatState: ChatState;
    pendingUserInputRequestIds: Set<string>;
    terminalMessageId: string | null;
    sealedRunId: string;
    nativeTerminalReceived: boolean;
    nativeReleaseReceived: boolean;
  } | null;
  pendingUserInputRequestIds: Set<string>;
  pendingLocalSteerMessageIds: Set<string>;
  sealedRunIds: Set<string>;
  sealedIdleBoundaryActive: boolean;
}

const initialTokenState: TokenState = {
  contextUsageKnown: false,
  inputTokens: 0,
  outputTokens: 0,
  totalTokens: 0,
  accumulatedInputTokens: 0,
  accumulatedOutputTokens: 0,
  accumulatedTotalTokens: 0,
};

export interface AcpChatSessionStore {
  getSnapshot(sessionId: string): AcpChatSessionSnapshot | undefined;
  getActivePromptSourceUserMessageId(sessionId: string): string | null;
}

export interface AcpChatSessionActions {
  deleteSnapshot(sessionId: string): void;

  applyAcpSessionNotification(notification: SessionNotification): AcpChatSessionSnapshot;
  applyAcpGooseSessionNotification(
    notification: GooseSessionNotification_unstable
  ): AcpChatSessionSnapshot;
  applyPermissionRequest(request: RequestPermissionRequest): AcpChatSessionSnapshot;
  applyElicitationRequest(request: AcpElicitationRequest): AcpChatSessionSnapshot;
  setElicitationStatus(
    sessionId: string,
    elicitationId: string,
    status: ElicitationStatus
  ): AcpChatSessionSnapshot | undefined;

  setSessionMetadata(sessionId: string, session: Session | undefined): AcpChatSessionSnapshot;
  startSessionLoad(sessionId: string): AcpChatSessionSnapshot;
  finishSessionLoad(sessionId: string, session: Session): AcpChatSessionSnapshot;
  failSessionLoad(sessionId: string, sessionLoadError: string): AcpChatSessionSnapshot;
  requireWorkspaceReconfirmation(
    sessionId: string,
    request: CodeProWorkspaceReconfirmationRequest
  ): AcpChatSessionSnapshot;
  setSessionLoadError(
    sessionId: string,
    sessionLoadError: string | undefined
  ): AcpChatSessionSnapshot;
  clearPromptError(sessionId: string): AcpChatSessionSnapshot;

  setMessages(sessionId: string, messages: Message[]): AcpChatSessionSnapshot;
  addPendingLocalSteerMessage(sessionId: string, message: Message): AcpChatSessionSnapshot;
  rejectPendingLocalSteerMessage(sessionId: string, id: string): void;
  setChatState(sessionId: string, chatState: ChatState): AcpChatSessionSnapshot;
  resolveUserInputRequest(
    sessionId: string,
    userInputRequestId: string
  ): AcpChatSessionSnapshot | undefined;

  startPromptRequest(sessionId: string, requestId: string): boolean;
  finishPromptRequest(sessionId: string, requestId: string): void;
  startPromptAttempt(
    sessionId: string,
    promptAttemptId: string,
    sourceUserMessageId: string
  ): AcpChatSessionSnapshot;
  setPromptReplyLocale(sessionId: string, attemptId: string, locale: string): void;
  startPromptCancellation(
    sessionId: string,
    promptAttemptId: string
  ): AcpChatSessionSnapshot | undefined;
  clearPromptCancellation(
    sessionId: string,
    promptAttemptId: string
  ): AcpChatSessionSnapshot | undefined;
  restorePromptCancellation(
    sessionId: string,
    promptAttemptId: string
  ): AcpChatSessionSnapshot | undefined;
  waitForPromptCancellation(sessionId: string, promptAttemptId: string): Promise<void>;
  finishPromptAttemptIfCurrent(sessionId: string, promptAttemptId: string, error?: string, stopReason?: PromptResponse['stopReason']): boolean;
  clearActivePromptAttempt(sessionId: string): AcpChatSessionSnapshot | undefined;
  isCurrentPromptAttempt(sessionId: string, promptAttemptId: string): boolean;
}

interface AcpChatSessionStoreInternal extends AcpChatSessionStore, AcpChatSessionActions {
  subscribe(sessionId: string, listener: SnapshotListener): () => void;
}

function createAcpChatSessionStoreInternal(): AcpChatSessionStoreInternal {
  const sessionsById = new Map<string, StoreEntry>();
  const listenersBySessionId = new Map<string, Set<SnapshotListener>>();
  const trimIdleHistory = (keep?: string) => {
    const idle = [...sessionsById].filter(([id, entry]) =>
      id !== keep && !listenersBySessionId.has(id) && entry.session &&
      entry.chatState === ChatState.Idle && !entry.sessionReplayActive &&
      !entry.activePromptAttemptId && !entry.promptRequestId && !entry.activeRunId &&
      !entry.pendingCancelPromptAttemptId && !entry.workspaceReconfirmation &&
      !entry.pendingUserInputRequestIds.size && !entry.pendingLocalSteerMessageIds.size &&
      !entry.liveToolCallIds.size
    );
    // Keep execution and observed chats pinned. Only reloadable idle histories
    // count against the small renderer cache; canonical history stays on disk.
    let messages = idle.reduce((total, [, entry]) => total + entry.messages.length, 0);
    while (idle.length > 8 || messages > 20_000) {
      const [id, entry] = idle.shift()!;
      messages -= entry.messages.length;
      sessionsById.delete(id);
      petObservations.delete(id);
      petLiveSessions.delete(id);
    }
  };

  const getSnapshot: AcpChatSessionStore['getSnapshot'] = (sessionId) => {
    const entry = sessionsById.get(sessionId);
    if (entry) { sessionsById.delete(sessionId); sessionsById.set(sessionId, entry); }
    return entry ? snapshotFromEntry(entry) : undefined;
  };

  const getActivePromptSourceUserMessageId: AcpChatSessionStore['getActivePromptSourceUserMessageId'] =
    (sessionId) => sessionsById.get(sessionId)?.activePromptSourceUserMessageId ?? null;

  const subscribe: AcpChatSessionStoreInternal['subscribe'] = (sessionId, listener) => {
    const listeners = listenersBySessionId.get(sessionId) ?? new Set<SnapshotListener>();
    listeners.add(listener);
    listenersBySessionId.set(sessionId, listeners);

    let subscribed = true;
    return () => {
      if (!subscribed) {
        return;
      }

      subscribed = false;
      const currentListeners = listenersBySessionId.get(sessionId);
      if (!currentListeners) {
        return;
      }

      currentListeners.delete(listener);
      if (currentListeners.size === 0) {
        listenersBySessionId.delete(sessionId);
        trimIdleHistory();
      }
    };
  };

  const deleteSnapshot: AcpChatSessionActions['deleteSnapshot'] = (sessionId) => {
    if (
      petObservations.has(sessionId) &&
      typeof window !== 'undefined' &&
      typeof window.electron?.petSignal === 'function'
    ) {
      window.electron.petSignal('pet-task', { sessionId, title: '', state: 'idle' });
    }
    petObservations.delete(sessionId);
    petLiveSessions.delete(sessionId);
    sessionsById.delete(sessionId);
  };

  const getOrCreateEntry = (sessionId: string): StoreEntry => {
    const existing = sessionsById.get(sessionId);
    if (existing) {
      sessionsById.delete(sessionId);
      sessionsById.set(sessionId, existing);
      return existing;
    }

    const entry: StoreEntry = {
      session: undefined,
      messages: [],
      tokenState: { ...initialTokenState },
      notifications: [],
      progressMessage: undefined,
      compactionLifecycle: undefined,
      chatState: ChatState.Idle,
      sessionLoadError: undefined,
      promptError: undefined,
      activePromptAttemptId: null,
      promptRequestId: null,
      activePromptSourceUserMessageId: null,
      activeRunId: null,
      liveToolCallIds: new Set(),
      liveAgentToolCallIds: new Set(),
      pendingCancelPromptAttemptId: null,
      promptCancellationRestoreState: null,
      pendingUserInputRequestIds: new Set(),
      pendingLocalSteerMessageIds: new Set(),
      sealedRunIds: new Set(),
      sealedIdleBoundaryActive: false,
      sessionReplayActive: false,
      adapter: createAcpSessionNotificationAdapter(),
    };
    sessionsById.set(sessionId, entry);
    return entry;
  };

  const petObservations = new Map<string, string>();
  const petLiveSessions = new Set<string>();
  const notify = (sessionId: string, entry: StoreEntry, paint?: PaintUpdate): AcpChatSessionSnapshot => {
    const snapshot = snapshotFromEntry(entry);
    // Replay rebuilds the transcript in chunks. Publish the reconciled task once
    // finishSessionLoad has applied the host's current run and terminal state.
    if (!entry.sessionReplayActive && typeof window !== 'undefined' && typeof window.electron?.desktopPet === 'function') {
      const task = petTaskFromSnapshot(sessionId, snapshot);
      const questions = getPendingAcpElicitationRequests(sessionId);
      if (questions.length) task.questions = questions.map(({ id, request }) => {
        const schema = request.requestedSchema;
        // Harness places question text in the required field titles, with an empty form message.
        const titles = (schema.required ?? Object.keys(schema.properties ?? {}))
          .map(key => schema.properties?.[key]?.title).filter(Boolean);
        return { id, summary: (request.message.trim() || titles.join(' · ')).slice(0, 240) };
      });
      if (entry.activePromptAttemptId || task.state === 'working' || task.state === 'input')
        petLiveSessions.add(sessionId);
      if (task.terminalId && !petLiveSessions.has(sessionId)) task.state = 'idle';
      const key = JSON.stringify(task);
      if (petObservations.get(sessionId) !== key) {
        petObservations.set(sessionId, key);
        window.electron.petSignal('pet-task', task);
      }
    }
    const listeners = listenersBySessionId.get(sessionId);
    if (listeners) {
      for (const listener of listeners) {
        listener(snapshot, paint);
      }
    }
    trimIdleHistory(sessionId);
    return snapshot;
  };

  const setSessionMetadata: AcpChatSessionActions['setSessionMetadata'] = (sessionId, session) => {
    const entry = getOrCreateEntry(sessionId);
    if (entry.tokenState.replayedContext && entry.session && session &&
        (entry.session.provider_name !== session.provider_name ||
         entry.session.model_config?.model_name !== session.model_config?.model_name)) {
      entry.tokenState = { ...entry.tokenState, replayedContext: false };
    }
    entry.session = session;
    return notify(sessionId, entry);
  };

  const startSessionLoad: AcpChatSessionActions['startSessionLoad'] = (sessionId) => {
    const entry = getOrCreateEntry(sessionId);
    resetReplayState(entry);
    entry.sessionReplayActive = true;
    entry.sessionLoadError = undefined;
    entry.workspaceReconfirmation = undefined;
    entry.promptError = undefined;
    entry.progressMessage = undefined;
    entry.compactionLifecycle = undefined;
    entry.chatState = ChatState.LoadingConversation;
    return notify(sessionId, entry);
  };

  const finishSessionLoad: AcpChatSessionActions['finishSessionLoad'] = (sessionId, session) => {
    const entry = getOrCreateEntry(sessionId);
    entry.sessionReplayActive = false;
    entry.session = session;
    entry.sessionLoadError = undefined;
    entry.workspaceReconfirmation = undefined;
    entry.promptError = undefined;
    entry.progressMessage = undefined;
    const hasLiveRun = Boolean(entry.activePromptAttemptId || entry.activeRunId);
    if (!hasLiveRun) {
      entry.compactionLifecycle = undefined;
      terminalizeCodeProActivities(entry, sessionId, 'interrupted');
      entry.adapter = createAdapterForEntry(entry);
    }
    entry.chatState = hasLiveRun
      ? entry.compactionLifecycle?.status === 'started'
        ? ChatState.Compacting
        : ChatState.Streaming
      : ChatState.Idle;
    const snapshot = notify(sessionId, entry);
    traceSessionReplayComplete(sessionId, snapshot.messages.length);
    return snapshot;
  };

  const failSessionLoad: AcpChatSessionActions['failSessionLoad'] = (
    sessionId,
    sessionLoadError
  ) => {
    const entry = getOrCreateEntry(sessionId);
    entry.sessionLoadError = sessionLoadError;
    entry.sessionReplayActive = false;
    entry.workspaceReconfirmation = undefined;
    entry.progressMessage = undefined;
    entry.compactionLifecycle = undefined;
    entry.chatState = ChatState.Idle;
    return notify(sessionId, entry);
  };

  const requireWorkspaceReconfirmation: AcpChatSessionActions['requireWorkspaceReconfirmation'] = (
    sessionId,
    request
  ) => {
    const entry = getOrCreateEntry(sessionId);
    entry.sessionLoadError = undefined;
    entry.workspaceReconfirmation = request;
    entry.sessionReplayActive = false;
    entry.progressMessage = undefined;
    entry.compactionLifecycle = undefined;
    entry.chatState = ChatState.Idle;
    return notify(sessionId, entry);
  };

  const setMessages: AcpChatSessionActions['setMessages'] = (sessionId, messages) => {
    const entry = getOrCreateEntry(sessionId);
    entry.messages = cloneMessages(messages);
    retainPendingLocalSteerMessageIds(entry);
    entry.adapter = createAdapterForEntry(entry);
    return notify(sessionId, entry);
  };

  const rejectPendingLocalSteerMessage = (sessionId: string, id: string) => {
    const entry = sessionsById.get(sessionId);
    if (!entry?.pendingLocalSteerMessageIds.delete(id)) return;
    applyChatStateChanges(entry, entry.adapter.rejectPendingLocalSteerMessage(id));
    notify(sessionId, entry);
  };

  const addPendingLocalSteerMessage: AcpChatSessionActions['addPendingLocalSteerMessage'] = (
    sessionId,
    message
  ) => {
    const entry = getOrCreateEntry(sessionId);
    if (!message.id || entry.messages.some((existing) => existing.id === message.id)) {
      return notify(sessionId, entry);
    }

    // Append through the existing adapter so another local preview cannot reset
    // text accumulation for a native echo that is still arriving.
    applyChatStateChanges(entry, entry.adapter.addPendingLocalSteerMessage(message));
    entry.pendingLocalSteerMessageIds.add(message.id);
    return notify(sessionId, entry);
  };

  const setChatState: AcpChatSessionActions['setChatState'] = (sessionId, chatState) => {
    const entry = getOrCreateEntry(sessionId);
    if (chatState === ChatState.Idle) {
      entry.progressMessage = undefined;
      entry.compactionLifecycle = undefined;
    }
    entry.chatState = chatState;
    return notify(sessionId, entry);
  };

  const resolveUserInputRequest: AcpChatSessionActions['resolveUserInputRequest'] = (
    sessionId,
    userInputRequestId
  ) => {
    const entry = sessionsById.get(sessionId);
    if (!entry) {
      return undefined;
    }

    entry.pendingUserInputRequestIds.delete(userInputRequestId);

    if (
      (entry.activePromptAttemptId || entry.liveToolCallIds.size > 0) &&
      entry.chatState === ChatState.WaitingForUserInput &&
      entry.pendingUserInputRequestIds.size === 0
    ) {
      entry.chatState = ChatState.Streaming;
      return notify(sessionId, entry);
    }

    return snapshotFromEntry(entry);
  };

  const setSessionLoadError: AcpChatSessionActions['setSessionLoadError'] = (
    sessionId,
    sessionLoadError
  ) => {
    const entry = getOrCreateEntry(sessionId);
    entry.sessionLoadError = sessionLoadError;
    return notify(sessionId, entry);
  };

  const clearPromptError: AcpChatSessionActions['clearPromptError'] = (sessionId) => {
    const entry = getOrCreateEntry(sessionId);
    entry.promptError = undefined;
    return notify(sessionId, entry);
  };

  const startPromptRequest: AcpChatSessionActions['startPromptRequest'] = (
    sessionId,
    requestId
  ) => {
    const entry = getOrCreateEntry(sessionId);
    if (entry.promptRequestId != null) return false;
    entry.promptRequestId = requestId;
    if (entry.tokenState.replayedContext) {
      entry.tokenState = { ...entry.tokenState, replayedContext: false };
    }
    notify(sessionId, entry);
    return true;
  };

  const finishPromptRequest: AcpChatSessionActions['finishPromptRequest'] = (
    sessionId,
    requestId
  ) => {
    const entry = sessionsById.get(sessionId);
    if (!entry || entry.promptRequestId !== requestId) return;
    entry.promptRequestId = null;
    notify(sessionId, entry);
  };

  const startPromptAttempt: AcpChatSessionActions['startPromptAttempt'] = (
    sessionId,
    promptAttemptId,
    sourceUserMessageId
  ) => {
    const entry = getOrCreateEntry(sessionId);
    discardPendingLocalSteerMessages(entry);
    entry.activePromptAttemptId = promptAttemptId;
    entry.completedPromptAttemptId = undefined;
    entry.liveToolCallIds.clear();
    entry.liveAgentToolCallIds.clear();
    entry.thinkingActivity = undefined;
    entry.promptActivity = {
      promptAttemptId,
      sourceUserMessageId,
      startedAt: Date.now(),
    };
    entry.activePromptSourceUserMessageId = sourceUserMessageId;
    entry.activeRunId = null;
    entry.pendingCancelPromptAttemptId = null;
    entry.promptCancellationRestoreState = null;
    entry.sealedIdleBoundaryActive = false;
    entry.pendingUserInputRequestIds.clear();
    entry.chatState = ChatState.Streaming;
    entry.sessionLoadError = undefined;
    entry.promptError = undefined;
    entry.notifications = [];
    entry.progressMessage = undefined;
    entry.compactionLifecycle = undefined;
    return notify(sessionId, entry);
  };

  const setPromptReplyLocale: AcpChatSessionActions['setPromptReplyLocale'] = (sessionId, attemptId, replyLocale) => {
    const entry = sessionsById.get(sessionId);
    if (!entry?.promptActivity || entry.activePromptAttemptId !== attemptId) return;
    entry.promptActivity = { ...entry.promptActivity, replyLocale };
    notify(sessionId, entry);
  };

  const startPromptCancellation: AcpChatSessionActions['startPromptCancellation'] = (
    sessionId,
    promptAttemptId
  ) => {
    const entry = sessionsById.get(sessionId);
    if (
      !entry ||
      (entry.activePromptAttemptId !== promptAttemptId &&
        !(entry.activePromptAttemptId === null && entry.activeRunId === promptAttemptId))
    ) {
      return undefined;
    }

    const sealedRunId = entry.activeRunId ?? promptAttemptId;
    entry.promptCancellationRestoreState = {
      activeRunId: entry.activeRunId,
      chatState: entry.chatState,
      pendingUserInputRequestIds: new Set(entry.pendingUserInputRequestIds),
      terminalMessageId: null,
      sealedRunId,
      nativeTerminalReceived: false,
      nativeReleaseReceived: false,
    };
    entry.sealedRunIds.add(sealedRunId);
    entry.sealedIdleBoundaryActive = true;
    terminalizeCodeProActivities(entry, sessionId, 'stopped');
    const terminalMessage = createCancelledToolTurnTerminalMessage(
      sessionId,
      entry.activeRunId ?? promptAttemptId,
      entry.messages
    );
    if (terminalMessage) {
      entry.messages = [...entry.messages, terminalMessage];
      entry.promptCancellationRestoreState.terminalMessageId = terminalMessage.id ?? null;
    }
    entry.adapter = createAdapterForEntry(entry);
    entry.activePromptAttemptId = null;
    entry.pendingCancelPromptAttemptId = promptAttemptId;
    entry.pendingUserInputRequestIds.clear();
    discardPendingLocalSteerMessages(entry);
    entry.progressMessage = undefined;
    entry.compactionLifecycle = undefined;
    entry.chatState = ChatState.Idle;
    return notify(sessionId, entry);
  };

  const clearPromptCancellation: AcpChatSessionActions['clearPromptCancellation'] = (
    sessionId,
    promptAttemptId
  ) => {
    const entry = sessionsById.get(sessionId);
    if (!entry || entry.pendingCancelPromptAttemptId !== promptAttemptId) {
      return undefined;
    }

    entry.pendingCancelPromptAttemptId = null;
    entry.promptCancellationRestoreState = null;
    entry.activePromptSourceUserMessageId = null;
    return notify(sessionId, entry);
  };

  const restorePromptCancellation: AcpChatSessionActions['restorePromptCancellation'] = (
    sessionId,
    promptAttemptId
  ) => {
    const entry = sessionsById.get(sessionId);
    if (
      !entry ||
      entry.pendingCancelPromptAttemptId !== promptAttemptId ||
      !entry.promptCancellationRestoreState
    ) {
      return undefined;
    }

    const restoreState = entry.promptCancellationRestoreState;
    if (
      hasAuthoritativeTerminalForRun(
        entry,
        restoreState.sealedRunId,
        restoreState.terminalMessageId
      )
    ) {
      // A terminal prevents restoring the old run, but is not transport release.
      finishNativeCancellationIfConfirmed(entry);
      return notify(sessionId, entry);
    }
    entry.sealedRunIds.delete(restoreState.sealedRunId);
    entry.sealedIdleBoundaryActive = false;
    if (restoreState.terminalMessageId) {
      entry.messages = entry.messages.filter(
        (message) => message.id !== restoreState.terminalMessageId
      );
      entry.adapter = createAdapterForEntry(entry);
    }
    entry.activePromptAttemptId = promptAttemptId;
    entry.activeRunId = restoreState.activeRunId;
    entry.pendingCancelPromptAttemptId = null;
    entry.promptCancellationRestoreState = null;
    entry.sealedIdleBoundaryActive = false;
    entry.pendingUserInputRequestIds = new Set(restoreState.pendingUserInputRequestIds);
    entry.chatState = restoreState.chatState;
    return notify(sessionId, entry);
  };

  const waitForPromptCancellation: AcpChatSessionActions['waitForPromptCancellation'] = (
    sessionId,
    promptAttemptId
  ) => {
    const entry = sessionsById.get(sessionId);
    if (!entry || entry.pendingCancelPromptAttemptId !== promptAttemptId) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      const unsubscribe = subscribe(sessionId, (snapshot) => {
        if (snapshot.pendingCancelPromptAttemptId !== promptAttemptId) {
          unsubscribe();
          resolve();
        }
      });
    });
  };

  const finishPromptAttemptIfCurrent: AcpChatSessionActions['finishPromptAttemptIfCurrent'] = (
    sessionId,
    promptAttemptId,
    error,
    stopReason
  ) => {
    const entry = sessionsById.get(sessionId);
    if (!entry || entry.activePromptAttemptId !== promptAttemptId) {
      // A terminal notification may close the display before its RPC returns.
      // The request barrier still identifies the only result allowed to add an error.
      if (entry && error && entry.activePromptAttemptId === null && entry.promptRequestId === promptAttemptId) {
        entry.promptError = error;
        notify(sessionId, entry);
        return true;
      }
      return false;
    }

    if (stopReason === 'end_turn' && !error && entry.session?.session_type === 'user') {
      entry.completedPromptAttemptId = promptAttemptId;
    }
    entry.activePromptAttemptId = null;
    entry.activePromptSourceUserMessageId = null;
    entry.activeRunId = null;
    entry.liveToolCallIds.clear();
    entry.liveAgentToolCallIds.clear();
    entry.pendingCancelPromptAttemptId = null;
    entry.promptCancellationRestoreState = null;
    entry.pendingUserInputRequestIds.clear();
    discardPendingLocalSteerMessages(entry);
    entry.progressMessage = undefined;
    entry.compactionLifecycle = undefined;
    entry.chatState = ChatState.Idle;
    entry.sealedIdleBoundaryActive = false;
    entry.promptError = error;
    notify(sessionId, entry);
    return true;
  };

  const clearActivePromptAttempt: AcpChatSessionActions['clearActivePromptAttempt'] = (
    sessionId
  ) => {
    const entry = sessionsById.get(sessionId);
    if (!entry) {
      return undefined;
    }

    entry.activePromptAttemptId = null;
    entry.activePromptSourceUserMessageId = null;
    entry.activeRunId = null;
    entry.liveToolCallIds.clear();
    entry.liveAgentToolCallIds.clear();
    entry.pendingUserInputRequestIds.clear();
    discardPendingLocalSteerMessages(entry);
    entry.chatState = ChatState.Idle;
    return notify(sessionId, entry);
  };

  const isCurrentPromptAttempt: AcpChatSessionActions['isCurrentPromptAttempt'] = (
    sessionId,
    promptAttemptId
  ) => sessionsById.get(sessionId)?.activePromptAttemptId === promptAttemptId;

  const applyAcpSessionNotification: AcpChatSessionActions['applyAcpSessionNotification'] = (
    notification
  ) => {
    const entry = getOrCreateEntry(notification.sessionId);
    if (
      entry.sessionReplayActive &&
      notification.update.sessionUpdate === 'session_info_update' &&
      getGooseMessageMeta(notification.update).transcriptReplayStarted
    ) {
      resetReplayState(entry);
      return notify(notification.sessionId, entry);
    }
    const replayStarted = entry.sessionReplayActive ? globalThis.performance.now() : undefined;
    // A manager can start a project turn before this renderer ever opens its chat.
    // Observe native admission without acquiring the local prompt request barrier.
    const admission = notification.update.sessionUpdate === 'session_info_update'
      ? notification.update._meta?.['codebuddy/agent-input'] : undefined;
    if (isRecord(admission) && typeof admission.requestId === 'string' && admission.requestId &&
      !entry.sessionReplayActive && !entry.promptRequestId && !entry.activePromptAttemptId &&
      !entry.pendingCancelPromptAttemptId && entry.chatState === ChatState.Idle &&
      entry.lastDetachedInputId !== admission.requestId) {
      entry.lastDetachedInputId = admission.requestId;
      entry.sealedIdleBoundaryActive = false;
      entry.activePromptSourceUserMessageId = admission.requestId;
      entry.promptError = undefined;
      entry.completedPromptAttemptId = undefined;
      entry.chatState = ChatState.Streaming;
    }
    const nativeSource = getGooseMessageMeta(notification.update);
    const scheduledMessageId =
      notification.update.sessionUpdate === 'user_message_chunk'
        ? (notification.update.messageId ?? nativeSource.messageId)
        : undefined;
    // Host-delivered reminders and queued human inputs have no renderer prompt
    // request. Their first chunk must open the display boundary before the
    // native-consumption receipt arrives; replay/duplicates cannot reopen it.
    if (
      !entry.sessionReplayActive &&
      (nativeSource.scheduled || nativeSource.queuedWhileBusy) &&
      scheduledMessageId &&
      entry.activePromptAttemptId === null &&
      entry.activeRunId === null &&
      !entry.messages.some((message) => message.id === scheduledMessageId)
    ) {
      entry.sealedIdleBoundaryActive = false;
      entry.activePromptSourceUserMessageId = scheduledMessageId;
      entry.chatState = ChatState.Streaming;
      entry.promptError = undefined;
      entry.progressMessage = undefined;
    }
    // Stop seals output immediately, but the host can still acknowledge the
    // submitted input before the cancelled prompt settles.
    const cancellingInput = entry.pendingCancelPromptAttemptId !== null &&
      scheduledMessageId && scheduledMessageId === entry.activePromptSourceUserMessageId;
    if (!cancellingInput && shouldIgnoreAcpNotificationForSealedTurn(entry, notification)) {
      return snapshotFromEntry(entry);
    }
    if (
      entry.compactionLifecycle?.status !== 'started' &&
      shouldClearProgressMessage(notification, entry.progressMessage)
    ) {
      entry.progressMessage = undefined;
    }
    if (notification.update.sessionUpdate === 'current_mode_update' && entry.session) {
      entry.session = {
        ...entry.session,
        goose_mode: parseSessionMode(notification.update.currentModeId),
      };
    }
    const update = notification.update;
    const currentPromptActivity =
      !entry.sessionReplayActive &&
      (entry.activePromptAttemptId !== null || entry.activeRunId !== null) &&
      isCurrentPromptActivity(entry, notification);
    if (currentPromptActivity && entry.promptActivity) {
      const kind =
        (update.sessionUpdate === 'agent_message_chunk' ||
          update.sessionUpdate === 'agent_thought_chunk') &&
        update.content.type === 'text' &&
        update.content.text.length > 0
          ? update.sessionUpdate === 'agent_message_chunk'
            ? 'text'
            : 'thought'
          : update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update'
            ? 'tool'
            : undefined;
      if (kind) entry.promptActivity = { ...entry.promptActivity, kind, receivedAt: Date.now() };
    }
    if (currentPromptActivity) {
      if (
        update.sessionUpdate === 'agent_thought_chunk' &&
        update.content.type === 'text' &&
        update.content.text.length > 0
      ) {
        entry.thinkingActivity = {
          messageId: update.messageId ?? getGooseMessageMeta(update).messageId,
          receivedAt: Date.now(),
        };
      } else if (
        update.sessionUpdate === 'agent_message_chunk' ||
        update.sessionUpdate === 'tool_call' ||
        update.sessionUpdate === 'tool_call_update'
      ) {
        entry.thinkingActivity = undefined;
      }
    }
    // Presentation only: admit new calls during this session's live attempt.
    // Replayed/history calls and late updates cannot acquire a new running badge.
    if (
      !entry.sessionReplayActive &&
      (currentPromptActivity || hasDirectToolOrigin(update._meta)) &&
      update.sessionUpdate === 'tool_call' &&
      update.status !== 'completed' &&
      update.status !== 'failed' &&
      !entry.messages.some((message) =>
        message.content.some(
          (content) =>
            (content.type === 'toolRequest' || content.type === 'toolResponse') &&
            content.id === update.toolCallId
        )
      )
    ) {
      entry.liveToolCallIds.add(update.toolCallId);
      if (!hasDirectToolOrigin(update._meta)) entry.liveAgentToolCallIds.add(update.toolCallId);
    }
    const changes = entry.adapter.apply(notification);
    applyChatStateChanges(entry, changes);
    if (
      (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') &&
      (update.status === 'completed' || update.status === 'failed')
    ) {
      entry.liveToolCallIds.delete(update.toolCallId);
      entry.liveAgentToolCallIds.delete(update.toolCallId);
      if (
        hasDirectToolOrigin(update._meta) &&
        !entry.activePromptAttemptId &&
        !entry.activeRunId &&
        entry.liveToolCallIds.size === 0 &&
        entry.pendingUserInputRequestIds.size === 0
      )
        entry.chatState = ChatState.Idle;
    }
    // History is hidden until the load boundary. Keep replay state current for
    // direct readers, without waking every UI subscriber for each receipt.
    // Completion/failure and interactive permission actions still publish.
    const snapshot = entry.sessionReplayActive
      ? snapshotFromEntry(entry)
      : notify(notification.sessionId, entry,
          (update.sessionUpdate === 'agent_message_chunk' ||
            update.sessionUpdate === 'agent_thought_chunk') && update.content.type === 'text' ? 'text' : undefined);
    if (replayStarted !== undefined) recordSessionReplay(notification.sessionId, replayStarted);
    return snapshot;
  };

  const applyAcpGooseSessionNotification: AcpChatSessionActions['applyAcpGooseSessionNotification'] =
    (notification) => {
      const entry = getOrCreateEntry(notification.sessionId);
      registerTurnTerminalSeal(entry, notification);
      if (shouldIgnoreGooseNotificationForSealedTurn(entry, notification)) {
        return snapshotFromEntry(entry);
      }
      const update = notification.update;
      const status = update.sessionUpdate === 'status_message' ? update.status : undefined;
      const data = status?.data;
      if (
        status &&
        data &&
        typeof data === 'object' &&
        'event' in data &&
        data.event === 'execution_activity'
      ) {
        const activity = data as Record<string, unknown>;
        if (
          !entry.sessionReplayActive &&
          !entry.sealedIdleBoundaryActive &&
          (entry.activePromptAttemptId !== null || (entry.activeRunId !== null && activity.run_id === entry.activeRunId)) &&
          activity.schema_version === 1 &&
          typeof activity.source_user_message_id === 'string' && activity.source_user_message_id.length > 0 &&
          (activity.source_user_message_id === entry.activePromptSourceUserMessageId ||
            (entry.activePromptAttemptId === null && entry.activePromptSourceUserMessageId === null)) &&
          typeof activity.run_id === 'string' &&
          (!entry.activeRunId || activity.run_id === entry.activeRunId) &&
          ['model', 'children', 'child_result', 'tool_result'].includes(String(activity.phase)) &&
          Number.isInteger(activity.child_count) &&
          Number(activity.child_count) >= 0
        ) {
          if (
            Array.isArray(activity.active_tool_call_ids) &&
            activity.active_tool_call_ids.every((id) => typeof id === 'string' && id.length > 0)
          ) {
            const active = new Set(activity.active_tool_call_ids);
            for (const id of entry.liveAgentToolCallIds) {
              if (!active.has(id)) {
                entry.liveToolCallIds.delete(id);
                entry.liveAgentToolCallIds.delete(id);
              }
            }
          }
          const toolInput = parseToolInputPreview(activity.tool_input);
          const attempt = entry.activePromptAttemptId ?? entry.activeRunId!;
          const prior = entry.promptActivity;
          const sameTurn = prior?.promptAttemptId === attempt && prior.sourceUserMessageId === activity.source_user_message_id;
          // Revalidation can lower the local estimate. Keep the visible bar steady within this turn.
          const previousPercent = sameTurn ? prior.execution?.estimatedPercent : undefined;
          entry.promptActivity = {
            ...(sameTurn
              ? prior : { promptAttemptId: attempt, sourceUserMessageId: activity.source_user_message_id, startedAt: Date.now() }),
            ...(toolInput ? { receivedAt: Date.now() } : {}),
            execution: {
              phase: activity.phase as NonNullable<PromptActivity['execution']>['phase'],
              childCount: Number(activity.child_count),
              toolInput,
              ...(Number.isSafeInteger(activity.model_request_number) && Number(activity.model_request_number) > 0
                ? { modelRequestNumber: Number(activity.model_request_number) } : {}),
              ...(typeof activity.model_request_started_at === 'number' && Number.isFinite(activity.model_request_started_at) && activity.model_request_started_at >= 0
                ? { modelRequestStartedAt: activity.model_request_started_at } : {}),
              ...(Number.isInteger(activity.estimated_percent) && Number(activity.estimated_percent) > 0 && Number(activity.estimated_percent) < 100
                ? { estimatedPercent: Math.max(previousPercent ?? 0, Number(activity.estimated_percent)) } : {}),
              ...(Number.isSafeInteger(activity.response_retries) && Number(activity.response_retries) >= 0 && Number(activity.response_retries) <= 10_000
                ? { responseRetries: Number(activity.response_retries) } : {}),
              ...(Number.isSafeInteger(activity.consecutive_tool_failures) && Number(activity.consecutive_tool_failures) >= 0 && Number(activity.consecutive_tool_failures) <= 10_000
                ? { consecutiveToolFailures: Number(activity.consecutive_tool_failures) } : {}),
              ...(typeof status.message === 'string' && status.message.trim()
                ? {
                    detail: status.message,
                  }
                : {}),
              ...(['preparing', 'connecting', 'waiting', 'receiving'].includes(
                String(activity.model_request_phase)
              )
                ? {
                    modelRequestPhase: activity.model_request_phase as NonNullable<
                      PromptActivity['execution']
                    >['modelRequestPhase'],
                  }
                : {}),
            },
          };
          // Native terminal failure arrives before its RPC rejection. Preserve
          // the explanation when the authoritative terminal seals this attempt.
          if (status.type === 'notice' && status.message.trim()) entry.promptError = status.message;
        }
        return notify(notification.sessionId, entry);
      }
      const changes = entry.adapter.applyGoose(notification, entry.sessionReplayActive);
      applyChatStateChanges(entry, changes);
      return entry.sessionReplayActive
        ? snapshotFromEntry(entry)
        : notify(notification.sessionId, entry,
            changes.length && changes.every(change => change.type === 'tokenState') ? 'usage' : undefined);
    };

  const applyPermissionRequest: AcpChatSessionActions['applyPermissionRequest'] = (request) => {
    const entry = getOrCreateEntry(request.sessionId);
    if (entry.sealedIdleBoundaryActive && !hasDirectToolOrigin(request._meta)) {
      return snapshotFromEntry(entry);
    }
    const changes = entry.adapter.applyPermissionRequest(request);
    applyChatStateChanges(entry, changes);
    entry.pendingUserInputRequestIds.add(
      acpPermissionUserInputRequestId(request.toolCall.toolCallId)
    );
    entry.chatState = ChatState.WaitingForUserInput;
    return notify(request.sessionId, entry);
  };

  const applyElicitationRequest: AcpChatSessionActions['applyElicitationRequest'] = (request) => {
    const entry = getOrCreateEntry(request.sessionId);
    if (entry.sealedIdleBoundaryActive && !request.continued) {
      return snapshotFromEntry(entry);
    }
    const changes = entry.adapter.applyElicitationRequest(request);
    applyChatStateChanges(entry, changes);
    if (!request.continued) {
      entry.pendingUserInputRequestIds.add(acpElicitationUserInputRequestId(request.id));
      entry.chatState = ChatState.WaitingForUserInput;
    }
    return notify(request.sessionId, entry);
  };

  const setElicitationStatus: AcpChatSessionActions['setElicitationStatus'] = (
    sessionId,
    elicitationId,
    status
  ) => {
    const entry = sessionsById.get(sessionId);
    if (!entry) {
      return undefined;
    }

    const changes = entry.adapter.applyElicitationStatus(elicitationId, status);
    if (changes.length === 0) {
      return snapshotFromEntry(entry);
    }

    applyChatStateChanges(entry, changes);
    return notify(sessionId, entry);
  };

  return {
    getSnapshot,
    getActivePromptSourceUserMessageId,
    subscribe,
    deleteSnapshot,
    setSessionMetadata,
    startSessionLoad,
    finishSessionLoad,
    failSessionLoad,
    requireWorkspaceReconfirmation,
    setSessionLoadError,
    clearPromptError,
    setMessages,
    addPendingLocalSteerMessage,
    rejectPendingLocalSteerMessage,
    setChatState,
    resolveUserInputRequest,
    startPromptRequest,
    finishPromptRequest,
    startPromptAttempt,
    setPromptReplyLocale,
    startPromptCancellation,
    clearPromptCancellation,
    restorePromptCancellation,
    waitForPromptCancellation,
    finishPromptAttemptIfCurrent,
    clearActivePromptAttempt,
    isCurrentPromptAttempt,
    applyAcpSessionNotification,
    applyAcpGooseSessionNotification,
    applyPermissionRequest,
    applyElicitationRequest,
    setElicitationStatus,
  };
}

const acpChatSessionStoreInternal = createAcpChatSessionStoreInternal();

export const acpChatSessionStore: AcpChatSessionStore = storeFromInternal(
  acpChatSessionStoreInternal
);

export function workspaceScope(sessionId: string, root: string) {
  const session = acpChatSessionStore.getSnapshot(sessionId)?.session;
  const workspaceSessionId = session?.working_dir === root && session.extension_data.workspaceSessionId;
  return typeof workspaceSessionId === 'string' ? { sessionId, root, workspaceSessionId } : { sessionId, root };
}

export const acpChatSessionActions: AcpChatSessionActions = actionsFromStore(
  acpChatSessionStoreInternal
);

export function subscribeToAcpChatSession(
  sessionId: string,
  listener: (snapshot: AcpChatSessionSnapshot) => void
): () => void {
  return acpChatSessionStoreInternal.subscribe(sessionId, (snapshot) => listener(snapshot));
}

interface AcpChatSessionSnapshotState {
  sessionId: string;
  background: boolean;
  snapshot: AcpChatSessionSnapshot | undefined;
}

export function useAcpChatSessionSnapshot(sessionId: string, background = false): AcpChatSessionSnapshot | undefined {
  const [snapshotState, setSnapshotState] = useState<AcpChatSessionSnapshotState>(() => ({
    sessionId,
    background,
    snapshot: acpChatSessionStoreInternal.getSnapshot(sessionId),
  }));

  useEffect(() => {
    const initialSnapshot = acpChatSessionStoreInternal.getSnapshot(sessionId);
    setSnapshotState({
      sessionId,
      background,
      snapshot: initialSnapshot,
    });

    // History is covered by the loading view. Apply every update to the store,
    // but render its first loading state and final snapshot rather than every token.
    let replayLoading = initialSnapshot?.chatState === ChatState.LoadingConversation;
    let previousState = initialSnapshot?.chatState;
    let frame: number | undefined;
    const cancelPaint = () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
    };
    const unsubscribe = acpChatSessionStoreInternal.subscribe(sessionId, (snapshot, paint) => {
      // Only skip repeated prose and meter paints. The store and other subscribers
      // still receive every event, including tools, approvals and terminal state.
      const sameState = previousState === snapshot.chatState;
      previousState = snapshot.chatState;
      if (paint && sameState &&
          (snapshot.chatState === ChatState.Streaming || snapshot.chatState === ChatState.Thinking)) {
        if (background) return;
        if (paint === 'text' && typeof requestAnimationFrame === 'function') {
          frame ??= requestAnimationFrame(() => {
            frame = undefined;
            setSnapshotState({ sessionId, background, snapshot: acpChatSessionStoreInternal.getSnapshot(sessionId) });
          });
          return;
        }
      }
      cancelPaint();
      const loading = snapshot.chatState === ChatState.LoadingConversation;
      if (loading && replayLoading) return;
      replayLoading = loading;
      setSnapshotState({ sessionId, background, snapshot });
    });
    return () => {
      cancelPaint();
      unsubscribe();
    };
  }, [sessionId, background]);

  // The first visible render must already contain the complete hidden tail.
  if (snapshotState.sessionId !== sessionId || snapshotState.background !== background) {
    return acpChatSessionStoreInternal.getSnapshot(sessionId);
  }

  return snapshotState.snapshot;
}

function storeFromInternal(store: AcpChatSessionStoreInternal): AcpChatSessionStore {
  return {
    getSnapshot: store.getSnapshot,
    getActivePromptSourceUserMessageId: store.getActivePromptSourceUserMessageId,
  };
}

function actionsFromStore(store: AcpChatSessionStoreInternal): AcpChatSessionActions {
  return {
    deleteSnapshot: store.deleteSnapshot,
    applyAcpSessionNotification: store.applyAcpSessionNotification,
    applyAcpGooseSessionNotification: store.applyAcpGooseSessionNotification,
    applyPermissionRequest: store.applyPermissionRequest,
    applyElicitationRequest: store.applyElicitationRequest,
    setElicitationStatus: store.setElicitationStatus,
    setSessionMetadata: store.setSessionMetadata,
    startSessionLoad: store.startSessionLoad,
    finishSessionLoad: store.finishSessionLoad,
    failSessionLoad: store.failSessionLoad,
    requireWorkspaceReconfirmation: store.requireWorkspaceReconfirmation,
    setSessionLoadError: store.setSessionLoadError,
    clearPromptError: store.clearPromptError,
    setMessages: store.setMessages,
    addPendingLocalSteerMessage: store.addPendingLocalSteerMessage,
    rejectPendingLocalSteerMessage: store.rejectPendingLocalSteerMessage,
    setChatState: store.setChatState,
    resolveUserInputRequest: store.resolveUserInputRequest,
    startPromptRequest: store.startPromptRequest,
    finishPromptRequest: store.finishPromptRequest,
    startPromptAttempt: store.startPromptAttempt,
    setPromptReplyLocale: store.setPromptReplyLocale,
    startPromptCancellation: store.startPromptCancellation,
    clearPromptCancellation: store.clearPromptCancellation,
    restorePromptCancellation: store.restorePromptCancellation,
    waitForPromptCancellation: store.waitForPromptCancellation,
    finishPromptAttemptIfCurrent: store.finishPromptAttemptIfCurrent,
    clearActivePromptAttempt: store.clearActivePromptAttempt,
    isCurrentPromptAttempt: store.isCurrentPromptAttempt,
  };
}

function applyChatStateChanges(entry: StoreEntry, changes: AcpChatStateChange[]): void {
  for (const change of changes) {
    switch (change.type) {
      case 'messages':
        // The adapter publishes isolated immutable messages. Keep that snapshot
        // internally; snapshotFromEntry still isolates the external readers.
        entry.messages = change.messages;
        retainPendingLocalSteerMessageIds(entry);
        break;
      case 'tokenState':
        entry.tokenState = {
          ...entry.tokenState,
          ...change.tokenState,
          ...(change.tokenState.contextLimit !== undefined &&
          change.tokenState.contextLimit !== entry.tokenState.contextLimit &&
          change.tokenState.contextCapacitySource === undefined
            ? { contextCapacitySource: undefined }
            : {}),
          ...(change.tokenState.totalTokens !== undefined ? { contextUsageKnown: true, replayedContext: entry.sessionReplayActive } : {}),
        };
        break;
      case 'progressMessage':
        entry.progressMessage = change.message;
        break;
      case 'compactionLifecycle':
        if (
          change.lifecycle.runId &&
          (entry.sealedRunIds.has(change.lifecycle.runId) ||
            (entry.activeRunId && change.lifecycle.runId !== entry.activeRunId))
        )
          break;
        entry.compactionLifecycle =
          [...entry.messages]
            .reverse()
            .flatMap((message) => message.content)
            .filter((content) => content.type === 'systemNotification')
            .map((content) => parseCompactionLifecycle(content.data))
            .find(
              (lifecycle) =>
                lifecycle?.status === 'started' &&
                (!lifecycle.runId || lifecycle.runId === change.lifecycle.runId)
            ) ?? change.lifecycle;
        if (entry.compactionLifecycle.status === 'started') {
          entry.chatState = ChatState.Compacting;
        } else if (entry.activePromptAttemptId || entry.activeRunId) {
          entry.chatState = ChatState.Streaming;
        } else if (entry.chatState === ChatState.Compacting) {
          entry.chatState = ChatState.Idle;
        }
        break;
      case 'sessionInfo':
        if (change.name && entry.session) {
          entry.session = { ...entry.session, name: change.name };
        }
        if (change.activeRunId !== undefined) {
          const cancellation = entry.promptCancellationRestoreState;
          // A queued or scheduled chat can have only a source message, with
          // neither a renderer request nor a CodePro run. The host still releases it.
          const detachedInput = entry.activePromptAttemptId === null &&
            entry.activePromptSourceUserMessageId !== null;
          const detachedRelease = change.activeRunId === null && !entry.promptRequestId && !cancellation &&
            (entry.activeRunId !== null || entry.sessionReplayActive || detachedInput);
          if (
            cancellation &&
            change.activeRunId !== null &&
            change.activeRunId !== cancellation.sealedRunId
          )
            cancellation.nativeReleaseReceived = false;
          if (
            change.activeRunId === null &&
            cancellation &&
            (entry.activeRunId === null || entry.activeRunId === cancellation.sealedRunId)
          )
            cancellation.nativeReleaseReceived = true;
          entry.activeRunId = change.activeRunId;
          if (detachedRelease) {
            entry.activePromptAttemptId = null;
            entry.activePromptSourceUserMessageId = null;
            entry.liveToolCallIds.clear();
            entry.liveAgentToolCallIds.clear();
            entry.thinkingActivity = undefined;
            entry.progressMessage = undefined;
            if (entry.chatState !== ChatState.LoadingConversation) entry.chatState = ChatState.Idle;
          }
          if (change.activeRunId !== null) {
            entry.sealedRunIds.delete(change.activeRunId);
            entry.sealedIdleBoundaryActive = false;
          }
          finishNativeCancellationIfConfirmed(entry);
        }
        break;
      case 'localSteerConfirmed':
        entry.pendingLocalSteerMessageIds.delete(change.messageId);
        break;
      case 'notification':
        entry.notifications = [...entry.notifications, change.notification];
        break;
    }
  }
}

function shouldClearProgressMessage(
  notification: SessionNotification,
  currentProgressMessage: string | undefined
): boolean {
  if (currentProgressMessage?.trimStart().startsWith('CodePro')) {
    return false;
  }

  switch (notification.update.sessionUpdate) {
    case 'agent_message_chunk':
    case 'agent_thought_chunk':
    case 'tool_call':
      return true;
    default:
      return false;
  }
}

function resetReplayState(entry: StoreEntry): void {
  entry.completedPromptAttemptId = undefined;
  entry.liveToolCallIds.clear();
  entry.liveAgentToolCallIds.clear();
  entry.thinkingActivity = undefined;
  entry.messages = [];
  entry.tokenState = { ...initialTokenState };
  entry.notifications = [];
  entry.progressMessage = undefined;
  entry.compactionLifecycle = undefined;
  entry.activeRunId = null;
  entry.pendingCancelPromptAttemptId = null;
  entry.promptCancellationRestoreState = null;
  entry.pendingUserInputRequestIds.clear();
  entry.pendingLocalSteerMessageIds.clear();
  entry.sealedRunIds.clear();
  entry.sealedIdleBoundaryActive = false;
  entry.adapter = createAcpSessionNotificationAdapter();
}

function shouldIgnoreAcpNotificationForSealedTurn(
  entry: StoreEntry,
  notification: SessionNotification
): boolean {
  if (entry.sessionReplayActive) {
    return false;
  }
  if (!entry.sealedIdleBoundaryActive) {
    return false;
  }
  if (
    (notification.update.sessionUpdate === 'tool_call' ||
      notification.update.sessionUpdate === 'tool_call_update') &&
    hasDirectToolOrigin(notification.update._meta)
  )
    return false;

  if (
    notification.update.sessionUpdate === 'usage_update' ||
    notification.update.sessionUpdate === 'config_option_update' ||
    notification.update.sessionUpdate === 'current_mode_update'
  ) {
    return false;
  }
  if (notification.update.sessionUpdate !== 'session_info_update') {
    return true;
  }

  const activeRunId = getGooseActiveRunId(notification.update);
  return activeRunId !== undefined && activeRunId !== null;
}

function isCurrentPromptActivity(entry: StoreEntry, notification: SessionNotification): boolean {
  const update = notification.update;
  const runId = getGooseActiveRunId(update);
  if (
    runId &&
    (entry.sealedRunIds.has(runId) || (entry.activeRunId && runId !== entry.activeRunId))
  )
    return false;
  const boundary = entry.messages.findIndex((m) => m.id === entry.activePromptSourceUserMessageId);
  if (boundary < 0) return true;
  // Old receipts/text may update history, not this turn's activity or thinking lifecycle.
  const history = entry.messages.slice(0, boundary);
  if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
    return !history.some((m) =>
      m.content.some(
        (c) => (c.type === 'toolRequest' || c.type === 'toolResponse') && c.id === update.toolCallId
      )
    );
  }
  const messageId =
    (update.sessionUpdate === 'agent_message_chunk' ||
    update.sessionUpdate === 'agent_thought_chunk'
      ? update.messageId
      : undefined) ?? getGooseMessageMeta(update).messageId;
  return !messageId || !history.some((m) => m.id === messageId);
}

function finishNativeCancellationIfConfirmed(entry: StoreEntry): void {
  const cancellation = entry.promptCancellationRestoreState;
  if (!cancellation?.nativeTerminalReceived || !cancellation.nativeReleaseReceived) return;
  if (entry.activeRunId !== null && entry.activeRunId !== cancellation.sealedRunId) return;
  entry.pendingCancelPromptAttemptId = null;
  entry.promptCancellationRestoreState = null;
  entry.activePromptSourceUserMessageId = null;
}

function registerTurnTerminalSeal(
  entry: StoreEntry,
  notification: GooseSessionNotification_unstable
): void {
  if (notification.update.sessionUpdate !== 'status_message') {
    return;
  }
  if (notification.update.status.type !== 'progress') {
    return;
  }
  const record = notification.update.status.data;
  if (!isTurnTerminalRecord(record)) {
    return;
  }

  const belongsToActivePrompt =
    entry.activePromptSourceUserMessageId === record.source_user_message_id;
  const terminatesActivePrompt =
    entry.activePromptAttemptId !== null &&
    belongsToActivePrompt &&
    (entry.activeRunId === record.run_id ||
      (entry.chatState === ChatState.LoadingConversation && entry.activeRunId === null));
  const isStaleTerminalForReusedActiveRun =
    entry.activePromptAttemptId !== null &&
    entry.activeRunId === record.run_id &&
    !belongsToActivePrompt;
  if (!isStaleTerminalForReusedActiveRun) {
    entry.sealedRunIds.add(record.run_id);
  }
  if (entry.activeRunId === record.run_id && !isStaleTerminalForReusedActiveRun) {
    entry.activeRunId = null;
  }
  const terminalMatchesObservedRun =
    entry.activeRunId === null || entry.activeRunId === record.run_id;
  const terminalMatchesCancellation =
    entry.pendingCancelPromptAttemptId === null ||
    entry.promptCancellationRestoreState?.sealedRunId === record.run_id;
  if (
    entry.pendingCancelPromptAttemptId !== null &&
    (belongsToActivePrompt || entry.activePromptSourceUserMessageId === null) &&
    entry.promptCancellationRestoreState?.sealedRunId === record.run_id
  ) {
    entry.promptCancellationRestoreState.nativeTerminalReceived = true;
    finishNativeCancellationIfConfirmed(entry);
  }
  if (
    terminatesActivePrompt ||
    (entry.activePromptAttemptId === null &&
      terminalMatchesObservedRun &&
      terminalMatchesCancellation)
  ) {
    // A persisted turn terminal is authoritative even if the ACP prompt Promise is
    // delayed or was cancelled by a disconnected WebSocket. Clear the stale
    // transport attempt so a completed replay cannot be overwritten back to
    // Streaming by finishSessionLoad.
    entry.activePromptAttemptId = null;
    if (entry.pendingCancelPromptAttemptId === null) {
      entry.activePromptSourceUserMessageId = null;
      entry.promptCancellationRestoreState = null;
    }
    entry.pendingUserInputRequestIds.clear();
    entry.progressMessage = undefined;
    if (entry.chatState !== ChatState.LoadingConversation) {
      entry.chatState = ChatState.Idle;
    }
    entry.sealedIdleBoundaryActive = true;
  }
}

function shouldIgnoreGooseNotificationForSealedTurn(
  entry: StoreEntry,
  notification: GooseSessionNotification_unstable
): boolean {
  if (entry.sessionReplayActive) {
    return false;
  }
  const update = notification.update;
  if (update.sessionUpdate === 'usage_update' || update.sessionUpdate === 'message_usage') {
    return false;
  }
  if (update.sessionUpdate !== 'status_message') {
    return entry.sealedIdleBoundaryActive;
  }
  if (update.status.type !== 'progress') {
    if (update.status.type === 'notice' && isRecord(update.status.data) &&
        update.status.data.event === 'managed_turn_result') return false;
    return entry.sealedIdleBoundaryActive;
  }
  // Like usage_update, meter provenance is session maintenance, not late task activity.
  const data = update.status.data;
  if (data && typeof data === 'object' && 'event' in data && data.event === 'context_meter') {
    return false;
  }
  if (isTurnTerminalRecord(update.status.data)) {
    return false;
  }
  // Session maintenance can legitimately start after the task terminal.
  const compaction = parseCompactionLifecycle(update.status.data);
  if (compaction && !compaction.runId) return false;

  const activity = parseActivityEvent(update.status.data);
  if (activity && entry.sealedRunIds.has(activity.run_id)) {
    return true;
  }
  return entry.sealedIdleBoundaryActive;
}

function hasAuthoritativeTerminalForRun(
  entry: StoreEntry,
  runId: string,
  localTerminalMessageId: string | null
): boolean {
  return entry.messages.some(
    (message) =>
      message.id !== localTerminalMessageId &&
      message.content.some(
        (content) =>
          content.type === 'systemNotification' &&
          content.notificationType === 'turnTerminal' &&
          isTurnTerminalRecord(content.data) &&
          content.data.run_id === runId
      )
  );
}

export function acpPermissionUserInputRequestId(toolCallId: string): string {
  return `permission:${toolCallId}`;
}

export function acpElicitationUserInputRequestId(elicitationId: string): string {
  return `elicitation:${elicitationId}`;
}

function retainPendingLocalSteerMessageIds(entry: StoreEntry): void {
  if (entry.pendingLocalSteerMessageIds.size === 0) {
    return;
  }

  const messageIds = new Set(entry.messages.map((message) => message.id).filter(Boolean));
  entry.pendingLocalSteerMessageIds = new Set(
    [...entry.pendingLocalSteerMessageIds].filter((messageId) => messageIds.has(messageId))
  );
}

function discardPendingLocalSteerMessages(entry: StoreEntry): void {
  if (entry.pendingLocalSteerMessageIds.size === 0) {
    return;
  }

  entry.messages = entry.messages.filter(
    (message) => !message.id || !entry.pendingLocalSteerMessageIds.has(message.id)
  );
  entry.pendingLocalSteerMessageIds.clear();
  entry.adapter = createAdapterForEntry(entry);
}

function createAdapterForEntry(entry: StoreEntry): AcpSessionNotificationAdapter {
  return createAcpSessionNotificationAdapter(
    entry.messages,
    confirmedLocalSteerTextByMessageId(entry)
  );
}

function confirmedLocalSteerTextByMessageId(entry: StoreEntry): Map<string, string> {
  const textByMessageId = new Map<string, string>();

  for (const message of entry.messages) {
    if (
      !message.id ||
      !message.metadata.steer ||
      entry.pendingLocalSteerMessageIds.has(message.id)
    ) {
      continue;
    }

    const firstContent = message.content[0];
    if (firstContent?.type === 'text') {
      textByMessageId.set(message.id, firstContent.text);
    }
  }

  return textByMessageId;
}

function snapshotFromEntry(entry: StoreEntry): AcpChatSessionSnapshot {
  // Notification callers usually discard the return value during replay. Keep
  // the immutable publication captured here, and copy only when a reader asks.
  const messages = entry.messages;
  let published: Message[] | undefined;
  const chatState = entry.sessionReplayActive
    ? ChatState.LoadingConversation
    : entry.compactionLifecycle?.status === 'started' &&
        !entry.sealedIdleBoundaryActive &&
        (entry.activePromptAttemptId !== null || entry.activeRunId !== null)
      ? ChatState.Compacting
      : entry.chatState;
  const settled = chatState === ChatState.Idle && !entry.activePromptAttemptId && !entry.activeRunId;
  return {
    session: entry.session,
    get messages() { return published ??= clonePublishedMessages(messages, settled); },
    tokenState: { ...entry.tokenState },
    notifications: [...entry.notifications],
    progressMessage: entry.progressMessage,
    compactionLifecycle: entry.compactionLifecycle,
    chatState,
    sessionLoadError: entry.sessionLoadError,
    workspaceReconfirmation: entry.workspaceReconfirmation,
    promptError: entry.promptError,
    activePromptAttemptId: entry.activePromptAttemptId,
    promptRequestId: entry.promptRequestId ?? null,
    completedPromptAttemptId: entry.completedPromptAttemptId,
    activeRunId: entry.activeRunId,
    promptActivity:
      (entry.activePromptAttemptId !== null || (entry.activeRunId !== null && entry.promptActivity?.promptAttemptId === entry.activeRunId)) &&
      !entry.sealedIdleBoundaryActive &&
      !entry.sessionReplayActive
        ? entry.promptActivity
          ? { ...entry.promptActivity }
          : undefined
        : undefined,
    thinkingActivity:
      (entry.activePromptAttemptId !== null || entry.activeRunId !== null) &&
      !entry.sealedIdleBoundaryActive &&
      !entry.sessionReplayActive &&
      (chatState === ChatState.Streaming || chatState === ChatState.Thinking)
        ? entry.thinkingActivity
        : undefined,
    activeToolCallIds:
      (entry.activePromptAttemptId !== null || entry.activeRunId !== null) && !entry.sessionReplayActive && !entry.sealedIdleBoundaryActive
        ? [...entry.liveToolCallIds]
        : [],
    pendingCancelPromptAttemptId: entry.pendingCancelPromptAttemptId,
    pendingInputRequestIds: [...entry.pendingUserInputRequestIds],
  };
}

function cloneMessages(messages: Message[]): Message[] {
  return messages.map(cloneMessage);
}

const publishedMessageCopies = new WeakMap<Message, Message>();
const publishedMessageLists = new WeakMap<Message[], { items: Message[]; lastReply: number }>();

// Some models put the entire final reply on the status line. Only restore it
// at a turn boundary, never while streaming or before a tool call.
function restoreSingleLineReply(items: Message[], originals: Message[], index: number) {
  if (index < 0) return;
  const message = originals[index];
  if (message.role !== 'assistant') return;
  const texts = message.content.filter((block) => block.type === 'text' && block.text.trim());
  if (texts.length !== 1 || texts[0].type !== 'text') return;
  const match = /^⏵[ \t]*([^\r\n]+)$/u.exec(texts[0].text.trim());
  if (!match) return;
  const reply = cloneMessage(items[index]);
  const block = reply.content[message.content.indexOf(texts[0])];
  if (block.type === 'text') block.text = match[1].replace(/^<!--progress:.*?-->[ \t]*/, '');
  items[index] = reply;
}

function clonePublishedMessages(messages: Message[], settled: boolean): Message[] {
  let copies = publishedMessageLists.get(messages);
  if (!copies) {
    const items = messages.map((message) => {
      let copy = publishedMessageCopies.get(message);
      if (!copy) {
        copy = cloneMessage(message);
        if (copy.role === 'assistant') {
          for (const block of copy.content) {
            if (block.type !== 'text') continue;
            // The DSH status line belongs to the composer, including on replay.
            // Hide legacy captions in older chats without interpreting them.
            block.text = block.text.replace(/^\s*⏵[^\n]*(?:\n|$)/u, '')
              .replace(/^<!--progress:[^\n]*?-->[ \t]*\n?/, '');
          }
        }
        publishedMessageCopies.set(message, copy);
      }
      return copy;
    });
    let lastReply = -1;
    messages.forEach((message, index) => {
      if (isConversationTurnStart(message)) {
        restoreSingleLineReply(items, messages, lastReply);
        lastReply = -1;
      }
      if (message.content.some((block) => block.type === 'text' && block.text.trim())) lastReply = index;
      if (message.content.some((block) => block.type === 'toolRequest' || block.type === 'toolResponse')) lastReply = -1;
    });
    copies = { items, lastReply };
    publishedMessageLists.set(messages, copies);
  }
  // Entry message lists are replaced on edits. Readers still own their array,
  // so sorting or splicing one snapshot cannot corrupt later publications.
  const result = copies.items.slice();
  if (settled) restoreSingleLineReply(result, messages, copies.lastReply);
  return result;
}

function terminalizeCodeProActivities(
  entry: StoreEntry,
  sessionId: string,
  status: 'stopped' | 'interrupted'
): void {
  const finishedAt = new Date().toISOString();
  entry.messages = entry.messages.map((message) => {
    let changed = false;
    const content = message.content.map((content) => {
      if (content.type !== 'systemNotification' || content.notificationType !== 'codeProActivity') {
        return content;
      }
      const event = parseActivityEvent(content.data);
      if (!event || event.session_id !== sessionId || isTerminalActivityEventStatus(event.status)) {
        return content;
      }
      changed = true;
      const data = {
        ...event,
        status,
        finished_at: event.finished_at ?? finishedAt,
      };
      const statusText = status === 'stopped' ? '已停止' : '已中断';
      return {
        ...content,
        data,
        msg: content.msg.includes(`状态：${statusText}`)
          ? content.msg
          : `${content.msg}\n状态：${statusText}`,
      };
    });
    return changed ? { ...message, content } : message;
  });
}
