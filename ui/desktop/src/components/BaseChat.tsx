import { currentAssistantActivity, TaskProgressMenu, type ProgressReading } from '../workspace-panel/WorkspaceProgress';
import { workspaceLabel } from '../utils/projectSessions';
import { chatTitle } from '../i18n/chatTitle';
import { AppEvents } from '../constants/events';
import { useProgressIntl, useWorkStatus } from './codepro/useWorkStatus';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft } from 'lucide-react';
import { toast } from 'react-toastify';
import { acpGetSessionListItem } from '../acp/sessions';
import { getWorkspaceModeFromPath, withWorkspaceMode } from '../utils/navigationUtils';
import { selectNativeText } from '../utils/nativeLocalization';
import { conversationIdFromUri } from './conversationMention';
import { defineMessages, useIntl } from '../i18n';
import { useLocation, useNavigate } from 'react-router-dom';
import { SearchView } from './conversation/SearchView';
import LoadingGoose, {
  getLoadingIndicatorPresentation,
  isCheckingExecutionResults,
} from './LoadingGoose';
import ProgressiveMessageList from './ProgressiveMessageList';
import ConversationLoading from './ConversationLoading';
import { revealHistoryTurns } from './revealHistoryTurns';
import { ConversationTimeline } from './ConversationTimeline';
import ElicitationRequest from './ElicitationRequest';
import { getPlanReview } from './PlanReviewForm';
import type { JsonSchema } from './ui/JsonSchemaForm';
import ElicitationDock, { partitionElicitationMessages } from './ElicitationDock';
import { elicitationContent } from '../acp/adapter/elicitations';
import { MainPanelLayout } from './Layout/MainPanelLayout';
import ChatInput from './ChatInput';
import UserMessage from './UserMessage';
import { useRouteDraftDelivery } from '../hooks/useRouteDraftDelivery';
import { SessionPermissionSummary } from './SessionPermissionSummary';
import { CodeProPlanDock } from './codepro/CodeProPlanDock';
import { RunningSubagents, useObservedSubagentModels } from '../workspace-panel/WorkspaceSubagents';
import { currentWorkContext, latestReturnedAction } from './codepro/currentWorkStage';
import { ScrollArea, ScrollAreaHandle } from './ui/scroll-area';
import { useFileDrop } from '../hooks/useFileDrop';
import { ChatState } from '../types/chatState';
import { stoppedRequestToContinue } from '../types/turnTerminal';
import { ChatType } from '../types/chat';
import { useIsMobile } from '../hooks/use-mobile';
import { useNavigationContextSafe } from './Layout/NavigationContext';
import { cn } from '../utils';
import { useAcpChatSessionSnapshot } from '../acp/chatSessionStore';
import { useChatSession } from '../hooks/useChatSession';
import { acpDeleteSession, acpUpdateWorkingDir } from '../acp/sessions';
import { useNavigation } from '../hooks/useNavigation';
import { RecipeWarningModal } from './ui/RecipeWarningModal';
import { scanRecipe } from '../recipe';
import type { Recipe } from '../recipe';
import RecipeActivities from './recipes/RecipeActivities';
import {
  createUserMessage,
  getTextAndImageContent,
  getToolRequests,
  type Message,
  type UserInput,
} from '../types/message';
import { presentedToolCall } from './codepro/CodeProToolContent';
import { fitsProgressLanguage, formatProgressAction } from './toolActionPresentation';
import { substituteParameters } from '../utils/parameterSubstitution';
import { useAutoSubmit } from '../hooks/useAutoSubmit';
import { CodeBuddyMark } from './CodeBuddyMark';
import { MainConversationAuthor } from './MainConversationAuthor';
import EnvironmentBadge from './GooseSidebar/EnvironmentBadge';
import { isAcpRecovering, subscribeToAcpRecovery } from '../acp/acpConnection';
import { CodeProStepSummary } from './codepro/CodeProStepSummary';
import { shouldShowFloatingProgress } from './codepro/CodeProProgress';
import { PromptErrorBanner } from './PromptErrorBanner';
import { RunAdviceCard } from './RunAdviceCard';
import { shouldUpdateSessionWorkingDir } from '../codepro/sessionWorkspace';
import { CodeProWorkspaceReconfirmation } from './codepro/CodeProWorkspaceReconfirmation';
import type { CodeProWorkspaceInspection } from '../codepro/projectWorkspace';
import { errorMessage } from '../utils/conversionUtils';
import { createChatInputSubmitHandler } from './baseChatSubmission';
import './chat-history.css';
import './conversation-presentation.css';
import { finishSessionLoadTiming, traceSessionLoad } from '../acp/sessionLoadTiming';

const conversationFrame = 'mx-auto w-full max-w-[47rem] chat-reading-frame';
const conversationColumn = cn(conversationFrame, 'px-6');
const isUserMessage = (message: Message) => message.role === 'user';

const i18n = defineMessages({
  mainConversationHeading: { id: 'baseChat.mainConversationHeading', defaultMessage: 'Hi, I’m CodeBuddy, your project assistant.' },
  mainConversationHelp: {
    id: 'baseChat.mainConversationHelp',
    defaultMessage: 'I can check how a project is going, find an earlier requirement, or adjust permissions for a single chat. I can also create a project folder, hand the work to a project chat, and bring you a brief when it’s done.',
  },
  mainConversationExample: { id: 'baseChat.mainConversationExample', defaultMessage: 'Try asking me, “Can you check my project’s progress?”' },
  readonlyHistory: {
    id: 'baseChat.readonlyHistory',
    defaultMessage: 'Imported history is read-only. Start a new task to continue working.',
  },
  awaitingModel: {
    id: 'baseChat.awaitingModel',
    defaultMessage: 'Waiting for the model response…',
  },
  receivingReasoning: { id: 'baseChat.receivingReasoning', defaultMessage: 'Receiving reasoning…' },
  checkingResults: {
    id: 'baseChat.checkingResults',
    defaultMessage: 'Checking execution results…',
  },
  lastTool: { id: 'baseChat.lastTool', defaultMessage: 'Last tool result: {action}' },
  lastStage: { id: 'baseChat.lastStage', defaultMessage: 'Last update: {stage}' },
  changingPermissions: { id: 'sessionPermissions.saving', defaultMessage: 'Changing permissions…' },
  failedToLoadSession: {
    id: 'baseChat.failedToLoadSession',
    defaultMessage: 'Failed to Load Session',
  },
  goHome: {
    id: 'baseChat.goHome',
    defaultMessage: 'Go home',
  },
  dismissPromptError: {
    id: 'baseChat.dismissPromptError',
    defaultMessage: 'Dismiss error',
  },
  reconnecting: {
    id: 'baseChat.reconnecting',
    defaultMessage: 'Connection lost. Reconnecting…',
  },
  latest: { id: 'baseChat.latest', defaultMessage: 'Back to latest' },
});

interface BaseChatProps {
  setChat: (chat: ChatType) => void;
  onMessageSubmit?: (message: string) => void;
  renderHeader?: () => React.ReactNode;
  customChatInputProps?: Record<string, unknown>;
  customMainLayoutProps?: Record<string, unknown>;
  contentClassName?: string;
  disableSearch?: boolean;
  suppressEmptyState: boolean;
  sessionId: string;
  isActiveSession: boolean;
  pendingProgress?: { current: string | null };
  initialMessage?: UserInput;
  noAutoSubmit?: boolean;
}

