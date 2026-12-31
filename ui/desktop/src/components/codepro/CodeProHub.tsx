import { captureHomeThinkingDraft, consumeThinkingDraft, stageThinkingEffort } from '../../acp/providers';
import { getNextChatAgent, getNextWorkspaceName } from '../../utils/nextChatAgent';
import { sessionThinkingDraftScope } from '../custom-agents/agentSelectionReceipt';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  createNextChatExtensionDraft,
  type NextChatExtensionDraft,
} from '../../utils/nextChatExtensions';
import { useLocation, useNavigate } from 'react-router-dom';
import { useRouteDraftDelivery } from '../../hooks/useRouteDraftDelivery';
import ChatInput from '../ChatInput';
import { Bot, ChartNoAxesCombined, CodeXml, FileText, Lightbulb, ListChecks, Users, X } from 'lucide-react';
import { agentMessages } from '../custom-agents/agentMessages';
import { teamMessages } from '../custom-agents/teamMessages';
import { TaskLogo } from './TaskLogo';
import './task-home.css';
import { DirSwitcher } from '../bottom_menu/DirSwitcher';
import { useConfig } from '../ConfigContext';
import { AppEvents } from '../../constants/events';
import { ChatState } from '../../types/chatState';
import { createUserMessage, type Message, type UserInput } from '../../types/message';
import UserMessage from '../UserMessage';
import type { MessageSubmissionLifecycle } from '../../hooks/useChatSessionTypes';
import { useNavigation } from '../../hooks/useNavigation';
import { defineMessages, useIntl } from '../../i18n';
import { isFilesystemRoot, type CodeProWorkspaceInspection } from '../../codepro/projectWorkspace';
import { inspectLaunchWorkspace, taskTitleHint } from '../../codepro/inspectLaunchWorkspace';
import { startCodeProSession } from '../../codepro/startCodeProSession';
import { CodeProRollbackError } from '../../codepro/failureSemantics';
import { createSession } from '../../sessions';
import type { MessageDescriptor } from 'react-intl';
import { recordCommonTaskSessionStarted } from '../../acp/capabilityUsage';
import { PermissionPicker, useInitialPermissionPreset } from '../SessionPermissionSummary';
import { getDraftRevision, readNewTaskDraft, updateNewTaskDraft, clearNewTaskDraft } from '../../utils/newTaskDraft';

type CodeProSetupMessageKey =
  | 'workspaceInspectionFailed'
  | 'rootContainerStartFailed'
  | 'leaseBackedStartFailed'
  | 'chooseProjectFolder'
  | 'directoryChooserFailed'
  | 'workspaceIdentityUnavailable'
  | 'workspacePermissionDenied';

const SAFE_CODEPRO_SETUP_DIAGNOSTICS: Record<string, CodeProSetupMessageKey> = {
  workspace_identity_unavailable: 'workspaceIdentityUnavailable',
  workspace_permission_denied: 'workspacePermissionDenied',
};

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function safeCodeProSetupError(
  reason: unknown,
  fallback: CodeProSetupMessageKey
): CodeProSetupMessageKey {
  const error = objectRecord(reason);
  if (!error) return fallback;
  const envelope = 'error' in error ? objectRecord(error.error) : error;
  const data = objectRecord(envelope?.data);
  const code = typeof data?.code === 'string' ? data.code : null;
  return code && Object.prototype.hasOwnProperty.call(SAFE_CODEPRO_SETUP_DIAGNOSTICS, code)
    ? SAFE_CODEPRO_SETUP_DIAGNOSTICS[code]
    : fallback;
}

export interface CodeProLaunchIntent {
  workingDir?: string;
  initialMessage?: UserInput;
  recipeDeeplink?: string;
  recipeId?: string;
  noAutoSubmit?: boolean;
  draftOnly?: boolean;
  creationKind?: 'agent' | 'team';
}

interface PendingCodeProStart {
  workspaceOrigin: 'default' | 'selected';
  intent: CodeProLaunchIntent;
  routeKey: string;
  draftRevision: number;
  nextChatAgent: ReturnType<typeof getNextChatAgent>;
  thinking: ReturnType<typeof captureHomeThinkingDraft>;
  candidates: CodeProWorkspaceInspection[];
}