// The timeline follows tools and state boundaries. Streaming prose belongs to the transcript.
const SessionProgress = React.memo(function SessionProgress({
  sessionId, reading, pendingProgress, observedChildren, stopping,
}: Pick<BaseChatProps, 'sessionId' | 'pendingProgress'> & {
  reading: React.MutableRefObject<ProgressReading | null>;
  observedChildren: ReturnType<typeof useObservedSubagentModels>;
  stopping: boolean;
}) {
  const snapshot = useAcpChatSessionSnapshot(sessionId, true);
  const messages = snapshot?.chatState === ChatState.LoadingConversation ? [] : snapshot?.messages ?? [];
  return <TaskProgressMenu
    sessionId={sessionId}
    reading={reading}
    pendingProgress={pendingProgress}
    assistants={currentAssistantActivity(messages, sessionId, observedChildren)}
    stopping={stopping}
    messages={messages}
    snapshot={snapshot && {
      session: snapshot.session,
      chatState: snapshot.chatState,
      promptActivity: snapshot.promptActivity,
      activeToolCallIds: snapshot.activeToolCallIds,
    }}
  />;
});

function visibleTurnPosition(viewport: HTMLElement) {
  const bounds = viewport.getBoundingClientRect();
  for (const turn of viewport.querySelectorAll<HTMLElement>('section[data-chat-turn-id]')) {
    const rect = turn.getBoundingClientRect();
    const messageId = turn.dataset.chatTurnId;
    if (messageId && rect.bottom > bounds.top && rect.top < bounds.bottom) {
      return { messageId, readingOffset: rect.top - bounds.top };
    }
  }
  return undefined;
}

// The ACP registry owns each live question until it is settled. Its object
// survives navigation without retaining expired questions or persisting text.
const presentedReviews = new WeakSet<object>();