const i18n = defineMessages({
  creatingChat: { id: 'codeProHub.creatingChat', defaultMessage: 'Creating chat' },
  welcomeTitle: { id: 'codeProHub.welcomeTitle', defaultMessage: 'What would you like to do today?' },
  playAnimation: { id: 'codeProHub.playAnimation', defaultMessage: 'Play a CodeBuddy animation' },
  reviewCode: { id: 'codeProHub.reviewCode', defaultMessage: 'Review code' },
  organizeDocs: { id: 'codeProHub.organizeDocs', defaultMessage: 'Organize documents' },
  makePlan: { id: 'codeProHub.makePlan', defaultMessage: 'Make a plan' },
  analyzeData: { id: 'codeProHub.analyzeData', defaultMessage: 'Analyze data' },
  reviewExample: { id: 'codeProHub.reviewExample', defaultMessage: 'Review the latest changes, flag potential issues and suggest fixes.' },
  docsExample: { id: 'codeProHub.docsExample', defaultMessage: 'Summarize this document and list the follow-up actions.' },
  planExample: { id: 'codeProHub.planExample', defaultMessage: 'Break this task into steps and define how to verify each one.' },
  dataExample: { id: 'codeProHub.dataExample', defaultMessage: 'Analyze this table and explain the largest changes.' },
  capabilities: { id: 'codeProHub.capabilities', defaultMessage: 'CodePro capabilities' },
  taskBreakdown: { id: 'codeProHub.taskBreakdown', defaultMessage: 'Automatic task breakdown' },
  modelCollaboration: {
    id: 'codeProHub.modelCollaboration',
    defaultMessage: 'Multi-model collaboration',
  },
  activityTrail: {
    id: 'codeProHub.activityTrail',
    defaultMessage: 'Edit in place with a complete activity trail',
  },
  workspaceInspectionFailed: {
    id: 'codeProHub.workspaceInspectionFailed',
    defaultMessage: 'Unable to inspect the project workspace.',
  },
  rootContainerStartFailed: {
    id: 'codeProHub.rootContainerStartFailed',
    defaultMessage: 'Unable to start CodePro with the root container.',
  },
  leaseBackedStartFailed: {
    id: 'codeProHub.leaseBackedStartFailed',
    defaultMessage: 'Unable to start CodePro in the selected workspace.',
  },
  chooseProjectFolder: {
    id: 'codeProHub.chooseProjectFolder',
    defaultMessage: 'Choose a project folder to continue',
  },
  directoryChooserFailed: {
    id: 'codeProHub.directoryChooserFailed',
    defaultMessage: 'Unable to choose a project folder. Try again.',
  },
  workspaceIdentityUnavailable: {
    id: 'codeProHub.workspaceIdentityUnavailable',
    defaultMessage:
      'The selected workspace could not be safely verified. Choose a supported local project folder and try again.',
  },
  workspacePermissionDenied: {
    id: 'codeProHub.workspacePermissionDenied',
    defaultMessage: 'Workspace access was denied. Check folder permissions and try again.',
  },
  retryWorkspaceSetup: {
    id: 'codeProHub.retryWorkspaceSetup',
    defaultMessage: 'Retry workspace setup',
  },
  goalPlaceholder: {
    id: 'codeProHub.goalPlaceholder',
    defaultMessage: 'Describe your task, / for commands, @ for files or conversations…',
  },
});

const setupMessages: Record<CodeProSetupMessageKey, MessageDescriptor> = {
  workspaceInspectionFailed: i18n.workspaceInspectionFailed,
  rootContainerStartFailed: i18n.rootContainerStartFailed,
  leaseBackedStartFailed: i18n.leaseBackedStartFailed,
  chooseProjectFolder: i18n.chooseProjectFolder,
  directoryChooserFailed: i18n.directoryChooserFailed,
  workspaceIdentityUnavailable: i18n.workspaceIdentityUnavailable,
  workspacePermissionDenied: i18n.workspacePermissionDenied,
};

const examples = [
  [CodeXml, i18n.reviewCode, i18n.reviewExample],
  [FileText, i18n.organizeDocs, i18n.docsExample],
  [ListChecks, i18n.makePlan, i18n.planExample],
  [ChartNoAxesCombined, i18n.analyzeData, i18n.dataExample],
] as const;

// A returning hub must not restore an in-flight submission as an editable
// draft. Mount its composer once the previous owner accepts or rejects it.
let homeSubmission: Promise<void> | undefined;

export function CodeProHub(props: { launchIntent?: CodeProLaunchIntent }) {
  const intl = useIntl();
  const [previous, setPrevious] = useState(() => homeSubmission);
  useEffect(() => {
    if (previous) void previous.then(() => setPrevious(undefined));
  }, [previous]);
  if (previous) return (
    <p role="status" className="chat-creation-shimmer m-auto text-sm">
      {intl.formatMessage(i18n.creatingChat)}
    </p>
  );
  return <TaskHome {...props} />;
}

function TaskHome({ launchIntent }: { launchIntent?: CodeProLaunchIntent }) {
  const intl = useIntl();
  const navigate = useNavigate();
  const location = useLocation();
  const currentRoute = useRef<string | null>(location.key);
  useLayoutEffect(() => {
    currentRoute.current = location.key;
    return () => { currentRoute.current = null; };
  }, [location.key]);
  const setView = useNavigation();
  const { extensionsList } = useConfig();
  const [initialPermissionPreset, setInitialPermissionPreset] = useInitialPermissionPreset();
  const [extensionDraft, setExtensionDraft] = useState<NextChatExtensionDraft>();
  const draftForMenu = extensionDraft ?? createNextChatExtensionDraft(extensionsList);
  const sessionExtensions = useMemo(
    () =>
      extensionDraft
        ? extensionsList.map((extension) => ({
            ...extension,
            enabled: extensionDraft.selectedNames.has(extension.name),
          }))
        : extensionsList,
    [extensionsList, extensionDraft]
  );
  // Keep an explicit folder choice separate from the host process directory and prior chats.
  // When absent, the host allocates a fresh workspace for this conversation.
  const [workingDir, setWorkingDir] = useState(
    () => launchIntent?.workingDir ?? readNewTaskDraft('codepro').workingDir ?? ''
  );
  const [permissionOpenRequest, setPermissionOpenRequest] = useState(0);
  const [rootContainer, setRootContainer] = useState<string | null>(null);
  useEffect(() => {
    updateNewTaskDraft('codepro', { workingDir: workingDir || rootContainer || '' });
  }, [workingDir, rootContainer]);
  const [isCreating, setIsCreating] = useState(false);
  const [isInspecting, setIsInspecting] = useState(false);
  const [setupError, setSetupError] = useState<CodeProSetupMessageKey | null>(null);
  const [draftMessage, setDraftMessage] = useState(launchIntent?.draftOnly ? '' : launchIntent?.initialMessage?.msg ?? '');
  const { delivery: routeDraftDelivery, onDelivered: onRouteDraftDelivered } = useRouteDraftDelivery(
    launchIntent?.draftOnly ? launchIntent.initialMessage?.msg : undefined
  );
  const [pendingMessage, setPendingMessage] = useState<Message>();
  useEffect(() => {
    setPendingMessage(undefined);
  }, [location.key]);
  const [retryIntent, setRetryIntent] = useState<CodeProLaunchIntent | null>(null);
  const [creationKind, setCreationKind] = useState(launchIntent?.draftOnly ? launchIntent.creationKind : undefined);
  const team = creationKind === 'team';
  const CreationIcon = team ? Users : Bot;
  const [composerBusy, setComposerBusy] = useState(true);
  const insertExample = useRef<((text: string) => void) | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const launchConsumedRef = useRef(false);
  const retryFromComposer = useRef(false);
  const inspectingRef = useRef(false);
  const submissionLifecycleRef = useRef<MessageSubmissionLifecycle | undefined>(undefined);

  const openSession = useCallback(
    (session: Awaited<ReturnType<typeof createSession>>, pending: PendingCodeProStart) => {
      const { intent, draftRevision, thinking } = pending;
      const recipePrompt = session.recipe?.prompt;
      const initialMessage =
        intent.initialMessage ??
        (recipePrompt?.trim() ? { msg: recipePrompt, images: [] } : undefined);
      // Move the home composer's unsent choice into this conversation only.
      const provider = session.provider_name, model = session.model_config?.model_name;
      if (initialMessage && provider && model) {
        const effort = thinking(provider, model);
        if (effort !== undefined) {
          const role = session.agent_profile;
          const source = role ? `${role.id}:${role.revision}` : 'default';
          stageThinkingEffort(provider, model, effort, sessionThinkingDraftScope(session.id, source));
          consumeThinkingDraft(provider, model, effort);
        }
      }
      const sameDraft = getDraftRevision('codepro') === draftRevision;
      submissionLifecycleRef.current?.onAccepted();
      if (sameDraft) clearNewTaskDraft('codepro');
      // A user can return home before the conversation route finishes rendering.
      // Do not leave that still-mounted composer locked in the creation state.
      setIsCreating(false);
      setDraftMessage('');
      // Keep the sent-message preview until navigation commits. React Router
      // can defer that render after the creation state has already settled.
      submissionLifecycleRef.current = undefined;
      window.dispatchEvent(new CustomEvent(AppEvents.SESSION_CREATED, { detail: { session } }));
      window.dispatchEvent(
        new CustomEvent(AppEvents.ADD_ACTIVE_SESSION, {
          detail: {
            sessionId: session.id,
            ...(initialMessage ? { initialMessage } : {}),
            ...(intent.noAutoSubmit !== undefined ? { noAutoSubmit: intent.noAutoSubmit } : {}),
            workspaceMode: 'codepro',
          },
        })
      );
      // Settings keeps the hub mounted with its old router location underneath.
      const foregroundKey = window.history.state?.key;
      if (currentRoute.current !== pending.routeKey || (foregroundKey && foregroundKey !== pending.routeKey)) {
        setPendingMessage(undefined);
        return;
      }
      navigate(`/codepro/pair?resumeSessionId=${encodeURIComponent(session.id)}`, {
        state: {
          ...(initialMessage ? { initialMessage } : {}),
          ...(intent.noAutoSubmit !== undefined ? { noAutoSubmit: intent.noAutoSubmit } : {}),
        },
      });
    },
    [navigate]
  );

  const handleWorkingDirChange = useCallback((directory: string) => {
    if (isFilesystemRoot(directory)) {
      setRootContainer(directory);
      setWorkingDir('');
      return;
    }
    setRootContainer(null);
    setWorkingDir(directory);
  }, []);

  // Complete an accepted send even if the hub unmounts during inspection.
  // Consume once, using the latest settings committed before leaving.
  const [pendingStart, setPendingStart] = useState(false);
  const staged = useRef<PendingCodeProStart | null>(null);
  const confirmRef = useRef<typeof handleWorkspaceConfirm | null>(null);
  const consumeStart = useCallback(() => {
    const pending = staged.current;
    if (!pending) return;
    staged.current = null;
    const candidate = pending.candidates.find((item) => item.source === 'selected') ?? pending.candidates[0];
    if (!candidate) {
      submissionLifecycleRef.current?.onRejectedBeforeAcceptance();
      submissionLifecycleRef.current = undefined;
      setPendingMessage(undefined);
      setRetryIntent(pending.intent);
      setSetupError('workspaceInspectionFailed');
      return;
    }
    void confirmRef.current?.(pending, candidate);
  }, []);
  useLayoutEffect(() => () => {
    if (submissionLifecycleRef.current) consumeStart();
  }, [consumeStart]);

  const inspectAndStage = useCallback(
    async (intent: CodeProLaunchIntent) => {
      if (isCreating || inspectingRef.current) return;
      inspectingRef.current = true;
      const routeKey = location.key;
      const draftRevision = getDraftRevision('codepro');
      const nextChatAgent = getNextChatAgent();
      const workspaceName = getNextWorkspaceName();
      const thinking = captureHomeThinkingDraft();
      const initialMessage = intent.initialMessage ?? { msg: '', images: [] };
      if (!intent.noAutoSubmit && (initialMessage.msg.trim() || initialMessage.images.length)) {
        const preview = createUserMessage(initialMessage.msg, initialMessage.images, initialMessage.presentation);
        setPendingMessage(preview);
      }
      // Keep the outgoing creation request out of the editable draft, including on failure.
      if (!creationKind) setDraftMessage(initialMessage.msg);
      setIsInspecting(true);
      setSetupError(null);
      setRetryIntent(null);
      try {
        if (!intent.noAutoSubmit && (initialMessage.msg.trim() || initialMessage.images.length) &&
            !await window.electron.requestNetworkAccess()) {
          submissionLifecycleRef.current?.onRejectedBeforeAcceptance();
          setPendingMessage(undefined);
          submissionLifecycleRef.current = undefined;
          return;
        }
        const explicitWorkingDir = workingDir || rootContainer;
        const title = !explicitWorkingDir && !intent.noAutoSubmit ? taskTitleHint(initialMessage.msg) : undefined;
        const candidates = await inspectLaunchWorkspace(explicitWorkingDir, title ?? workspaceName);
        // Only an explicit composer submission must finish after leaving
        // during inspection. Returning to a recipe starts its own inspection.
        if (!submissionLifecycleRef.current && currentRoute.current !== routeKey) return;
        staged.current = {
          routeKey,
          intent,
          draftRevision,
          nextChatAgent,
          thinking,
          candidates,
          workspaceOrigin: explicitWorkingDir ? 'selected' : 'default',
        };
        if (currentRoute.current === null) consumeStart();
        else setPendingStart(true);
      } catch (error) {
        submissionLifecycleRef.current?.onRejectedBeforeAcceptance();
        setPendingMessage(undefined);
        submissionLifecycleRef.current = undefined;
        setRetryIntent(intent);
        setSetupError(safeCodeProSetupError(error, 'workspaceInspectionFailed'));
        throw error;
      } finally {
        inspectingRef.current = false;
        setIsInspecting(false);
      }
    },
    [isCreating, rootContainer, workingDir, consumeStart, location.key, creationKind]
  );

  useEffect(() => {
    if (!launchIntent || launchConsumedRef.current) return;
    launchConsumedRef.current = true;
    // Draft-only entry points must not allocate a conversation before Send.
    if (launchIntent.draftOnly) return;
    void inspectAndStage(launchIntent).catch(() => {});
  }, [inspectAndStage, launchIntent]);

  const handleSubmit = async (input: UserInput, lifecycle?: MessageSubmissionLifecycle) => {
    const { msg, images } = input;
    if (
      isCreating ||
      inspectingRef.current ||
      pendingStart ||
      (!msg.trim() && images.length === 0)
    ) {
      lifecycle?.onRejectedBeforeAcceptance();
      return;
    }
    homeSubmission = new Promise<void>((resolve) => {
      const finish = () => {
        homeSubmission = undefined;
        resolve();
      };
      submissionLifecycleRef.current = {
        ...lifecycle,
        onAccepted() { finish(); lifecycle?.onAccepted(); },
        onRejectedBeforeAcceptance() { finish(); lifecycle?.onRejectedBeforeAcceptance(); },
      };
    });
    const initialMessage = creationKind && !input.goalRequest && !input.planMode
      ? { ...input, msg: intl.formatMessage(team ? agentMessages.teamRequest : agentMessages.agentRequest, { request: msg }) }
      : input;
    retryFromComposer.current = true;
    await inspectAndStage({ initialMessage });
  };

  const handleWorkspaceConfirm = useCallback(
    async (pending: PendingCodeProStart, candidate: CodeProWorkspaceInspection) => {
      if (isCreating) return;
      if (candidate.state === 'filesystem-root') {
        setIsCreating(true);
        setSetupError(null);
        try {
          const session = await createSession(candidate.normalizedPath, {
            nextChatAgent: pending.nextChatAgent,
            allExtensions: sessionExtensions,
            workspaceMode: 'codepro',
            initialPermissionPreset,
            workspaceBinding: 'root_container',
            workspaceOrigin: 'selected',
            rootContainerPath: candidate.normalizedPath,
            ...(pending.intent.recipeDeeplink
              ? { recipeDeeplink: pending.intent.recipeDeeplink }
              : {}),
            ...(pending.intent.recipeId ? { recipeId: pending.intent.recipeId } : {}),
          });
          if (pending.intent.recipeId) {
            void recordCommonTaskSessionStarted(pending.intent.recipeId, session.id);
          }
          openSession(session, pending);
        } catch (error) {
          submissionLifecycleRef.current?.onRejectedBeforeAcceptance();
          setPendingMessage(undefined);
          submissionLifecycleRef.current = undefined;
          setRetryIntent(pending.intent);
          setSetupError(safeCodeProSetupError(error, 'rootContainerStartFailed'));
          setIsCreating(false);
        }
        return;
      }
      setIsCreating(true);
      setSetupError(null);
      try {
        const { session } = await startCodeProSession({
          nextChatAgent: pending.nextChatAgent,
          initialPermissionPreset,
          workspaceOrigin: pending.workspaceOrigin,
          candidate,
          initialMessage: pending.intent.initialMessage ?? { msg: '', images: [] },
          allExtensions: sessionExtensions,
          recipeDeeplink: pending.intent.recipeDeeplink,
          recipeId: pending.intent.recipeId,
        });
        if (pending.intent.recipeId) {
          void recordCommonTaskSessionStarted(pending.intent.recipeId, session.id);
        }
        openSession(session, pending);
      } catch (error) {
        submissionLifecycleRef.current?.onRejectedBeforeAcceptance();
        setPendingMessage(undefined);
        submissionLifecycleRef.current = undefined;
        console.error(
          'CodePro workspace start failed',
          error,
          error instanceof CodeProRollbackError
            ? error.errors.map((cause) =>
                cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause)
              )
            : []
        );
        setRetryIntent(pending.intent);
        setSetupError(safeCodeProSetupError(error, 'leaseBackedStartFailed'));
        setIsCreating(false);
      }
    },
    [sessionExtensions, isCreating, openSession, initialPermissionPreset]
  );

  useLayoutEffect(() => {
    confirmRef.current = handleWorkspaceConfirm;
    if (pendingStart) {
      setPendingStart(false);
      consumeStart();
    }
  }, [handleWorkspaceConfirm, pendingStart, consumeStart]);

  const showPendingMessage = Boolean(pendingMessage);
  const inputBlocked = isInspecting || isCreating || pendingStart || showPendingMessage;

  return (
    <main
      className={`task-home flex h-full min-h-0 flex-col overflow-y-auto pb-4 sm:pb-6 ${showPendingMessage ? 'pt-[calc(46px+0.25rem)] pr-1' : 'px-4 pt-4 sm:px-6'}`}
      aria-label={showPendingMessage ? intl.formatMessage(i18n.welcomeTitle) : undefined}
      aria-labelledby={showPendingMessage ? undefined : "codepro-title"}
    >
      <div className={showPendingMessage
        ? 'chat-reading-frame mx-auto flex w-full max-w-[47rem] flex-1 flex-col'
        : 'm-auto flex w-full max-w-[710px] shrink-0 flex-col'}>
        {showPendingMessage && pendingMessage && (
          <div className="codepro-chat-history flex-1 px-6">
            <UserMessage message={pendingMessage} readOnly skipEntrance />
            <p role="status" className="mt-6 text-sm text-text-secondary">
              <span className="chat-creation-shimmer">{intl.formatMessage(i18n.creatingChat)}</span>
            </p>
          </div>
        )}
        {!showPendingMessage && (
          <div className="task-home-heading">
            <TaskLogo
              busy={composerBusy || inputBlocked || Boolean(setupError || routeDraftDelivery)}
              label={intl.formatMessage(i18n.playAnimation)}
            />
            <h1 id="codepro-title" className="font-semibold tracking-tight text-text-primary">
              {creationKind ? 'CodeBuddy' : intl.formatMessage(i18n.welcomeTitle)}
            </h1>
          </div>
        )}
        <fieldset
          onInputCapture={() => { retryFromComposer.current = true; }}
          disabled={inputBlocked}
          aria-busy={isInspecting || isCreating}
          className={showPendingMessage ? "min-w-0 px-2" : "min-w-0"}
          onDragOverCapture={(event) => {
            if (!inputBlocked) return;
            event.preventDefault();
            event.stopPropagation();
          }}
          onDropCapture={(event) => {
            if (!inputBlocked) return;
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          <div className="task-home-workspace">
            <DirSwitcher
              allowClear
              className=""
              sessionId={undefined}
              workingDir={workingDir || rootContainer || ''}
              onWorkingDirChange={handleWorkingDirChange}
            />
          </div>
          <ChatInput
            creationStatus={showPendingMessage ? intl.formatMessage(i18n.creatingChat) : undefined}
            submissionDisabled={inputBlocked}
            onOpenPermissions={() => setPermissionOpenRequest((value) => value + 1)}
            placeholder={intl.formatMessage(creationKind
              ? (team ? agentMessages.teamQuestion : agentMessages.agentQuestion)
              : i18n.goalPlaceholder)}
            creationSlot={creationKind && (
              <div className="ms-2 mb-1 inline-flex items-center gap-1.5 rounded-lg bg-background-secondary py-1 ps-2 pe-1 text-sm text-text-primary">
                <CreationIcon size={16} className="text-[var(--shell-accent)]" aria-hidden />
                {intl.formatMessage(team ? teamMessages.createTitle : agentMessages.createTitle)}
                <button
                  type="button"
                  className="grid size-6 place-items-center rounded-md text-text-secondary hover:bg-background-primary hover:text-text-primary"
                  aria-label={intl.formatMessage({ id: 'dialog.close', defaultMessage: 'Close' })}
                  onClick={() => {
                    setCreationKind(undefined);
                    if (location.state?.creationKind) {
                      navigate(location.pathname + location.search + location.hash, {
                        replace: true, state: { ...location.state, creationKind: undefined },
                      });
                    }
                    setRetryIntent(null);
                    setSetupError(null);
                    inputRef.current?.focus();
                  }}
                >
                  <X size={14} aria-hidden />
                </button>
              </div>
            )}
            modelToolbarSlot={
              <PermissionPicker
                openRequest={permissionOpenRequest}
                inline
                draft
                mode={initialPermissionPreset}
                onModeChange={setInitialPermissionPreset}
                workingDirectory={workingDir || rootContainer || ''}
              />
            }
            sessionId={null}
            handleSubmit={handleSubmit}
            nextChatExtensionDraft={draftForMenu}
            onNextChatExtensionDraftChange={setExtensionDraft}
            chatState={ChatState.Idle}
            onStop={() => {}}
            initialValue={draftMessage}
            draftDelivery={routeDraftDelivery}
            onDraftDelivered={onRouteDraftDelivered}
            newTaskDraftKey="codepro"
            setView={setView}
            totalTokens={0}
            accumulatedInputTokens={0}
            accumulatedOutputTokens={0}
            droppedFiles={[]}
            onFilesProcessed={() => {}}
            messages={[]}
            disableAnimation={false}
            onWorkingDirChange={handleWorkingDirChange}
            hideWorkingDirSwitcher
            workingDir={workingDir || rootContainer || ''}
            inputRef={inputRef}
            insertExampleRef={insertExample}
            onComposerBusyChange={setComposerBusy}
          />
        </fieldset>
        {!showPendingMessage && creationKind && (
          <div className="mt-2 ms-2 min-h-9">
            {!composerBusy && (
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-text-secondary hover:bg-background-secondary hover:text-text-primary"
                disabled={inputBlocked}
                onClick={() => insertExample.current?.(intl.formatMessage(
                  team ? agentMessages.teamExample : agentMessages.agentExample
                ))}
              >
                <Lightbulb size={15} aria-hidden />
                {intl.formatMessage(agentMessages.tryExample)}
              </button>
            )}
          </div>
        )}
        {!showPendingMessage && !creationKind && (
          <div className="task-examples">
            {examples.map(([Icon, label, example]) => (
              <button
                key={label.id}
                type="button"
                disabled={inputBlocked || Boolean(routeDraftDelivery)}
                onClick={() => insertExample.current?.(intl.formatMessage(example))}
              >
                <Icon size={16} aria-hidden="true" />
                {intl.formatMessage(label)}
              </button>
            ))}
          </div>
        )}
        {setupError && (
          <div className="px-4 pb-3 text-sm text-text-primary">
            <p role="alert">{intl.formatMessage(setupMessages[setupError])}</p>
            {retryIntent && (
              <button
                type="button"
                className="mt-2 rounded bg-background-primary px-3 py-2"
                disabled={isInspecting}
                onClick={() => {
                  // Submit the current draft through the ordinary attachment and command pipeline.
                  if (retryFromComposer.current) inputRef.current?.closest('form')?.requestSubmit();
                  else void inspectAndStage(retryIntent).catch(() => {});
                }}
              >
                {intl.formatMessage(i18n.retryWorkspaceSetup)}
              </button>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