export default function BaseChat({
  setChat,
  renderHeader,
  customChatInputProps = {},
  customMainLayoutProps = {},
  sessionId,
  initialMessage,
  noAutoSubmit,
  isActiveSession,
  pendingProgress,
}: BaseChatProps) {
  const intl = useIntl();
  const historyChat = useMemo(() => ({ sessionId }), [sessionId]);
  const location = useLocation();
  const navigate = useNavigate();
  const scrollRef = useRef<ScrollAreaHandle>(null);
  const referenceRequest = useRef(0);
  const returnPosition = useRef<{ key: string; messageId: string; readingOffset: number } | null>(null);
  useLayoutEffect(() => () => {
    // A late lookup must never take the reader away from a newer destination.
    referenceRequest.current++;
  }, [location.key, sessionId, isActiveSession]);
  const openReference = async (event: React.MouseEvent<HTMLDivElement>) => {
    if (!isActiveSession || !(event.target instanceof globalThis.Element)) return;
    const link = event.target.closest<HTMLButtonElement>('button[data-conversation-uri]');
    if (!link) return;
    event.stopPropagation();
    const request = ++referenceRequest.current;
    const id = conversationIdFromUri(link.dataset.conversationUri ?? '');
    if (id === sessionId) return;
    const unavailable = () => void toast.info(selectNativeText(
      intl.locale, 'This conversation is no longer available.', '该对话已不存在或不可用。', '此對話已不存在或無法使用。'
    ));
    if (!id) return unavailable();
    try {
      const target = await acpGetSessionListItem(id);
      if (request !== referenceRequest.current) return;
      if (target.id !== id || target.archivedAt) return unavailable();
      const path = withWorkspaceMode('/pair', getWorkspaceModeFromPath(location.pathname));
      const viewport = scrollRef.current?.viewportRef.current;
      const position = viewport && visibleTurnPosition(viewport);
      returnPosition.current = position ? { key: location.key, ...position } : null;
      // Touch the source in the existing session cache before adding the target.
      window.dispatchEvent(new CustomEvent(AppEvents.ADD_ACTIVE_SESSION, { detail: { sessionId } }));
      navigate(`${path}?resumeSessionId=${encodeURIComponent(id)}`, {
        state: { conversationReference: true },
      });
    } catch (error) {
      if (request !== referenceRequest.current) return;
      if ((error as { code?: number })?.code === -32602) return unavailable();
      toast.error(selectNativeText(
        intl.locale, 'Could not open the conversation. Try again.', '暂时无法打开对话，请重试。', '暫時無法開啟對話，請重試。'
      ));
    }
  };
  const [navigationTarget, setNavigationTarget] = useState<{
    sessionId: string;
    messageId: string;
    request: number;
    readingOffset?: number;
  }>();
  const navigationSequence = useRef(0);
  const navigateToTurn = useCallback((messageId: string) => {
    const scroller = scrollRef.current;
    // Stop tail following before older history is mounted.
    scroller?.scrollToPosition({ top: scroller.viewportRef.current?.scrollTop ?? 0, behavior: 'auto' });
    setNavigationTarget({ sessionId, messageId, request: ++navigationSequence.current });
  }, [sessionId]);
  const revealTurn = useCallback((element: HTMLElement) => {
    const viewport = scrollRef.current?.viewportRef.current;
    if (!viewport) return;
    const offset = navigationTarget?.readingOffset;
    scrollRef.current?.scrollToPosition({
      top: viewport.scrollTop + element.getBoundingClientRect().top - viewport.getBoundingClientRect().top - (offset ?? 12),
      behavior: 'auto',
    });
    if (offset !== undefined) setNavigationTarget(undefined);
  }, [navigationTarget]);
  const [atLatest, setAtLatest] = useState(true);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const progressReading = useRef<ProgressReading | null>(null);
  const disableAnimation = location.state?.disableAnimation || false;
  const [hasStartedUsingRecipe, setHasStartedUsingRecipe] = React.useState(false);
  const [hasNotAcceptedRecipe, setHasNotAcceptedRecipe] = useState<boolean>();
  const [hasRecipeSecurityWarnings, setHasRecipeSecurityWarnings] = useState(false);
  const [acpRecovering, setAcpRecovering] = useState(isAcpRecovering);
  const [savingModeSessionId, setSavingModeSessionId] = useState<string>();
  const [permissionOpenRequest, setPermissionOpenRequest] = useState(0);
  const [modelOpenRequest, setModelOpenRequest] = useState(0);
  const [chooseModelAfterStop, setChooseModelAfterStop] = useState<string>();
  const [searchActive, setSearchActive] = useState(false);
  const handleSearchChange = useCallback((active: boolean) => {
    if (active === searchActive) return;
    const scroller = scrollRef.current;
    const viewport = scroller?.viewportRef.current;
    if (scroller && viewport && viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop > 1) {
      // Preserve the visible turn across both expanding and restoring history.
      // A query with no results must not move the reader to the oldest turn.
      scroller.scrollToPosition({ top: viewport.scrollTop, behavior: 'auto' });
      const position = visibleTurnPosition(viewport);
      if (position) setNavigationTarget({ sessionId, ...position, request: ++navigationSequence.current });
    }
    setSearchActive(active);
  }, [searchActive, sessionId]);
  const restoreSearchTail = useCallback(() => {
    // Prepending search history may finish after the parent layout effect.
    const scroller = scrollRef.current;
    if (scroller?.isFollowing) scroller.scrollToBottom();
  }, []);
  const [searchBarContainer, setSearchBarContainer] = useState<HTMLDivElement | null>(null);
  const modeSaving = savingModeSessionId === sessionId;
  const isMobile = useIsMobile();
  const navContext = useNavigationContextSafe();
  const setView = useNavigation();
  // The composer only navigates on user actions. Keep its handler stable across
  // route changes, but always dispatch with the latest committed location.
  const navigationRef = useRef(setView);
  useLayoutEffect(() => { navigationRef.current = setView; }, [setView]);
  const navigateFromComposer = useCallback<typeof setView>(
    (view, options) => navigationRef.current(view, options), []
  );
  const isNavCollapsed = !navContext?.isNavExpanded;
  const contentClassName = cn('pr-1 pb-10 pt-12', (isMobile || isNavCollapsed) && 'pt-16');
  const { droppedFiles, setDroppedFiles, handleDrop, handleDragOver } = useFileDrop();
  const onStreamFinish = useCallback(() => {}, []);

  useEffect(() => subscribeToAcpRecovery(setAcpRecovering), []);

  const {
    session,
    messages,
    chatState,
    progressMessage,
    compactionLifecycle,
    updateSession,
    handleSubmit,
    resumeAfterWorkspace,
    submitElicitationResponse,
    pendingElicitationRequests,
    stopStreaming,
    sessionLoadError,
    workspaceReconfirmation,
    reconfirmCodeProWorkspace,
    promptError,
    clearPromptError,
    tokenState,
    notifications: toolCallNotifications,
    activeToolCallIds,
    thinkingActivity,
    promptActivity,
    cancelling,
    activeRunId,
    queueProcessingBlocked,
    editingHistory,
    onMessageUpdate,
  } = useChatSession({
    background: !isActiveSession,
    sessionId,
    onStreamFinish,
  });
  const sessionTitle = session?.name ? chatTitle(intl, session.name, session.user_set_name) : 'CodeBuddy';
  const readonlyHistory = session?.extension_data.readonlyHistory === true;
  const stoppedRequest = useMemo(
    () => chatState === ChatState.Idle && !readonlyHistory ? stoppedRequestToContinue(messages) : undefined,
    [chatState, messages, readonlyHistory]
  );
  const elicitationPresentation = useMemo(
    () =>
      partitionElicitationMessages(
        messages,
        (pendingElicitationRequests ?? []).map(elicitationContent)
      ),
    [messages, pendingElicitationRequests]
  );
  const presentedHistory = elicitationPresentation.history;
  const appendHistoryMessage = useCallback(
    (text: string) => handleSubmit({ msg: text, images: [] }),
    [handleSubmit]
  );
  const [workspaceReconfirmationPending, setWorkspaceReconfirmationPending] = useState(false);
  const [workspaceInspecting, setWorkspaceInspecting] = useState(true);
  const [workspaceReconfirmationError, setWorkspaceReconfirmationError] = useState<string | null>(
    null
  );

  useEffect(() => {
    setWorkspaceReconfirmationPending(false);
    setWorkspaceInspecting(true);
    setWorkspaceReconfirmationError(null);
  }, [workspaceReconfirmation?.sessionId, workspaceReconfirmation?.workingDir]);

  const handleWorkspaceReconfirmation = useCallback(
    async (candidate: CodeProWorkspaceInspection) => {
      setWorkspaceReconfirmationPending(true);
      setWorkspaceReconfirmationError(null);
      try {
        await reconfirmCodeProWorkspace(candidate);
      } catch (error) {
        setWorkspaceReconfirmationError(errorMessage(error));
      } finally {
        setWorkspaceReconfirmationPending(false);
      }
    },
    [reconfirmCodeProWorkspace]
  );
  const loadingIndicatorPresentation = getLoadingIndicatorPresentation(
    location.pathname,
    progressMessage
  );
  const showFloatingProgress = shouldShowFloatingProgress(location.pathname);
  const conversationLayout =
    location.pathname.startsWith('/codepro') ||
    session?.session_type === 'code_pro' ||
    session?.session_type === 'sub_agent';
  const replyLocale = promptActivity?.replyLocale;
  const progressIntl = useProgressIntl(replyLocale);
  const currentTool = useMemo(() => {
    if (chatState === ChatState.WaitingForUserInput || chatState === ChatState.Compacting)
      return undefined;
    if (!activeToolCallIds?.length) return undefined;
    const active = new Set(activeToolCallIds);
    // Do not surface a command from before an accepted steer.
    let request;
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i];
      if (message.metadata.steer || (message.id && message.id === promptActivity?.sourceUserMessageId)) break;
      request = getToolRequests(message).reverse().find(item => active.has(item.id));
      if (request) break;
    }
    const call = request ? presentedToolCall(request) : undefined;
    return call && request
      ? {
          id: request.id,
          name: call.name,
          title: formatProgressAction(progressIntl, call, 'running', replyLocale),
          awaitingResult: call.arguments.__inputPreview !== true,
        }
      : undefined;
  }, [messages, activeToolCallIds, chatState, progressIntl, replyLocale, promptActivity?.sourceUserMessageId]);
  const currentAction = currentTool?.title;
  const sourceUserMessageId = promptActivity?.sourceUserMessageId;
  const steerId = useMemo(() => {
    if (!sourceUserMessageId) return undefined;
    for (let i = messages.length - 1; i >= 0 && messages[i].id !== sourceUserMessageId; i--) {
      if (messages[i].metadata.steer) return messages[i].id ?? String(i);
    }
    return undefined;
  }, [messages, sourceUserMessageId]);
  const workContext = useMemo(
    () => {
      const context = sourceUserMessageId ? currentWorkContext(messages, sourceUserMessageId) : undefined;
      return context && fitsProgressLanguage(context.title, replyLocale) ? context : undefined;
    },
    [messages, sourceUserMessageId, replyLocale]
  );
  const receipt = useMemo(() => {
    if (!sourceUserMessageId || workContext || currentTool) return;
    const last = latestReturnedAction(messages, sourceUserMessageId, true);
    if (!last || last.arguments.__inputPreview) return;
    if (!['read', 'write', 'edit', 'pwsh', 'bash', 'shell'].includes(last.name)) return;
    return formatProgressAction(progressIntl, last, 'completed', replyLocale);
  }, [sourceUserMessageId, workContext, currentTool, messages, progressIntl, replyLocale]);
  const currentStage = workContext?.planned ? undefined : workContext?.title;
  // Translate the existing host-owned progress notice, never infer completion
  // from model prose. The host clears this notice after the check returns.
  const checkingResults = isCheckingExecutionResults(progressMessage);
  const observedChildren = useObservedSubagentModels(sessionId ?? null);
  const assistants = useMemo(() => currentAssistantActivity(messages, sessionId, observedChildren),
    [messages, sessionId, observedChildren]);
  const workStatus = useWorkStatus({
    visible: isActiveSession,
    assistantCount: assistants?.laterTool && !assistants.active ? undefined : assistants?.active,
    chatState,
    activity: promptActivity,
    compact: true,
    progressIntl,
    toolName: currentTool?.name,
    receipt: currentStage ? progressIntl.formatMessage(i18n.lastStage, { stage: currentStage }) : receipt,
    steerId,
    stage: currentStage,
    step: workContext?.planned ? workContext.title : undefined,
    action: currentAction,
    actionId: currentTool?.id,
    checking: checkingResults,
    cancelling,
    toolPending: currentTool?.awaitingResult,
    thinking: !!thinkingActivity,
  });
  useEffect(() => {
    if (!chooseModelAfterStop) return;
    if (chooseModelAfterStop !== sessionId) { setChooseModelAfterStop(undefined); return; }
    // Wait for the existing controller to settle cancellation before opening
    // configuration. Never submit/replay the original task from this advice.
    if (chatState === ChatState.Idle && !cancelling) {
      setChooseModelAfterStop(undefined);
      setModelOpenRequest(value => value + 1);
    }
  }, [chooseModelAfterStop, sessionId, chatState, cancelling]);

  const activityProbe = useRef('');
  useEffect(() => {
    if (!import.meta.env.DEV || !conversationLayout) return;
    // Observe the presentation selector. This is a React
    // commit, not proof of screen paint or of the model's internal activity.
    const visible = !acpRecovering && !cancelling && chatState !== ChatState.Idle;
    const source = visible ? workStatus.source : 'hidden';
    const fields = {
      session_id: sessionId,
      run_id: activeRunId ?? null,
      chat_state: chatState,
      source,
      active_tool_ids: activeToolCallIds ?? [],
      has_presentable_tool: Boolean(currentAction),
      has_host_progress: Boolean(progressMessage),
      has_published_stage: Boolean(currentStage),
      published_stage: currentStage ?? null,
      last_stage_visible: visible && source === 'stage',
      prolonged_silence: 'quietSeconds' in workStatus && workStatus.quietSeconds !== undefined,
    };
    const key = JSON.stringify(fields);
    if (activityProbe.current === key) return;
    activityProbe.current = key;
    try {
      window.electron.logInfo(
        JSON.stringify({
          tag: 'stream_timing',
          stage: 'ui_activity_selection',
          at_ms: Date.now(),
          ...fields,
          last_thought_message_id: thinkingActivity?.messageId ?? null,
          last_thought_received_at_ms: thinkingActivity?.receivedAt ?? null,
          prompt_attempt_id: promptActivity?.promptAttemptId ?? null,
          last_output_received_at_ms: promptActivity?.receivedAt ?? null,
          last_output_kind: promptActivity?.kind ?? null,
          document_visibility: document.visibilityState,
        })
      );
    } catch {
      /* Diagnostics must not affect the status or the execution. */
    }
  }, [
    sessionId,
    activeRunId,
    conversationLayout,
    acpRecovering,
    chatState,
    currentAction,
    checkingResults,
    workStatus,
    promptActivity,
    activeToolCallIds,
    progressMessage,
    currentStage,
    thinkingActivity,
    cancelling,
  ]);

  const handleWorkingDirChange = useCallback(
    async (newDir: string) => {
      if (!session) {
        throw new Error('Cannot update working directory before ACP session is loaded');
      }
      if (
        !shouldUpdateSessionWorkingDir({
          isCodePro: location.pathname.startsWith('/codepro'),
          currentWorkingDir: session.working_dir,
          nextWorkingDir: newDir,
        })
      ) {
        return;
      }
      await acpUpdateWorkingDir(session.id, newDir);
      updateSession((currentSession) => ({ ...currentSession, working_dir: newDir }));
    },
    [location.pathname, session, updateSession]
  );

  const recipe = session?.recipe as Recipe | null | undefined;

  const handleUserSubmissionAccepted = useCallback(() => scrollRef.current?.scrollToBottom(), []);

  const chatInputSubmit = useMemo(
    () =>
      createChatInputSubmitHandler(handleSubmit, Boolean(recipe), () =>
        setHasStartedUsingRecipe(true)
      ),
    [handleSubmit, recipe]
  );

  const resolvedInitialMessage = useMemo((): UserInput | undefined => {
    if (!initialMessage) return undefined;
    if (recipe?.prompt && session?.user_recipe_values) {
      return {
        ...initialMessage,
        msg: substituteParameters(initialMessage.msg, session.user_recipe_values),
      };
    }
    return initialMessage;
  }, [initialMessage, recipe?.prompt, session?.user_recipe_values]);

  // noAutoSubmit only suppresses auto-submitting the initial prompt of a fresh session
  // (codebuddy://new-session?prompt=...). Once the conversation has messages, later flows
  // such as forks or resumes should auto-submit normally.
  const suppressInitialAutoSubmit = noAutoSubmit && messages.length === 0;
  const canAutoSubmit =
    !readonlyHistory &&
    !acpRecovering &&
    !suppressInitialAutoSubmit &&
    (session?.session_type === 'scheduled' || !recipe || hasNotAcceptedRecipe === false);

  useAutoSubmit({
    sessionId,
    session,
    messages,
    chatState,
    initialMessage: resolvedInitialMessage,
    canAutoSubmit,
    handleSubmit: chatInputSubmit,
  });

  useEffect(() => {
    let streamState: 'idle' | 'loading' | 'streaming' | 'error' = 'idle';
    if (chatState === ChatState.LoadingConversation) {
      streamState = 'loading';
    } else if (
      chatState === ChatState.Streaming ||
      chatState === ChatState.Thinking ||
      chatState === ChatState.Compacting ||
      chatState === ChatState.RestartingAgent
    ) {
      streamState = 'streaming';
    } else if (sessionLoadError) {
      streamState = 'error';
    }

    window.dispatchEvent(
      new CustomEvent(AppEvents.SESSION_STATUS_UPDATE, {
        detail: {
          sessionId,
          streamState,
        },
      })
    );
  }, [sessionId, chatState, sessionLoadError]);

  // Only keyboard history navigation needs to extract past prompts.
  const historyMessages = useRef(messages);
  useLayoutEffect(() => { historyMessages.current = messages; }, [messages]);
  const commandHistory = useCallback(() => historyMessages.current
    .filter((message) => message.role === 'user')
    .map((message) => getTextAndImageContent(message).textContent.trim())
    .filter(Boolean)
    .reverse(), []);

  const sessionModel = session?.model_config?.model_name ?? null;
  const sessionProvider = session?.provider_name ?? null;
  const sessionLoaded = session !== undefined;
  const latestInference = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i];
      if (
        message.role === 'assistant' &&
        message.metadata.userVisible &&
        message.metadata.inference
      ) {
        return message.metadata.inference;
      }
    }
    return null;
  }, [messages]);

  useEffect(() => {
    if (!recipe || !isActiveSession || session?.session_type === 'scheduled') return;

    (async () => {
      const accepted = await window.electron.hasAcceptedRecipeBefore(recipe);
      setHasNotAcceptedRecipe(!accepted);

      if (!accepted) {
        const scanResult = await scanRecipe(recipe);
        setHasRecipeSecurityWarnings(scanResult.has_security_warnings);
      }
    })();
  }, [recipe, isActiveSession, session?.session_type]);

  const handleRecipeAccept = async (accept: boolean) => {
    if (recipe && accept) {
      await window.electron.recordRecipeHash(recipe);
      setHasNotAcceptedRecipe(false);
      return;
    }

    if (sessionId) {
      try {
        await acpDeleteSession(sessionId);
        window.dispatchEvent(new CustomEvent(AppEvents.SESSION_DELETED, { detail: { sessionId } }));
      } catch (error) {
        console.error('Failed to delete declined recipe session:', error);
      }
    }
    setView('chat');
  };

  const onPermissionSaving = useCallback((saving: boolean) => {
    setSavingModeSessionId((current) =>
      saving ? sessionId : current === sessionId ? undefined : current
    );
  }, [sessionId]);

  const loadingHistory =
    chatState === ChatState.LoadingConversation ||
    (!!workspaceReconfirmation && (workspaceInspecting || workspaceReconfirmationPending));
  const openPermissions = useCallback(() => setPermissionOpenRequest((value) => value + 1), []);
  const clearDroppedFiles = useCallback(() => setDroppedFiles([]), [setDroppedFiles]);
  const permissionBusy = loadingHistory || chatState !== ChatState.Idle || acpRecovering;
  const permissionControl = useMemo(() => session && (
    <SessionPermissionSummary
      openRequest={permissionOpenRequest}
      inline
      key={sessionId}
      session={session}
      busy={permissionBusy}
      onSavingChange={onPermissionSaving}
    />
  ), [session, sessionId, permissionOpenRequest, permissionBusy, onPermissionSaving]);
  const hasHistory = messages.length > 0;
  // Keep the last committed rows only while this exact conversation refreshes.
  // Partial replay events stay in ACP and never replace a readable transcript.
  const displayed = useRef<{
    sessionId: string;
    directory: string | undefined;
    rows: typeof presentedHistory;
  } | null>(null);
  const pendingRead = useRef<{ sessionId: string; started: number } | null>(null);
  const previous = displayed.current;
  const sameHistory = isActiveSession && !workspaceReconfirmation && !sessionLoadError &&
    session?.id === sessionId && previous?.sessionId === sessionId &&
    previous.directory === session.working_dir ? previous : null;
  // A callback from a previous activation must never reveal the current chat.
  const historyCommit = useMemo(() => ({
    sessionId,
    active: isActiveSession && !loadingHistory,
    rendered: false,
    positionAtTail: undefined as (() => void) | undefined,
  }), [sessionId, isActiveSession, loadingHistory]);
  const [readyHistory, setReadyHistory] = useState<typeof historyCommit>();
  const bindHistoryViewport = useCallback((handle: ScrollAreaHandle | null) => {
    scrollRef.current = handle;
    // On an error-view recovery the list commits before its ScrollArea handle
    // is rebound, even if this activation's parent effect is already installed.
    if (handle && historyCommit.rendered) historyCommit.positionAtTail?.();
  }, [historyCommit]);

  const handleHistoryRendered = useCallback(
    (renderedSessionId: string) => {
      if (!historyCommit.active || historyCommit.rendered || renderedSessionId !== historyCommit.sessionId) return;
      // Only the target list's committed DOM can release the loading boundary.
      traceSessionLoad(renderedSessionId, 'history_dom_committed');
      historyCommit.rendered = true;
      historyCommit.positionAtTail?.();
    },
    [historyCommit]
  );
  useLayoutEffect(() => {
    if (!historyCommit.active || readyHistory === historyCommit) return;
    if (!hasHistory) {
      setReadyHistory(historyCommit);
      return;
    }
    // Child layout effects can confirm the list before the parent ScrollArea
    // attaches its handle, or later when an ordered tool presentation settles.
    const positionAtTail = () => {
      if (!scrollRef.current) return;
      historyCommit.positionAtTail = undefined;
      const saved = returnPosition.current;
      returnPosition.current = null;
      if (saved && saved.key === location.key) {
        scrollRef.current.scrollToPosition({ top: scrollRef.current.viewportRef.current?.scrollTop ?? 0, behavior: 'auto' });
        setNavigationTarget({
          sessionId, messageId: saved.messageId, readingOffset: saved.readingOffset,
          request: ++navigationSequence.current,
        });
      } else if (readyHistory?.sessionId !== sessionId || scrollRef.current.isFollowing) {
        // A hidden cached chat keeps its viewport even when replay rows are released.
        scrollRef.current.scrollToBottom();
      }
      setReadyHistory(historyCommit);
    };
    historyCommit.positionAtTail = positionAtTail;
    if (historyCommit.rendered) positionAtTail();
    return () => { historyCommit.positionAtTail = undefined; };
  }, [hasHistory, historyCommit, readyHistory, location.key, sessionId]);

  const showHistoryLoading =
    loadingHistory ||
    (!workspaceReconfirmation && hasHistory && readyHistory !== historyCommit);

  // A live plan uses the transcript for reading and the composer for the decision.
  // Other requests (including deferred questions) keep their normal dock.
  const reviewRequest = !readonlyHistory && !showHistoryLoading && !workspaceReconfirmation &&
    elicitationPresentation.requests.length === 1 ? elicitationPresentation.requests[0] : undefined;
  const review = reviewRequest?.data.actionType === 'elicitation' && !reviewRequest.data.continued
    ? getPlanReview((reviewRequest.data.requested_schema ?? {}) as JsonSchema)
    : undefined;
  const planRef = useRef<HTMLDivElement>(null);
  const planId = review && reviewRequest?.data.id;
  const reviewOwner = planId ? pendingElicitationRequests?.find(request => request.id === planId) : undefined;
  const restoredReview = useMemo(() => !!reviewOwner && presentedReviews.has(reviewOwner), [reviewOwner]);
  useLayoutEffect(() => {
    if (reviewOwner && isActiveSession) presentedReviews.add(reviewOwner);
  }, [reviewOwner, isActiveSession]);
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    const viewport = scroll?.viewportRef.current;
    const plan = planRef.current;
    if (!planId || !plan || !scroll?.isFollowing || !viewport || !isActiveSession || searchActive) return;
    // Keep the heading in view as the first screen fills, unless the reader has scrolled away.
    const observer = new ResizeObserver(() => {
      if (!scrollRef.current?.isFollowing || plan.offsetHeight <= viewport.clientHeight) return;
      observer.disconnect();
      const top = viewport.scrollTop + plan.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
      scroll.scrollToPosition({ top, behavior: 'auto' });
    });
    observer.observe(plan);
    return () => observer.disconnect();
  }, [planId, isActiveSession, searchActive]);

  const refreshing = showHistoryLoading && !!sameHistory;
  const rows = loadingHistory && sameHistory ? sameHistory.rows : presentedHistory;

  useLayoutEffect(() => {
    if (!isActiveSession || workspaceReconfirmation || sessionLoadError) {
      displayed.current = null;
      pendingRead.current = null;
    } else if (!showHistoryLoading) {
      displayed.current = hasHistory
        ? { sessionId, directory: session?.working_dir, rows: presentedHistory }
        : null;
    } else if (loadingHistory && !sameHistory) {
      displayed.current = null;
      if (pendingRead.current?.sessionId !== sessionId)
        pendingRead.current = { sessionId, started: performance.now() };
    }
  }, [isActiveSession, workspaceReconfirmation, sessionLoadError, showHistoryLoading, hasHistory,
    sessionId, session?.working_dir, presentedHistory, loadingHistory, sameHistory]);

  useLayoutEffect(() => {
    if (showHistoryLoading || !isActiveSession) return;
    const pending = pendingRead.current;
    pendingRead.current = null;
    const viewport = scrollRef.current?.viewportRef.current;
    if (pending?.sessionId === sessionId && viewport && !disableAnimation && !workspaceReconfirmation)
      return revealHistoryTurns(viewport, performance.now() - pending.started);
    return undefined;
  }, [showHistoryLoading, isActiveSession, sessionId, disableAnimation, workspaceReconfirmation]);

  useLayoutEffect(() => {
    if (isActiveSession && sessionLoaded && !showHistoryLoading)
      finishSessionLoadTiming(sessionId, 'visible_commit', { messages: messages.length });
  }, [sessionId, sessionLoaded, showHistoryLoading, messages.length, isActiveSession]);

  // Listen for global scroll-to-bottom requests (e.g., from MCP App message actions)
  useEffect(() => {
    const handleGlobalScrollRequest = () => {
      // Add a small delay to ensure content has been rendered
      setTimeout(() => {
        if (scrollRef.current?.scrollToBottom) {
          scrollRef.current.scrollToBottom();
        }
      }, 200);
    };

    window.addEventListener(AppEvents.SCROLL_CHAT_TO_BOTTOM, handleGlobalScrollRequest);
    return () =>
      window.removeEventListener(AppEvents.SCROLL_CHAT_TO_BOTTOM, handleGlobalScrollRequest);
  }, []);

  useEffect(() => {
    if (
      isActiveSession &&
      sessionId &&
      chatInputRef.current &&
      chatState !== ChatState.LoadingConversation
    ) {
      const timeoutId = setTimeout(() => {
        // Cancellation may have just opened the picker. Refocusing the composer
        // would dismiss that popover through its normal outside-focus handling.
        if (document.querySelector('[data-model-picker-list], .wp-float')) return;
        chatInputRef.current?.focus();
      }, 100);
      return () => clearTimeout(timeoutId);
    }
    return undefined;
  }, [isActiveSession, sessionId, chatState]);

  useEffect(() => {
    if (!isActiveSession) return;
    const handleSessionForked = (event: Event) => {
      const customEvent = event as CustomEvent<{
        sourceSessionId?: string;
        newSessionId: string;
        shouldStartAgent?: boolean;
        editedMessage?: string;
      }>;
      const { sourceSessionId, newSessionId, shouldStartAgent, editedMessage } = customEvent.detail;
      if (sourceSessionId && sourceSessionId !== sessionId) return;

      const params = new URLSearchParams();
      params.set('resumeSessionId', newSessionId);
      if (shouldStartAgent) {
        params.set('shouldStartAgent', 'true');
      }

      navigate(`/pair?${params.toString()}`, {
        state: {
          disableAnimation: true,
          initialMessage: editedMessage ? { msg: editedMessage, images: [] } : undefined,
        },
      });
    };

    window.addEventListener(AppEvents.SESSION_FORKED, handleSessionForked);

    return () => {
      window.removeEventListener(AppEvents.SESSION_FORKED, handleSessionForked);
    };
  }, [isActiveSession, sessionId, navigate]);

  const lastSetNameRef = useRef<string>('');

  useEffect(() => {
    const currentSessionName = session?.name;
    if (currentSessionName && currentSessionName !== lastSetNameRef.current) {
      lastSetNameRef.current = currentSessionName;
      setChat({
        messages,
        recipe,
        sessionId,
        name: currentSessionName,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.name, setChat]);

  // If we have a recipe prompt and user recipe values, substitute parameters
  let recipePrompt = '';
  if (messages.length === 0 && recipe?.prompt) {
    recipePrompt = session?.user_recipe_values
      ? substituteParameters(recipe.prompt, session.user_recipe_values)
      : recipe.prompt;
  }

  const routeDraft = location.state as { draftOnly?: boolean; initialMessage?: UserInput } | null;
  const routeTargetsSession = Boolean(routeDraft?.draftOnly &&
    new URLSearchParams(location.search).get('resumeSessionId') === sessionId);
  const { delivery: draftDelivery, onDelivered: onRouteDraftDelivered } = useRouteDraftDelivery(
    routeTargetsSession ? routeDraft?.initialMessage?.msg : undefined
  );
  // Keep the Hub's first bubble visible until the session echoes it. Never feed
  // this preview to history, the submission hook or the progress estimator.
  const creatingChat = isActiveSession && !hasHistory && !readonlyHistory && !noAutoSubmit &&
    !workspaceReconfirmation && !promptError && !recipe && !routeDraft?.draftOnly &&
    !session?.message_count && location.pathname === '/codepro/pair' &&
    new URLSearchParams(location.search).get('resumeSessionId') === sessionId &&
    (initialMessage || promptActivity);
  const previewInput = creatingChat ? routeDraft?.initialMessage : undefined;
  const preview = useMemo(() => previewInput && (previewInput.msg.trim() || previewInput.images.length)
    ? createUserMessage(previewInput.msg, previewInput.images, previewInput.presentation) : undefined, [previewInput]);
  const initialPrompt = routeTargetsSession ? '' :
    noAutoSubmit && messages.length === 0 && resolvedInitialMessage?.msg
      ? resolvedInitialMessage.msg
      : recipePrompt;

  if (sessionLoadError) {
    return (
      <div className="h-full flex flex-col min-h-0">
        <MainPanelLayout
          backgroundColor={'bg-background-primary'}
          removeTopPadding={true}
          {...customMainLayoutProps}
        >
          {renderHeader && renderHeader()}
          <div className="flex flex-col flex-1 min-h-0 relative">
            <div className="flex-1 flex items-center justify-center">
              <div className="flex flex-col items-center justify-center p-8">
                <div className="text-red-700 dark:text-red-300 bg-red-400/50 p-4 rounded-lg mb-4 max-w-md">
                  <h3 className="font-semibold mb-2">
                    {intl.formatMessage(i18n.failedToLoadSession)}
                  </h3>
                  <p className="text-sm">{sessionLoadError}</p>
                </div>
                <button
                  onClick={() => {
                    setView('chat');
                  }}
                  className="px-4 py-2 text-center cursor-pointer text-text-primary border border-border-primary hover:bg-background-secondary rounded-lg transition-all duration-150"
                >
                  {intl.formatMessage(i18n.goHome)}
                </button>
              </div>
            </div>
          </div>
        </MainPanelLayout>
      </div>
    );
  }

  return (
    <div
      className={`h-full flex flex-col min-h-0 ${conversationLayout ? 'codepro-conversation' : ''}`}
    >
      <MainPanelLayout
        backgroundColor={'bg-background-primary'}
        removeTopPadding={true}
        {...customMainLayoutProps}
      >
        {/* Custom header */}
        {renderHeader && renderHeader()}
        {conversationLayout && !renderHeader && (
          <header className="shell-chat-header flex h-12 shrink-0 items-center gap-3 px-6 pr-16 pl-[var(--navigation-toolbar-inset,3.5rem)]">
            {isActiveSession && location.state?.conversationReference && (
              <button
                type="button"
                aria-label={selectNativeText(intl.locale, 'Back to previous chat', '返回原对话', '返回原對話')}
                className="grid size-7 shrink-0 place-items-center rounded-md text-text-secondary hover:bg-background-secondary hover:text-text-primary"
                onClick={() => navigate(-1)}
              >
                <ArrowLeft size={17} />
              </button>
            )}
            <h1
              className="min-w-0 flex-1 truncate text-base font-medium text-text-primary"
              title={session?.name}
            >
              {sessionTitle}
            </h1>
            <div
              ref={setSearchBarContainer}
              className="ml-auto min-w-0 w-[min(20rem,70%)] empty:hidden"
            />
            {isActiveSession && (
              <SessionProgress
                observedChildren={observedChildren}
                reading={progressReading}
                sessionId={sessionId}
                pendingProgress={pendingProgress}
                key={sessionId}
                stopping={!!cancelling}
              />
            )}
          </header>
        )}

        {workspaceReconfirmation && (
          <div className="mx-auto w-full max-w-2xl px-6">
            <CodeProWorkspaceReconfirmation
              request={workspaceReconfirmation}
              confirming={workspaceReconfirmationPending}
              onBusyChange={setWorkspaceInspecting}
              error={workspaceReconfirmationError}
              onConfirm={handleWorkspaceReconfirmation}
              onCancel={() => setView('chat')}
            />
          </div>
        )}

        {/* Chat container with sticky recipe header */}
        <div className="flex flex-col flex-1 min-h-0 relative">
          {/* Product watermark - top right */}
          {!conversationLayout && (
            <div className="absolute top-[14px] right-4 z-[60] flex flex-row items-center gap-1">
              <div className="no-drag flex flex-row items-center gap-1">
                <CodeBuddyMark className="size-5" />
                <span className="text-sm leading-none text-text-secondary -translate-y-px">
                  CodeBuddy
                </span>
              </div>
              <EnvironmentBadge className="translate-y-px" />
            </div>
          )}

          <ScrollArea
            ref={bindHistoryViewport}
            className={`flex-1 min-h-0 relative ${conversationLayout ? 'pr-1 pb-2 pt-1' : contentClassName}`}
            autoScroll={isActiveSession && !showHistoryLoading && !searchActive}
            onBottomChange={setAtLatest}
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            data-drop-zone="true"
            data-conversation-scroll=""
            data-more-below={!atLatest}
            paddingX={conversationLayout ? 0 : 6}
            paddingY={0}
          >
            {session?.global_conversation && chatState === ChatState.Idle && !showHistoryLoading &&
              !hasHistory && presentedHistory.length === 0 && (
                <article className={cn(conversationColumn, 'pt-5')}>
                  <MainConversationAuthor />
                  <div className="max-w-prose space-y-2 pl-9 text-sm leading-relaxed text-text-primary">
                    <h2 className="text-base font-medium">{intl.formatMessage(i18n.mainConversationHeading)}</h2>
                    <p>{intl.formatMessage(i18n.mainConversationHelp)}</p>
                    <p className="text-text-secondary">{intl.formatMessage(i18n.mainConversationExample)}</p>
                  </div>
                </article>
              )}
            {recipe && !readonlyHistory && (
              <div className={hasStartedUsingRecipe ? 'mb-6' : ''}>
                <RecipeActivities
                  append={(text: string) => handleSubmit({ msg: text, images: [] })}
                  activities={Array.isArray(recipe.activities) ? recipe.activities : null}
                  title={recipe.title}
                  parameterValues={session?.user_recipe_values || {}}
                />
              </div>
            )}

            {preview && (
              <div className={cn('codepro-chat-history', conversationColumn)}>
                <UserMessage message={preview} readOnly skipEntrance />
              </div>
            )}
            {review || messages.length > 0 || recipe || (refreshing && rows.length > 0) ? (
              <>
                <div
                  className={cn(
                    'codepro-chat-history',
                    conversationLayout && conversationColumn
                  )}
                  inert={refreshing || undefined}
                  aria-busy={refreshing || undefined}
                  onClick={openReference}
                >
                  <SearchView
                    active={isActiveSession}
                    onQueryActiveChange={handleSearchChange}
                    onHistoryPrepared={searchActive ? undefined : restoreSearchTail}
                    searchBarContainer={searchBarContainer}
                    showNavigation
                  >
                    <ProgressiveMessageList
                      active={isActiveSession}
                      // The activation snapshot is history, even if a run is still live.
                      // Resume ordered animation only for arrivals after the first commit.
                      skipReplay={showHistoryLoading || restoredReview}
                      review={review && planId ? { id: planId, plan: review.plan, ref: planRef } : undefined}
                      mainConversation={session?.global_conversation}
                      currentModel={sessionModel}
                      searchActive={searchActive}
                      messages={rows}
                      maxVisibleMessages={12}
                      navigationTarget={navigationTarget?.sessionId === sessionId ? navigationTarget : undefined}
                      onNavigationReady={revealTurn}
                      sessionType={session?.session_type}
                      workspaceRoot={session?.working_dir}
                      chat={historyChat}
                      activeRunId={activeRunId}
                      cancelling={cancelling}
                      toolCallNotifications={toolCallNotifications}
                      append={
                        readonlyHistory
                          ? undefined
                          : appendHistoryMessage
                      }
                      isUserMessage={isUserMessage}
                      isStreamingMessage={chatState !== ChatState.Idle}
                      planRunning={
                        !acpRecovering &&
                        (chatState === ChatState.Thinking || chatState === ChatState.Streaming)
                      }
                      activeToolCallIds={activeToolCallIds}
                      thinkingActivity={thinkingActivity}
                      onHistoryRendered={handleHistoryRendered}
                      messageEditingDisabled={
                        readonlyHistory ||
                        acpRecovering ||
                        queueProcessingBlocked ||
                        chatState !== ChatState.Idle ||
                        Boolean(activeRunId)
                      }
                      onMessageUpdate={readonlyHistory ? undefined : onMessageUpdate}
                      submitElicitationResponse={
                        readonlyHistory ? undefined : submitElicitationResponse
                      }
                      resubmitMessage={readonlyHistory ? undefined : handleSubmit}
                      resumeAfterWorkspace={readonlyHistory ? undefined : resumeAfterWorkspace}
                    />
                  </SearchView>
                </div>

                <div className={conversationLayout ? 'block h-4' : 'block h-8'} />
              </>
            ) : null}
          </ScrollArea>

          <ConversationTimeline active={isActiveSession && !showHistoryLoading}
            key={sessionId} messages={presentedHistory} scrollRef={scrollRef} onNavigate={navigateToTurn}
          />
          {showHistoryLoading && !preview && <ConversationLoading key={`loading:${sessionId}`} refreshing={refreshing} />}

          {!atLatest && !showHistoryLoading && (
            <button
              type="button"
              aria-label={intl.formatMessage(i18n.latest)}
              title={intl.formatMessage(i18n.latest)}
              className="absolute bottom-4 left-1/2 z-30 flex size-[34px] -translate-x-1/2 items-center justify-center rounded-full border border-border-primary bg-background-primary text-text-primary shadow-sm hover:bg-background-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
              onClick={() => { setNavigationTarget(undefined); scrollRef.current?.scrollToBottom(); }}
            >
              <ArrowDown
                className="size-[17px] translate-x-[0.5px]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>
          )}
          {atLatest &&
            !conversationLayout &&
            !review &&
            !showHistoryLoading &&
            !readonlyHistory &&
            !acpRecovering &&
            !cancelling &&
            (chatState === ChatState.Thinking ||
              chatState === ChatState.Streaming ||
              chatState === ChatState.Compacting ||
              chatState === ChatState.RestartingAgent) && (
              <div
                data-testid="chat-running-indicator"
                aria-hidden="true"
                className="absolute bottom-4 left-1/2 z-30 flex size-10 -translate-x-1/2 items-center justify-center gap-1 rounded-full border border-border-primary bg-background-primary text-text-secondary shadow-sm pointer-events-none"
              >
                <span className="chat-running-dot" />
                <span className="chat-running-dot" />
                <span className="chat-running-dot" />
              </div>
            )}

          {!showHistoryLoading &&
            chatState !== ChatState.Idle &&
            showFloatingProgress &&
            !conversationLayout && (
              <div className="absolute bottom-1 left-4 right-4 z-20 pointer-events-none">
                <LoadingGoose
                  chatState={chatState}
                  compactionLifecycle={compactionLifecycle}
                  {...loadingIndicatorPresentation}
                />
              </div>
            )}
        </div>

        <div className={conversationLayout ? cn(conversationFrame, 'px-2') : undefined}>
          {acpRecovering && (
            <div role="status" className="mx-4 mb-2 text-sm text-text-secondary">
              {intl.formatMessage(i18n.reconnecting)}
            </div>
          )}

          {conversationLayout ? (
            <div data-chat-activity-bar className="codepro-chat-activity-bar mx-4">
              {!review && !acpRecovering &&
              !showHistoryLoading &&
              !cancelling &&
              !(promptActivity && !loadingHistory && !readonlyHistory && workStatus.advice) &&
              chatState !== ChatState.Idle && (
                <div className={cn('min-w-0', workStatus.source === 'question' &&
                  elicitationPresentation.requests.some(
                    (request) => request.data.actionType === 'elicitation' && !request.data.continued
                  ) && 'sr-only')}>
                  <LoadingGoose
                    key={sessionId}
                    chatState={chatState}
                    compactionLifecycle={compactionLifecycle}
                    message={workStatus.message}
                    hint={workStatus.hint}
                    announcement={workStatus.announcement}
                    assistantName="CodePro"
                    workStatusSource={workStatus.displaySource}
                  />

                </div>
              )}
              {!readonlyHistory && !loadingHistory && !showHistoryLoading &&
                !workspaceReconfirmation && !acpRecovering && !cancelling && (
                  <RunningSubagents sessionId={sessionId} />
                )}
            </div>
          ) : location.pathname.startsWith('/codepro') && (
                <CodeProStepSummary sessionId={sessionId} />
              )}

          {promptError && (
            <PromptErrorBanner
              message={promptError}
              dismissLabel={intl.formatMessage(i18n.dismissPromptError)}
              onDismiss={clearPromptError}
            />
          )}

          {conversationLayout && !readonlyHistory && !review && (
            <CodeProPlanDock
              key={`plan:${sessionId}`}
              sessionId={sessionId}
              activeRunId={activeRunId}
              messages={messages}
              running={
                !acpRecovering &&
                (chatState === ChatState.Thinking || chatState === ChatState.Streaming)
              }
            />
          )}

          {!readonlyHistory && !review && !showHistoryLoading && (
            <ElicitationDock
              key={`elicitation:${sessionId}`}
              requests={elicitationPresentation.requests}
              onSubmit={submitElicitationResponse}
            />
          )}

          {readonlyHistory ? (
            <div role="status" className="mx-4 mb-4 text-sm text-text-secondary">
              {intl.formatMessage(i18n.readonlyHistory)}
            </div>
          ) : (
            <>
            {!review && promptActivity && !acpRecovering && !loadingHistory && (
              <RunAdviceCard
                key={sessionId}
                advice={workStatus.advice}
                statusMessage={workStatus.message}
                attemptId={promptActivity.promptAttemptId}
                stopping={chooseModelAfterStop === sessionId || Boolean(cancelling)}
                onStopAndChoose={() => {
                  if (chooseModelAfterStop || cancelling) return;
                  setChooseModelAfterStop(sessionId);
                  stopStreaming();
                }}
              />
            )}
            <div
              hidden={!!workspaceReconfirmation && !loadingHistory}
              className="relative z-10 mx-4 mb-1"
            >
              <ChatInput
                reviewSlot={review && reviewRequest ? (
                  <ElicitationRequest
                    key={JSON.stringify([sessionId, reviewRequest.data.id])}
                    reviewOwner={reviewOwner}
                    isCancelledMessage={false}
                    isClicked={false}
                    actionRequiredContent={reviewRequest}
                    onSubmit={submitElicitationResponse}
                    onStopReview={stopStreaming}
                  />
                ) : undefined}
                externalModelOpenRequest={modelOpenRequest}
                onOpenPermissions={openPermissions}
                modelToolbarSlot={permissionControl}
                inputRef={chatInputRef}
                sessionId={sessionId}
                handleSubmit={chatInputSubmit}
                onSubmissionAccepted={handleUserSubmissionAccepted}
                chatState={loadingHistory ? ChatState.LoadingConversation : chatState}
                onStop={stopStreaming}
                stopping={Boolean(cancelling || (stoppedRequest && (activeRunId || queueProcessingBlocked)))}
                onContinue={stoppedRequest && chatState === ChatState.Idle && !activeRunId &&
                  !loadingHistory && !cancelling && !queueProcessingBlocked && !acpRecovering &&
                  !modeSaving && !workspaceReconfirmation
                  ? (onAccepted) => onMessageUpdate(stoppedRequest, '', 'resume_stopped', undefined, onAccepted) : undefined}
                globalConversation={session?.global_conversation}
                submissionDisabled={editingHistory}
                queueProcessingBlocked={
                  queueProcessingBlocked || acpRecovering || modeSaving || !!workspaceReconfirmation
                }
                queueBlockedReason={
                  modeSaving ? intl.formatMessage(i18n.changingPermissions) : undefined
                }
                commandHistory={commandHistory}
                initialValue={initialPrompt}
                draftDelivery={draftDelivery}
                onDraftDelivered={onRouteDraftDelivered}
                setView={navigateFromComposer}
                totalTokens={
                  tokenState.contextUsageKnown === false
                    ? (session?.usage?.total_tokens ?? undefined)
                    : tokenState.totalTokens
                }
                contextLimit={
                  tokenState.contextLimit ?? session?.model_config?.context_limit ?? undefined
                }
                requestBudget={tokenState.requestBudget}
                pressureThreshold={tokenState.pressureThreshold}
                contextUsageSource={tokenState.contextUsageSource}
                replayedContext={tokenState.replayedContext}
                sessionStats={tokenState.sessionStats}
                liveSpeed={tokenState.liveSpeed}
                lastSampledSpeed={tokenState.lastSampledSpeed}
                contextCapacitySource={tokenState.contextCapacitySource}
                droppedFiles={droppedFiles}
                onFilesProcessed={clearDroppedFiles}
                messages={messages}
                disableAnimation={disableAnimation}
                recipe={recipe}
                recipeAccepted={!hasNotAcceptedRecipe}
                initialPrompt={initialPrompt}
                sessionModel={sessionModel}
                sessionProvider={sessionProvider}
                sessionLoaded={sessionLoaded}
                workingDir={session?.working_dir}
                workspaceLabel={session?.working_dir && session.extension_data.workspaceOrigin === 'default'
                  ? workspaceLabel(session.working_dir, 'default', sessionTitle, session.agent_profile?.name)
                  : undefined}
                onWorkingDirChange={
                  location.pathname.startsWith('/codepro') ? undefined : handleWorkingDirChange
                }
                latestInference={latestInference}
                {...customChatInputProps}
              />
            </div>
            </>
          )}
        </div>
      </MainPanelLayout>

      {recipe && isActiveSession && session?.session_type !== 'scheduled' && (
        <RecipeWarningModal
          isOpen={!!hasNotAcceptedRecipe}
          onConfirm={() => handleRecipeAccept(true)}
          onCancel={() => handleRecipeAccept(false)}
          recipeDetails={{
            title: recipe.title,
            description: recipe.description,
            instructions: recipe.instructions || undefined,
          }}
          hasSecurityWarnings={hasRecipeSecurityWarnings}
        />
      )}
    </div>
  );
}
