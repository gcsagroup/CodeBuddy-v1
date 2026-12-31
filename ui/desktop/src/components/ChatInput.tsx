import { VoiceInputStatus } from './VoiceInputStatus';
import { SPEECH_ENABLED } from '../updates';
import { SessionDraftBoundary } from './SessionDraftBoundary';
import { useHoldToTalk } from '../hooks/useHoldToTalk';
import { receiveMainConversationMessages } from '../pets/mainConversation';
import { droppedImageUrls, videoEvidenceContext, videoTimestamp } from '../utils/videoEvidence';
import { ComposerGoalBar } from './ComposerGoalBar';
import { ComposerPlanMode } from './ComposerPlanMode';
import {
  composerCommandFailure,
  composerMessages,
  isComposerControl,
  parseComposerCommand,
  parseComposerUiCommand,
  prepareComposerCommand,
} from './composerCommands';
import { getSessionGoal } from '../acp/goals';
import { acpExportSession } from '../acp/sessions';
import { GOAL_CHANGED, openGoalEditor } from '../workspace-panel/goalPanel';
import { AppEvents } from '../constants/events';
import {
  ATTACH_WORKSPACE_IMAGE,
  type WorkspaceImageAttachment,
} from '../workspace-panel/workspaceFilePanel';
import { getSessionExtensions, addSessionExtension } from '../acp/session-extensions';
import React, { useRef, useState, useEffect, useMemo, useCallback } from 'react';
import { ArrowUp, Lightbulb, LoaderCircle, Play, Plus, ScrollText, Target } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/Tooltip';
import { Button } from './ui/button';
import type { View, ViewOptions } from '../utils/navigationUtils';
import { ChatInputStopButton } from './ChatInputStopButton';
import { ImageLightbox } from './ImagePreview';
import { Close } from './icons';
import type { RequestBudget } from '../types/chat';
import { ChatState } from '../types/chatState';
import { LocalMessageStorage } from '../utils/localMessageStorage';
import { getDraftRevision, readNewTaskDraft, retainSessionDraft, updateNewTaskDraft, waitForDraftTextPersistence, type NewTaskDraftKey } from '../utils/newTaskDraft';
import { DirSwitcher } from './bottom_menu/DirSwitcher';
import ModelsBottomBar from './settings/models/bottom_bar/ModelsBottomBar';
import { ComposerStats } from './ComposerStats';
import { InlineEditor, editorSelection, setEditorCursor } from './InlineEditor';
import { ChatInputCard } from './ChatInputCard';
import type { TokenState } from '../types/chat';
import { useAlerts } from './alerts';
import { getContextAlertType, shouldShowContextAlert } from './contextWindowAlert';
import { useModelAndProvider } from './ModelAndProviderContext';
import { useAudioRecorder } from '../hooks/useAudioRecorder';
import { toastError } from '../toasts';
import MentionPopover, { DisplayItem, DisplayItemWithMatch } from './MentionPopover';
import type { InlineSkill } from '../types/message';
import { mentionPresentation, selectedFileHints } from './inlineMentions';
import { conversationMentions, splitConversationDraft, combineConversationDraft } from './conversationMention';
import { ContextWindowIndicator } from './bottom_menu/ContextWindowIndicator';
import { DroppedFile, useFileDrop } from '../hooks/useFileDrop';
import { Recipe } from '../recipe';
import { MessageQueue, QueuedMessage } from './MessageQueue';
import { getDesktopOwnership } from '../desktopOwnership';
import { createUserMessage, type Message } from '../types/message';
import { acpChatSessionActions } from '../acp/chatSessionStore';
import { getInitialWorkingDir } from '../utils/workingDir';
import { trackFileAttached, trackVoiceDictation } from '../utils/analytics';
import { getNavigationShortcutText } from '../utils/keyboardShortcuts';
import { UserInput, ImageData } from '../types/message';
import type { MessageSubmissionLifecycle } from '../hooks/useChatSessionTypes';
import {
  acceptSubmittedDraft,
  createSubmittedDraftState,
  rejectSubmittedDraft,
} from './chatInputSubmissionLifecycle';
import { compressImageDataUrl } from '../utils/conversionUtils';
import { useModelCapacity } from '../hooks/useModelCapacity';
import { defineMessages, useIntl } from '../i18n';
import TurndownService from 'turndown';
import type { NextChatExtensionDraft } from '../utils/nextChatExtensions';
import { AgentSelector } from './custom-agents/AgentSelector';
import { useInputQueue } from '../hooks/useInputQueue';
import { useFollowUpMode, type FollowUpMode } from '../hooks/useFollowUpMode';
import { followUpMessages } from './followUpMessages';
import { isLargeText, useCompactTextInput } from './pastedText';
import { PastedTextPreview } from './PastedTextPreview';
import { ComposerAttachmentTray } from './ComposerAttachmentTray';

const turndown = new TurndownService({
  headingStyle: 'atx',
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
});

turndown.addRule('complexLinks', {
  filter: (node) => {
    return (
      node.nodeName === 'A' && !!node.getAttribute('href') && /\n/.test(node.textContent || '')
    );
  },
  replacement: (content, node) => {
    const el = node as HTMLElement;
    const href = el.getAttribute('href')!;
    const label = content.replace(/\n+/g, ' ').trim();
    return `[${label}](${href})`;
  },
});

interface PastedImage {
  id: string;
  dataUrl: string;
  isLoading: boolean;
  error?: string;
}

const MAX_IMAGES_PER_MESSAGE = 8;

// Manual compact trigger message - must match backend constant
const MANUAL_COMPACT_TRIGGER = '/compact';

const i18n = defineMessages({
  addAction: { id: 'chatInput.addAction', defaultMessage: 'Add attachments or features' },
  savingQueued: { id: 'chatInput.savingQueued', defaultMessage: 'Saving queued message…' },
  retryDelivery: { id: 'chatInput.retryDelivery', defaultMessage: 'Check status and retry if needed' },
  mainSaveFailed: { id: 'chatInput.mainSaveFailed', defaultMessage: 'Could not save the main chat message. Refresh the queue to check its status.' },
  referenceLimit: {
    id: 'chatInput.referenceLimit',
    defaultMessage:
      'You can reference up to 3 conversations in one message. Remove a reference before adding another.',
  },
  dictationError: {
    id: 'chatInput.dictationError',
    defaultMessage: 'Dictation Error',
  },
  removeImage: {
    id: 'chatInput.removeImage',
    defaultMessage: 'Remove image',
  },
  removeFile: {
    id: 'chatInput.removeFile',
    defaultMessage: 'Remove file',
  },
  unknownType: {
    id: 'chatInput.unknownType',
    defaultMessage: 'Unknown type',
  },
  contextWindow: {
    id: 'chatInput.contextWindow',
    defaultMessage: 'Context window',
  },
  waitingForImages: {
    id: 'chatInput.waitingForImages',
    defaultMessage: 'Waiting for images to save...',
  },
  processingDroppedFiles: {
    id: 'chatInput.processingDroppedFiles',
    defaultMessage: 'Processing dropped files...',
  },
  recording: {
    id: 'chatInput.recording',
    defaultMessage: 'Recording...',
  },
  transcribing: {
    id: 'chatInput.transcribing',
    defaultMessage: 'Transcribing...',
  },
  restartingSession: {
    id: 'chatInput.restartingSession',
    defaultMessage: 'Restarting session...',
  },
  typeMessage: {
    id: 'chatInput.typeMessage',
    defaultMessage: 'Type a message to send',
  },
  send: {
    id: 'chatInput.send',
    defaultMessage: 'Send',
  },
  queueMessage: {
    id: 'chatInput.queueMessage',
    defaultMessage: 'Queue message',
  },
  waitingForCancellation: {
    id: 'messageQueue.waitingForCancellation',
    defaultMessage: 'Stopping the current turn. Waiting for it to finish before sending the selected messages.',
  },
  waitingForPreviousPrompt: {
    id: 'messageQueue.waitingForPreviousPrompt',
    defaultMessage:
      'Waiting for the previous request to finish. Your queued message has not been sent.',
  },
  failedToReadImage: {
    id: 'chatInput.failedToReadImage',
    defaultMessage: 'Failed to read image file',
  },
  imageLimit: {
    id: 'chatInput.imageLimit',
    defaultMessage: 'This message already has {current} images; you are adding {incoming}, but the limit is {count}. This batch was not added or sent. Existing attachments and generated files are kept. Choose fewer images or send separate batches, explaining each batch’s purpose.',
  },
  viewEditRecipe: {
    id: 'chatInput.viewEditRecipe',
    defaultMessage: 'View/Edit Recipe',
  },
  listening: {
    id: 'chatInput.listening',
    defaultMessage: 'Listening',
  },
  attachFile: {
    id: 'chatInput.attachFile',
    defaultMessage: 'Attach file',
  },
  dictationNotConfigured: {
    id: 'chatInput.dictationNotConfigured',
    defaultMessage: 'Dictation not configured (Settings)',
  },
  voiceDictation: {
    id: 'chatInput.voiceDictation',
    defaultMessage: 'Voice dictation',
  },
  voiceDictationHint: {
    id: 'chatInput.voiceDictationHint',
    defaultMessage: 'Voice dictation • Say "submit" to send',
  },
  stop: {
    id: 'chatInput.stop',
    defaultMessage: 'Stop',
  },
  continueTask: { id: 'chatInput.continueTask', defaultMessage: 'Continue task' },
  pastedImage: {
    id: 'chatInput.pastedImage',
    defaultMessage: 'Pasted image {id}',
  },
});

interface ChatInputProps {
  creationStatus?: string;
  submissionDisabled?: boolean;
  onOpenPermissions?: () => void;
  reviewSlot?: React.ReactNode;
  modelToolbarSlot?: React.ReactNode;
  creationSlot?: React.ReactNode;
  insertExampleRef?: React.Ref<(text: string) => void>;
  onComposerBusyChange?: (busy: boolean) => void;
  placeholder?: string;
  sessionId: string | null;
  handleSubmit: (input: UserInput, lifecycle?: MessageSubmissionLifecycle) => Promise<void> | void;
  onSubmissionAccepted?: () => void;
  chatState: ChatState;
  onStop?: () => void;
  onContinue?: (onAccepted?: () => void) => void | Promise<void>;
  stopping?: boolean;
  queueProcessingBlocked?: boolean;
  queueBlockedReason?: string;
  commandHistory?: string[] | (() => string[]);
  initialValue?: string;
  draftDelivery?: { id: string; text: string; skill?: InlineSkill; seed?: string; mode?: 'append' | 'seed-if-empty' };
  onDraftDelivered?: (id: string) => void;
  newTaskDraftKey?: NewTaskDraftKey;
  droppedFiles?: DroppedFile[];
  onFilesProcessed?: () => void;
  setView: (view: View, options?: ViewOptions) => void;
  totalTokens?: number;
  contextLimit?: number;
  pressureThreshold?: number;
  requestBudget?: RequestBudget;
  replayedContext?: boolean;
  contextUsageSource?: 'provider_actual' | 'local_estimate' | 'streaming_estimate';
  sessionStats?: TokenState['sessionStats'];
  liveSpeed?: TokenState['liveSpeed'];
  lastSampledSpeed?: TokenState['lastSampledSpeed'];
  contextCapacitySource?: 'service' | 'catalog' | 'configured' | 'fallback';
  accumulatedInputTokens?: number;
  accumulatedOutputTokens?: number;
  accumulatedCost?: number | null;
  messages?: Message[];
  disableAnimation?: boolean;
  recipe?: Recipe | null;
  recipeId?: string | null;
  recipeAccepted?: boolean;
  initialPrompt?: string;
  append?: (message: Message) => void;
  onWorkingDirChange?: (newDir: string) => Promise<void> | void;
  hideWorkingDirSwitcher?: boolean;
  inputRef?: React.RefObject<HTMLElement | null>;
  sessionModel?: string | null;
  externalModelOpenRequest?: number;
  sessionProvider?: string | null;
  sessionLoaded?: boolean;
  workingDir?: string | null;
  workspaceLabel?: string;
  globalConversation?: boolean;
  latestInference?: Message['metadata']['inference'] | null;
  nextChatExtensionDraft?: NextChatExtensionDraft;
  onNextChatExtensionDraftChange?: (draft: NextChatExtensionDraft) => void;
}

export function chatInputActionVisibility(isLoading: boolean, hasSubmittableContent: boolean) {
  return {
    showStop: isLoading && !hasSubmittableContent,
    showSend: !isLoading || hasSubmittableContent,
  };
}

export function shouldShowWorkingDirectorySwitcher(canChangeWorkingDirectory: boolean): boolean {
  return canChangeWorkingDirectory;
}

// Keep the selectors independent of keystrokes and transcript updates.
const AgentControl = React.memo(AgentSelector);
const ModelControl = React.memo(ModelsBottomBar);

// Only the usage strip subscribes to the streaming transcript and counters.
type Usage = Pick<ChatInputProps,
  'totalTokens' | 'contextLimit' | 'pressureThreshold' | 'requestBudget' | 'contextUsageSource' | 'replayedContext' |
  'sessionStats' | 'liveSpeed' | 'lastSampledSpeed' | 'contextCapacitySource'> & { hasMessages?: boolean };
const UsageContext = React.createContext<Usage>({});
const Composer = React.memo(ChatInputContent);

export default function ChatInput({
  totalTokens, contextLimit, pressureThreshold, requestBudget, contextUsageSource, replayedContext,
    sessionStats, liveSpeed, lastSampledSpeed, contextCapacitySource, messages,
  ...props
}: ChatInputProps) {
  const loadingHistory = props.chatState === ChatState.LoadingConversation;
  const hasMessages = !!messages?.length;
  const usage = React.useMemo(() => ({ totalTokens, contextLimit, pressureThreshold, requestBudget, contextUsageSource, replayedContext,
    sessionStats, liveSpeed, lastSampledSpeed, contextCapacitySource, hasMessages }),
    [totalTokens, contextLimit, pressureThreshold, requestBudget, contextUsageSource, replayedContext,
      sessionStats, liveSpeed, lastSampledSpeed, contextCapacitySource, hasMessages]);
  // The queue poll may trail the native user bubble when switching chats.
  let deliveredId: string | undefined;
  if (messages) {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role === 'user' && m.metadata.userVisible && !m.metadata.steer && !m.metadata.pendingDelivery) {
        deliveredId = m.id ?? undefined;
        break;
      }
    }
  }
  const draftKey = props.sessionId && !props.newTaskDraftKey && typeof window.electron?.newTaskDraft === 'function'
    ? `session:${props.sessionId}` as const : undefined;
  return (
    <UsageContext.Provider value={usage}>
      {props.reviewSlot}
      {draftKey ? (
        <SessionDraftBoundary key={draftKey} draftKey={draftKey} reviewing={!!props.reviewSlot}
          onStop={!loadingHistory && props.chatState !== ChatState.Idle ? props.onStop : undefined}>
          <Composer {...props} submissionDisabled={loadingHistory || props.submissionDisabled} deliveredId={deliveredId} hasMessages={hasMessages} newTaskDraftKey={draftKey} />
        </SessionDraftBoundary>
      ) : <Composer {...props} submissionDisabled={loadingHistory || props.submissionDisabled} deliveredId={deliveredId} hasMessages={hasMessages} />}
    </UsageContext.Provider>
  );
}

function ChatInputContent({
  creationStatus,
  submissionDisabled = false,
  onOpenPermissions,
  reviewSlot,
  modelToolbarSlot,
  creationSlot,
  insertExampleRef,
  onComposerBusyChange,
  placeholder,
  sessionId,
  handleSubmit,
  onSubmissionAccepted,
  chatState = ChatState.Idle,
  onStop,
  onContinue,
  stopping = false,
  queueProcessingBlocked = false,
  queueBlockedReason,
  commandHistory: historySource = [],
  initialValue = '',
  newTaskDraftKey,
  draftDelivery,
  onDraftDelivered,
  droppedFiles = [],
  onFilesProcessed,
  setView,
  hasMessages,
  deliveredId,
  disableAnimation = false,
  recipe: _recipe,
  recipeId: _recipeId,
  recipeAccepted,
  initialPrompt,
  append: _append,
  onWorkingDirChange,
  hideWorkingDirSwitcher = false,
  inputRef,
  sessionModel,
  externalModelOpenRequest = 0,
  sessionProvider,
  sessionLoaded,
  workingDir,
  workspaceLabel,
  globalConversation = false,
  latestInference,
  nextChatExtensionDraft,
  onNextChatExtensionDraftChange,
}: ChatInputProps & { hasMessages: boolean; deliveredId?: string | null }) {
  // A hydrated session draft, including an intentional empty text, owns the
  // composer. Recipe/default prompts only seed a previously unused composer.
  const [restoredSessionText] = useState(() => newTaskDraftKey?.startsWith('session:')
    ? readNewTaskDraft(newTaskDraftKey).text : undefined);
  const [startingValue] = useState(
    () => restoredSessionText ?? ((!draftDelivery && initialValue) || (newTaskDraftKey ? (readNewTaskDraft(newTaskDraftKey).text ?? '') : ''))
  );
  const [_value, setValue] = useState(startingValue);
  const [displayValue, setDisplayValue] = useState(startingValue);
  const [skills, setSkills] = useState<InlineSkill[]>(() =>
    (newTaskDraftKey ? readNewTaskDraft(newTaskDraftKey).inlineSkills ?? [] : [])
      .filter(skill => startingValue.includes(skill.token)));
  const [selectedFiles, setSelectedFiles] = useState(() => new Map(
    (newTaskDraftKey ? readNewTaskDraft(newTaskDraftKey).inlineFiles ?? [] : [])
      .filter(file => startingValue.includes(file.token))
      .map(file => [file.token, file.directory])
  ));
  const { body: commandBody, references: referenceText } = React.useMemo(() => splitConversationDraft(displayValue), [displayValue]);
  const draftText = combineConversationDraft(commandBody, referenceText);
  const newAgentTask = useCallback(() => setView('chat'), [setView]);
  const manageAgents = useCallback((create?: boolean) =>
    setView('custom-agents', {
      resumeSessionId: sessionId ?? undefined,
      ...(create ? { section: 'create' } : {}),
    }), [sessionId, setView]);

  const restoreDraft = useCallback((value: string) => {
    setDisplayValue(value);
  }, []);
  const compactText = useCompactTextInput(displayValue);
  const previousInitialValue = useRef(initialValue);
  const consumedDraftDelivery = useRef<string | undefined>(undefined);
  const [deliveredDraft, setDeliveredDraft] = useState<{ id: string; inserted: boolean }>();
  const guideExample = useRef<string | undefined>(undefined);
  const [attachmentPreview, setAttachmentPreview] = useState<{ src: string; title: string } | null>(
    null
  );
  useEffect(() => setAttachmentPreview(null), [sessionId]);
  const [pastedImages, setPastedImages] = useState<(PastedImage & { sourceSessionId?: string })[]>(
    () => (newTaskDraftKey ? (readNewTaskDraft(newTaskDraftKey).images ?? []) : [])
  );
  // Use shared file drop hook for ChatInput
  const {
    droppedFiles: localDroppedFiles,
    setDroppedFiles: setLocalDroppedFiles,
    handleDrop: handleLocalDrop,
    handleDragOver: handleLocalDragOver,
    addFiles: addLocalFiles,
  } = useFileDrop(newTaskDraftKey ? readNewTaskDraft(newTaskDraftKey).files : []);

  // Merge local dropped files with parent dropped files
  const allDroppedFiles = useMemo(
    () => [
      ...new Map([...localDroppedFiles, ...droppedFiles].map((file) => [file.id, file])).values(),
    ],
    [droppedFiles, localDroppedFiles]
  );
  const inCreationGuide = Boolean(creationSlot);
  const hasAttachments = inCreationGuide && Boolean(pastedImages.length || allDroppedFiles.length);
  useEffect(() => {
    if (!newTaskDraftKey) return;
    // A guide example stays local until the user edits it, attaches a file or sends it.
    if (guideExample.current !== undefined) {
      if (guideExample.current === displayValue && !hasAttachments) {
        if (!inCreationGuide) {
          guideExample.current = undefined;
          setDisplayValue('');
        }
        return;
      }
      guideExample.current = undefined;
    }
    const draft = readNewTaskDraft(newTaskDraftKey);
    const previous = draft.inlineFiles ?? [];
    const inlineFiles = selectedFileHints(displayValue, selectedFiles);
    const unchanged = previous.length === inlineFiles.length && previous.every((file, i) =>
      file.token === inlineFiles[i].token && file.directory === inlineFiles[i].directory);
    const previousSkills = draft.inlineSkills ?? [];
    const inlineSkills = skills.filter(skill => displayValue.includes(skill.token));
    const skillsChanged = previousSkills.length !== inlineSkills.length ||
      previousSkills.some((skill, i) => skill !== inlineSkills[i]);
    updateNewTaskDraft(newTaskDraftKey, {
      text: displayValue, ...(skillsChanged && { inlineSkills }), ...(!unchanged && { inlineFiles }),
    });
  }, [displayValue, newTaskDraftKey, selectedFiles, skills, inCreationGuide, hasAttachments]);
  const [isFilePickerOpen, setIsFilePickerOpen] = useState(false);
  const submitInFlightRef = useRef(false);
  const inputRevisionRef = useRef(0);
  const [pendingDraft, setPendingDraft] = useState<{
    sessionId: string | null;
    revision: number;
  }>();
  const isCurrentDraftSubmitted =
    pendingDraft?.sessionId === sessionId && pendingDraft?.revision === inputRevisionRef.current;

  // Derived state - chatState != Idle means we're in some form of loading state
  const isLoading = chatState !== ChatState.Idle;
  const turnActive = isLoading && chatState !== ChatState.LoadingConversation;
  const serverQueue = useInputQueue(sessionId ?? undefined);
  const followUpPreference = useFollowUpMode(), followUpMode = followUpPreference.mode;
  const mutateQueue = serverQueue.mutate;
  // Ctrl+Enter overrides the preference for one message. Use the message's
  // delivery mode even when a poll races with the end of the turn.
  const localPendingInputs = serverQueue.pendingInputs.filter(item => item.mode !== 'steer');
  const queueItems = serverQueue.snapshot.items.filter(item => item.mode !== 'steer' && item.id !== deliveredId &&
    !(item.deliveryTarget === 'next-step' && item.targetRunId === serverQueue.snapshot.activeRunId &&
      item.state !== 'uncertain'));
  const unknownGuide = serverQueue.snapshot.items.find(item => item.mode === 'steer' && item.state === 'uncertain');
  const queueOperationPending = serverQueue.busy || submissionDisabled;
  const mutateVisibleQueue: typeof mutateQueue = (...args) =>
    queueOperationPending ? Promise.resolve(false) : mutateQueue(...args);
  const queuedMessages: QueuedMessage[] = queueItems.map(item => ({
    ...item, delivery: item.state === 'pending' && item.deliveryTarget !== 'next-step' ? 'pending' : 'submitting',
    deliveryState: item.state, admitted: item.state === 'admitted',
  }));
  const visibleIds = new Set(queuedMessages.map(message => message.id));
  for (const item of localPendingInputs) if (item.id !== deliveredId && !visibleIds.has(item.id)) {
    queuedMessages.push({ id: item.id, content: item.content, timestamp: 0, images: [],
      attachmentCount: item.attachmentCount, localOnly: true, delivery: 'submitting' });
  }
  const queueSessionIdRef = useRef(sessionId);
  queueSessionIdRef.current = sessionId;
  const presentPendingStepMessages = (messages: QueuedMessage[]) => {
    if (!sessionId) return;
    for (const message of messages) {
      const bubble = createUserMessage(message.content, message.images, message.presentation);
      acpChatSessionActions.addPendingLocalSteerMessage(sessionId, {
        ...bubble, id: message.id,
        metadata: { ...bubble.metadata, agentVisible: false, steer: true, pendingDelivery: 'unconfirmed' },
      });
    }
    if (queueSessionIdRef.current === sessionId) onSubmissionAccepted?.();
  };
  const sendNowInFlightMessageIdsRef = useRef<Set<string>>(new Set());
  sendNowInFlightMessageIdsRef.current = new Set([...serverQueue.snapshot.items
    .filter(item => item.state === 'dispatching' || item.state === 'admitted').map(item => item.id), ...(serverQueue.snapshot.selection?.ids ?? [])]);
  const [composerMode, setComposerMode] = useState<'goal' | 'plan' | null>(null);
  const [modelOpenRequest, setModelOpenRequest] = useState(0);
  const [agentOpenRequest, setAgentOpenRequest] = useState(0);
  const [goalRefresh, setGoalRefresh] = useState(0);
  const [commandNotice, setCommandNotice] = useState<string | null>(null);
  const reviewing = Boolean(reviewSlot);
  useEffect(() => {
    if (reviewing) setCommandNotice(null);
  }, [reviewing]);
  const [attachmentNotice, setAttachmentNotice] = useState<{ text: string } | null>(null);
  useEffect(() => {
    if (!attachmentNotice) return;
    const timer = window.setTimeout(() => setAttachmentNotice(null), 12000);
    return () => window.clearTimeout(timer);
  }, [attachmentNotice]);
  const commandControlInFlight = useRef<symbol | null>(null);
  useEffect(() => {
    const changed = (event: Event) => {
      if ((event as CustomEvent<{ sessionId: string }>).detail?.sessionId === sessionId)
        setGoalRefresh((value) => value + 1);
    };
    window.addEventListener(GOAL_CHANGED, changed);
    return () => window.removeEventListener(GOAL_CHANGED, changed);
  }, [sessionId]);
  const dropdownRef: React.RefObject<HTMLDivElement> = useRef<HTMLDivElement>(
    null
  ) as React.RefObject<HTMLDivElement>;
  const intl = useIntl();
  const { currentModel: configModel, currentProvider: configProvider, getCurrentModelAndProvider } = useModelAndProvider();

  // Local override for when the user changes the model in the modal,
  // before the session object is re-fetched from the backend.
  const [modelOverride, setModelOverride] = useState<{ model: string; provider: string } | null>(
    null
  );
  const effectiveModel = modelOverride?.model ?? sessionModel ?? configModel;
  const effectiveProvider = modelOverride?.provider ?? sessionProvider ?? configProvider;

  // Clear override when the underlying data catches up (session props for
  // active chats, config defaults for Hub / no-session contexts).
  useEffect(() => {
    if (!modelOverride) return;
    const sessionCaughtUp =
      sessionModel === modelOverride.model && sessionProvider === modelOverride.provider;
    const configCaughtUp =
      !sessionId &&
      configModel === modelOverride.model &&
      configProvider === modelOverride.provider;
    if (sessionCaughtUp || configCaughtUp) {
      setModelOverride(null);
    }
  }, [sessionModel, sessionProvider, configModel, configProvider, sessionId, modelOverride]);

  const [workingDirOverride, setWorkingDirOverride] = useState<string | null>(null);
  const currentWorkingDir = workingDirOverride ?? workingDir ?? getInitialWorkingDir();

  // The composer width, not the window breakpoint, determines which controls fit.
  const bottomBarRef = useRef<HTMLDivElement>(null);
  const [isBottomBarNarrow, setIsBottomBarNarrow] = useState(false);
  useEffect(() => {
    const el = bottomBarRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0;
      setIsBottomBarNarrow(width < 620);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setWorkingDirOverride(null);
  }, [sessionId, workingDir]);

  const [mentionPopover, setMentionPopover] = useState<{
    isOpen: boolean;
    query: string;
    mentionStart: number;
    selectedIndex: number;
    isSlashCommand: boolean;
    addOnly?: boolean;
  }>({
    isOpen: false,
    query: '',
    mentionStart: -1,
    selectedIndex: 0,
    isSlashCommand: false,
  });
  const mentionPopoverRef = useRef<{
    getDisplayFiles: () => DisplayItemWithMatch[];
    selectFile: (index: number) => void;
  }>(null);

  // Audio recorder hook for voice dictation
  const {
    notice: voiceNotice,
    clearNotice: clearVoiceNotice,
    isStarting,
    startupStage,
    waveform,
    isRecording,
    isTranscribing,
    startRecording,
    stopRecording,
  } = useAudioRecorder({
    enabled: SPEECH_ENABLED,
    pushToTalk: true,
    scopeId: sessionId,
    onTranscription: (text) => {
      trackVoiceDictation('transcribed');

      const newValue = displayValue.trim() ? `${displayValue.trim()} ${text}` : text;
      setDisplayValue(newValue);
      setValue(newValue);
      textAreaRef.current?.focus();
    },
    onError: (message) => {
      const errorType = 'DictationError';
      trackVoiceDictation('error', undefined, errorType);
      toastError({
        title: intl.formatMessage(i18n.dictationError),
        msg: message,
      });
    },
  });
  const internalTextAreaRef = useRef<HTMLElement>(null);
  const textAreaRef = inputRef || internalTextAreaRef;
  const hasInlineReferences = skills.length > 0 || compactText.editorValue.includes('@[') || (selectedFiles.size > 0 && compactText.editorValue.includes('"'));
  const mentionCursor = useRef<number | null>(null);
  React.useLayoutEffect(() => {
    const editor = textAreaRef.current;
    if (mentionCursor.current === null || !editor) return;
    editor.focus();
    setEditorCursor(editor, mentionCursor.current - compactText.prefix.length);
    mentionCursor.current = null;
  }, [displayValue, compactText.prefix, textAreaRef]);
  const modePrefixRef = useRef<HTMLButtonElement>(null);
  const ModeIcon = composerMode === 'plan' ? Lightbulb : Target;
  React.useLayoutEffect(() => {
    const prefix = modePrefixRef.current;
    const editor = textAreaRef.current;
    if (!prefix || !editor) return;
    // Only the first line shares space with the localized command label.
    const measure = () => {
      editor.style.textIndent = prefix.getBoundingClientRect().width + 'px';
    };
    const follow = () => {
      prefix.style.transform = 'translateY(' + -editor.scrollTop + 'px)';
    };
    measure();
    follow();
    const observer = new ResizeObserver(measure);
    observer.observe(prefix);
    editor.addEventListener('scroll', follow);
    return () => {
      observer.disconnect();
      editor.removeEventListener('scroll', follow);
      editor.style.removeProperty('text-indent');
    };
  }, [composerMode, creationStatus, textAreaRef, hasInlineReferences]);
  React.useLayoutEffect(() => {
    // History can finish loading after the user has already opened a popover.
    if (!document.querySelector('[data-model-picker-list], .wp-float')) textAreaRef.current?.focus();
  }, [textAreaRef]);
  const { begin: beginVoiceHold } = useHoldToTalk(
    startRecording, stopRecording, SPEECH_ENABLED && !isTranscribing && !displayValue.trim() && !submissionDisabled, sessionId
  );
  const timeoutRefsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    // Route deliveries append to the owned draft; their legacy initial seed
    // must not replace that draft or clear its attachments as the route changes.
    if (draftDelivery || consumedDraftDelivery.current || restoredSessionText !== undefined) {
      previousInitialValue.current = initialValue; return;
    }
    if (newTaskDraftKey && previousInitialValue.current === initialValue) return;
    previousInitialValue.current = initialValue;
    setValue(initialValue);
    restoreDraft(initialValue);
    setPastedImages([]);
    setHistoryIndex(-1);
    setIsInGlobalHistory(false);
    setHasUserTyped(false);
  }, [initialValue, newTaskDraftKey, restoreDraft, draftDelivery, restoredSessionText]);

  useEffect(() => {
    if (!draftDelivery || consumedDraftDelivery.current === draftDelivery.id) return;
    consumedDraftDelivery.current = draftDelivery.id;
    const skill = draftDelivery.skill;
    const duplicate = skill && skills.some(item => item.name === skill.name && displayValue.includes(item.token));
    const inserted = !duplicate && (draftDelivery.mode !== 'seed-if-empty' || !draftText);
    if (inserted && skill) {
      setSkills(previous => [...previous.filter(item => item.name !== skill.name), skill]);
      mentionCursor.current = displayValue && displayValue !== draftDelivery.text
        ? displayValue.length + 1 + draftDelivery.text.length : draftDelivery.text.length;
    }
    if (inserted) {
      inputRevisionRef.current += 1;
      setDisplayValue((previous) => {
        const { text, seed } = draftDelivery;
        // Only replace the untouched template hint. Keep user edits and attachments.
        if (previous === text || (seed && previous === seed)) return text;
        return [previous, text].filter(Boolean).join('\n');
      });
    }
    setDeliveredDraft({ id: draftDelivery.id, inserted });
    textAreaRef.current?.focus();
  }, [draftDelivery, textAreaRef, draftText, skills, displayValue]);

  useEffect(() => {
    if (!deliveredDraft || deliveredDraft.id !== draftDelivery?.id || !onDraftDelivered) return;
    // A skipped hint changed no text, so there is no new write to acknowledge.
    if (!deliveredDraft.inserted) {
      onDraftDelivered(deliveredDraft.id);
      return;
    }
    if (!newTaskDraftKey) return;
    let current = true;
    void waitForDraftTextPersistence(newTaskDraftKey).then(saved => {
      if (current && saved) onDraftDelivered(deliveredDraft.id);
    });
    return () => { current = false; };
  }, [deliveredDraft, draftDelivery?.id, draftText, newTaskDraftKey, onDraftDelivered]);

  useEffect(() => {
    if (!sessionId || sessionLoaded === false || chatState === ChatState.LoadingConversation)
      return;
    return receiveMainConversationMessages(sessionId, async (input) => {
      if (input.composerAction) {
        if (attachmentCountRef.current + input.images.length > MAX_IMAGES_PER_MESSAGE)
          throw new Error(attachmentIntlRef.current.formatMessage(i18n.imageLimit, {
            count: MAX_IMAGES_PER_MESSAGE, current: attachmentCountRef.current, incoming: input.images.length,
          }));
        // Reserve before publishing state: several cross-window deliveries can arrive in one render.
        attachmentCountRef.current += input.images.length;
        inputRevisionRef.current += 1;
        // Opening a picker is draft delivery, never a queued or submitted turn.
        if (input.msg)
          setDisplayValue((previous) => [previous, input.msg].filter(Boolean).join('\n'));
        setPastedImages((previous) => [
          ...previous,
          ...input.images.map((image) => ({
            id: globalThis.crypto.randomUUID(),
            dataUrl: `data:${image.mimeType};base64,${image.data}`,
            isLoading: false,
            sourceSessionId: sessionId,
          })),
        ]);
        if (input.composerAction === 'goal' || input.composerAction === 'plan')
          setComposerMode(input.composerAction);
        else if (input.composerAction === 'agent') setAgentOpenRequest((value) => value + 1);
        else
          setMentionPopover({
            isOpen: true,
            isSlashCommand: true,
            addOnly: true,
            query: '',
            mentionStart: 0,
            selectedIndex: 0,
          });
        textAreaRef.current?.focus();
        return;
      }
      const accepted = await mutateQueue({ action: 'enqueue', items: [{
        id: input.messageId ?? crypto.randomUUID(), content: input.msg, images: input.images,
        timestamp: Date.now(), desktopGeneration: getDesktopOwnership().generation ?? '',
      }] });
      if (!accepted) throw new Error(intl.formatMessage(i18n.mainSaveFailed));
    });
  }, [sessionId, sessionLoaded, chatState, mutateQueue, textAreaRef, intl]);

  // Handle recipe prompt updates
  useEffect(() => {
    // If recipe is accepted and we have an initial prompt, and no messages yet, and we haven't set it before
    if (!draftDelivery && !consumedDraftDelivery.current && restoredSessionText === undefined && recipeAccepted && initialPrompt && !hasMessages) {
      restoreDraft(initialPrompt);
      setValue(initialPrompt);
      setTimeout(() => {
        textAreaRef.current?.focus();
      }, 0);
    }
  }, [recipeAccepted, initialPrompt, hasMessages, textAreaRef, restoreDraft, draftDelivery, restoredSessionText]);

  const [isComposing, setIsComposing] = useState(false);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [savedInput, setSavedInput] = useState('');
  const [isInGlobalHistory, setIsInGlobalHistory] = useState(false);
  const [hasUserTyped, setHasUserTyped] = useState(false);

  const attachmentSessionRef = useRef(sessionId);
  attachmentSessionRef.current = sessionId;
  const attachmentIntlRef = useRef(intl);
  attachmentIntlRef.current = intl;
  useEffect(() => {
    setPastedImages((current) =>
      current.filter((image) => !image.sourceSessionId || image.sourceSessionId === sessionId)
    );
  }, [sessionId]);
  const attachmentCountRef = useRef(0);
  attachmentCountRef.current =
    pastedImages.length + allDroppedFiles.filter((file) => file.isImage).length;
  useEffect(() => {
    let disposed = false;
    const attach = (event: Event) => {
      const image = (event as CustomEvent<WorkspaceImageAttachment>).detail;
      if (!image || image.sessionId !== sessionId) return;
      if (attachmentCountRef.current >= MAX_IMAGES_PER_MESSAGE) {
        setAttachmentNotice({
          text: attachmentIntlRef.current.formatMessage(i18n.imageLimit, {
            count: MAX_IMAGES_PER_MESSAGE,
            current: attachmentCountRef.current, incoming: 1,
          }),
        });
        return;
      }
      attachmentCountRef.current += 1;
      inputRevisionRef.current += 1;
      const id = `workspace-image-${globalThis.crypto.randomUUID()}`;
      setPastedImages((current) => [
        ...current,
        { id, sourceSessionId: image.sessionId, dataUrl: image.dataUrl, isLoading: true },
      ]);
      // Use the same normalization as pasted/uploaded images; never submit automatically.
      void compressImageDataUrl(image.dataUrl, true)
        .then((dataUrl) => {
          if (disposed || attachmentSessionRef.current !== image.sessionId) return;
          setPastedImages((current) =>
            current.map((item) => (item.id === id ? { ...item, dataUrl, isLoading: false } : item))
          );
        })
        .catch(() => {
          if (disposed || attachmentSessionRef.current !== image.sessionId) return;
          setPastedImages((current) =>
            current.map((item) =>
              item.id === id
                ? {
                    ...item,
                    isLoading: false,
                    error: attachmentIntlRef.current.formatMessage(i18n.failedToReadImage),
                  }
                : item
            )
          );
        });
      textAreaRef.current?.focus();
    };
    window.addEventListener(ATTACH_WORKSPACE_IMAGE, attach);
    return () => {
      disposed = true;
      window.removeEventListener(ATTACH_WORKSPACE_IMAGE, attach);
    };
  }, [sessionId, textAreaRef]);

  useEffect(() => {
    if (newTaskDraftKey) updateNewTaskDraft(newTaskDraftKey, { images: pastedImages });
  }, [newTaskDraftKey, pastedImages]);
  useEffect(() => {
    if (newTaskDraftKey) updateNewTaskDraft(newTaskDraftKey, { files: allDroppedFiles });
  }, [newTaskDraftKey, allDroppedFiles]);

  const handleRemoveDroppedFile = (idToRemove: string) => {
    inputRevisionRef.current += 1;
    // Remove from local dropped files
    setLocalDroppedFiles((prev) => prev.filter((file) => file.id !== idToRemove));

    // If it's from parent, call the parent's callback
    if (onFilesProcessed && droppedFiles.some((file) => file.id === idToRemove)) {
      onFilesProcessed();
    }
  };

  const handleRemovePastedImage = (idToRemove: string) => {
    inputRevisionRef.current += 1;
    setPastedImages((currentImages) => currentImages.filter((img) => img.id !== idToRemove));
  };

  // Cleanup effect for component unmount - prevent memory leaks
  useEffect(() => {
    return () => {
      // Clear all tracked timeouts
      // eslint-disable-next-line react-hooks/exhaustive-deps
      const timeouts = timeoutRefsRef.current;
      timeouts.forEach((timeoutId) => {
        window.clearTimeout(timeoutId);
      });
      timeouts.clear();
    };
  }, []);

  const maxHeight = 10 * 24;

  // Immediate function to update actual value - no debounce for better responsiveness
  const updateValue = React.useCallback((value: string) => {
    setValue(value);
  }, []);

  const minTextareaHeight = insertExampleRef && !creationStatus ? 72 : 38;

  const handleChange = (text: string, cursor: number) => {
    const val = compactText.prefix + text;
    if (skills.some(skill => !val.includes(skill.token))) setSkills(skills.filter(skill => val.includes(skill.token)));
    if (selectedFiles.size && !val.includes('"')) setSelectedFiles(new Map());
    const cursorPosition = compactText.prefix.length + cursor;

    setDisplayValue(val);
    updateValue(val);
    inputRevisionRef.current += 1;
    setHasUserTyped(true);
    checkForMentionOrSlash(val, cursorPosition);
  };

  const checkForMentionOrSlash = (text: string, cursorPosition: number) => {
    const offset = compactText.prefix.length;
    const isSlashCommand = offset === 0 && text.startsWith('/');
    const beforeCursor = text.slice(offset, cursorPosition);
    const lastAtIndex = isSlashCommand ? 0 : beforeCursor.lastIndexOf('@');

    if (
      lastAtIndex === -1 ||
      (!isSlashCommand && /[a-zA-Z0-9._%+-]/.test(beforeCursor[lastAtIndex - 1] ?? ''))
    ) {
      // No @ found, close mention popover
      setMentionPopover((prev) => ({ ...prev, isOpen: false }));
      return;
    }

    // File and conversation names may contain spaces; slash commands still end at a space.
    const afterAt = beforeCursor.slice(lastAtIndex + 1);
    if (
      (isSlashCommand && afterAt.includes(' ')) ||
      afterAt.includes('\n') ||
      afterAt.startsWith('[')
    ) {
      setMentionPopover((prev) => ({ ...prev, isOpen: false }));
      return;
    }

    setMentionPopover((prev) => ({
      ...prev,
      isOpen: true,
      query: afterAt,
      mentionStart: offset + lastAtIndex,
      selectedIndex: 0, // Reset selection when query changes
      isSlashCommand,
      addOnly: false,
      // filteredFiles will be populated by the MentionPopover component
    }));
  };

  const convertImagesToImageData = useCallback((): ImageData[] => {
    const pastedImageData: ImageData[] = pastedImages
      .filter((img) => img.dataUrl && !img.error && !img.isLoading)
      .map((img) => {
        const matches = img.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
        if (matches) {
          return {
            data: matches[2],
            mimeType: matches[1],
          };
        }
        return null;
      })
      .filter((img): img is ImageData => img !== null);

    const droppedImageData: ImageData[] = allDroppedFiles
      .filter((file) => !file.error && !file.isLoading)
      .flatMap(droppedImageUrls)
      .map((dataUrl) => {
        const matches = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
        return matches ? { data: matches[2], mimeType: matches[1] } : null;
      })
      .filter((image): image is ImageData => image !== null);

    return [...pastedImageData, ...droppedImageData];
  }, [pastedImages, allDroppedFiles]);

  const appendDroppedFilePaths = useCallback(
    (text: string): string => {
      const droppedFilePaths = allDroppedFiles
        .filter((file) => !file.isImage && !file.error && !file.isLoading)
        .map(
          (file) =>
            (newTaskDraftKey
              ? readNewTaskDraft(newTaskDraftKey).files?.find((saved) => saved.id === file.id)?.path
              : undefined) ?? file.path
        );

      const evidence = videoEvidenceContext(
        allDroppedFiles,
        pastedImages.filter(
          (image) =>
            !image.error && !image.isLoading && /^data:[^;]+;base64,.+$/.test(image.dataUrl)
        ).length
      );
      if (droppedFilePaths.length > 0) {
        const pathsString = droppedFilePaths.join(' ');
        return (text ? `${text} ${pathsString}` : pathsString) + evidence;
      }
      return text;
    },
    [allDroppedFiles, newTaskDraftKey, pastedImages]
  );

  const clearInputState = useCallback(() => {
    if (newTaskDraftKey) updateNewTaskDraft(newTaskDraftKey, { text: '', images: [], files: [] });
    if (skills.length) setSkills([]);
    if (selectedFiles.size) setSelectedFiles(new Map());
    setComposerMode(null);
    setDisplayValue('');
    setValue('');
    setPastedImages([]);
    if (onFilesProcessed && droppedFiles.length > 0) {
      onFilesProcessed();
    }
    if (localDroppedFiles.length > 0) {
      setLocalDroppedFiles([]);
    }
  }, [
    selectedFiles,
    skills,
    droppedFiles.length,
    localDroppedFiles.length,
    onFilesProcessed,
    setLocalDroppedFiles,
    newTaskDraftKey,
  ]);

  const handlePaste = async (evt: React.ClipboardEvent<HTMLElement>) => {
    if (isRecording) return;

    const files = Array.from(evt.clipboardData.files || []);
    const imageFiles = files.filter((file) => file.type.startsWith('image/'));

    if (imageFiles.length === 0) {
      const plain = evt.clipboardData.getData('text/plain');
      if (isLargeText(plain)) {
        evt.preventDefault();
        const textarea = textAreaRef.current;
        const [start, end] = editorSelection(textarea).map(index => index + compactText.prefix.length);
        const next = displayValue.slice(0, start) + plain + displayValue.slice(end);
        // Intercept before HTML parsing and before Chromium lays out the paste.
        compactText.appendBlock(next);
        setDisplayValue(next);
        updateValue(next);
        inputRevisionRef.current += 1;
        setHasUserTyped(true);
        setMentionPopover((prev) => ({ ...prev, isOpen: false }));
        return;
      }
      const html = evt.clipboardData.getData('text/html');
      if (html && !isLargeText(html)) {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const hasLinks = doc.querySelectorAll('a[href]').length > 0;
        if (hasLinks) {
          const markdown = turndown.turndown(doc.body).trim();
          if (markdown) {
            evt.preventDefault();
            const textarea = textAreaRef.current;
            if (textarea) {
              const [start, end] = editorSelection(textarea).map(index => index + compactText.prefix.length);
              const newValue =
                displayValue.substring(0, start) + markdown + displayValue.substring(end);
              const cursorPos = start + markdown.length;
              setDisplayValue(newValue);
              updateValue(newValue);
              inputRevisionRef.current += 1;
              setHasUserTyped(true);
              checkForMentionOrSlash(newValue, cursorPos);
              requestAnimationFrame(() => {
                if (textAreaRef.current) setEditorCursor(textAreaRef.current, cursorPos - compactText.prefix.length);
              });
            }
          }
        }
      }
      return;
    }

    inputRevisionRef.current += 1;

    // Check if adding these images would exceed the limit
    if (attachmentCountRef.current + imageFiles.length > MAX_IMAGES_PER_MESSAGE) {
      // Show error message to user
      setPastedImages((prev) => [
        ...prev,
        {
          id: `error-${Date.now()}`,
          dataUrl: '',
          isLoading: false,
          error: intl.formatMessage(i18n.imageLimit, { count: MAX_IMAGES_PER_MESSAGE, current: attachmentCountRef.current, incoming: imageFiles.length }),
        },
      ]);

      // Remove the error message after 5 seconds with cleanup tracking
      const timeoutId = setTimeout(() => {
        setPastedImages((prev) => prev.filter((img) => !img.id.startsWith('error-')));
        timeoutRefsRef.current.delete(timeoutId);
      }, 12000);
      timeoutRefsRef.current.add(timeoutId);

      return;
    }

    evt.preventDefault();

    // Process each image file
    const newImages: PastedImage[] = [];

    for (const file of imageFiles) {
      const imageId = `img-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

      // Add the image with loading state
      newImages.push({
        id: imageId,
        dataUrl: '',
        isLoading: true,
      });

      // Process the image asynchronously
      const reader = new FileReader();
      reader.onload = async (e) => {
        const dataUrl = e.target?.result as string;
        if (dataUrl) {
          const compressedDataUrl = await compressImageDataUrl(dataUrl, true);
          setPastedImages((prev) =>
            prev.map((img) =>
              img.id === imageId ? { ...img, dataUrl: compressedDataUrl, isLoading: false } : img
            )
          );
        }
      };
      reader.onerror = () => {
        console.error('Failed to read image file:', file.name);
        setPastedImages((prev) =>
          prev.map((img) =>
            img.id === imageId
              ? { ...img, error: intl.formatMessage(i18n.failedToReadImage), isLoading: false }
              : img
          )
        );
      };
      reader.readAsDataURL(file);
    }

    // Add all new images to the existing list
    setPastedImages((prev) => [...prev, ...newImages]);
  };

  // Handlers for composition events, which are crucial for proper IME behavior
  const handleCompositionStart = () => {
    setIsComposing(true);
  };

  const handleCompositionEnd = () => {
    setIsComposing(false);
  };

  const handleHistoryNavigation = (evt: React.KeyboardEvent<HTMLElement>) => {
    const isUp = evt.key === 'ArrowUp';
    const isDown = evt.key === 'ArrowDown';

    // Only handle up/down keys with Cmd/Ctrl modifier
    if ((!isUp && !isDown) || !(evt.metaKey || evt.ctrlKey) || evt.altKey || evt.shiftKey) {
      return;
    }

    // Only prevent history navigation if the user has actively typed something
    // This allows history navigation when text is populated from history or other sources
    // but prevents it when the user is actively editing text
    if (hasUserTyped && displayValue.trim() !== '') {
      return;
    }

    evt.preventDefault();

    const commandHistory = typeof historySource === 'function' ? historySource() : historySource;
    // Get global history once to avoid multiple calls
    const globalHistory = LocalMessageStorage.getRecentMessages() || [];

    // Save current input if we're just starting to navigate history
    if (historyIndex === -1) {
      setSavedInput(displayValue || '');
      setIsInGlobalHistory(commandHistory.length === 0);
    }

    // Determine which history we're using
    const currentHistory = isInGlobalHistory ? globalHistory : commandHistory;
    let newIndex = historyIndex;
    let newValue = '';

    // Handle navigation
    if (isUp) {
      // Moving up through history
      if (newIndex < currentHistory.length - 1) {
        // Still have items in current history
        newIndex = historyIndex + 1;
        newValue = currentHistory[newIndex];
      } else if (!isInGlobalHistory && globalHistory.length > 0) {
        // Switch to global history
        setIsInGlobalHistory(true);
        newIndex = 0;
        newValue = globalHistory[newIndex];
      }
    } else {
      // Moving down through history
      if (newIndex > 0) {
        // Still have items in current history
        newIndex = historyIndex - 1;
        newValue = currentHistory[newIndex];
      } else if (isInGlobalHistory && commandHistory.length > 0) {
        // Switch to chat history
        setIsInGlobalHistory(false);
        newIndex = commandHistory.length - 1;
        newValue = commandHistory[newIndex];
      } else {
        // Return to original input
        newIndex = -1;
        newValue = savedInput;
      }
    }

    // Update display if we have a new value
    if (newIndex !== historyIndex) {
      setHistoryIndex(newIndex);
      if (newIndex === -1) {
        restoreDraft(savedInput || '');
        setValue(savedInput || '');
      } else {
        restoreDraft(newValue || '');
        setValue(newValue || '');
      }
      // Reset hasUserTyped when we populate from history
      setHasUserTyped(false);
    }
  };

  const isAnyImageLoading = pastedImages.some((img) => img.isLoading);
  const isAnyDroppedFileLoading = allDroppedFiles.some((file) => file.isLoading);
  const queueWhileBusy = (mode: FollowUpMode = followUpMode) => {
    if (isAnyImageLoading || isAnyDroppedFileLoading) return true;
    if (serverQueue.busy && !serverQueue.canEnqueue) return true;
    if (isCurrentDraftSubmitted) return false;
    // The queue poll can still name the previous turn after ACP released it.
    if ((!isLoading && !queueProcessingBlocked &&
        sendNowInFlightMessageIdsRef.current.size === 0 && !serverQueue.busy) || !hasSubmittableContent) return false;
    if (!followUpPreference.ready) return true;
    if (isLoading && mode === 'steer' && serverQueue.snapshot.activeRunId && serverQueue.snapshot.steering !== true) {
      setCommandNotice(intl.formatMessage(followUpMessages.unavailable));
      return true;
    }
    const newMessage: QueuedMessage = {
      queuedWhileBusy: true,
      id: Date.now().toString() + Math.random().toString(36).substr(2, 9),
      content: appendDroppedFilePaths(draftText.trim()),
      timestamp: Date.now(),
      desktopGeneration: getDesktopOwnership().generation ?? '',
      images: convertImagesToImageData(),
    };
    const revision = inputRevisionRef.current;
    // A late queue poll must not silently turn a guide into an ordinary queue item.
    const steer = mode === 'steer';
    setCommandNotice(null);
    const enqueue = (expectedRunId: string | null) => {
      if (queueSessionIdRef.current !== sessionId || inputRevisionRef.current !== revision) return;
      const presentation = mentionPresentation(newMessage.content, selectedFiles, skills);
      if (presentation) newMessage.presentation = presentation;
      void mutateQueue({ action: 'enqueue', items: [{ ...newMessage, ...(steer ? { mode: 'steer' } : {}) }],
        ...(steer ? { expectedRunId } : {}) }, undefined, () => {
        if (steer && sessionId) presentPendingStepMessages([newMessage]);
        if (queueSessionIdRef.current === sessionId && inputRevisionRef.current === revision) {
          inputRevisionRef.current += 1;
          clearInputState();
        }
      }, () => {
        if (steer && sessionId) acpChatSessionActions.rejectPendingLocalSteerMessage(sessionId, newMessage.id);
      });
    };
    if (steer && (!isLoading || !serverQueue.snapshot.activeRunId)) {
      // Leave the draft untouched when there is no longer a task to steer.
      if (isLoading) void serverQueue.refresh().then(next => {
        if (next?.activeRunId && next.steering) enqueue(next.activeRunId);
      }).catch(() => { /* Draft is still in the composer. */ });
    } else enqueue(serverQueue.snapshot.activeRunId);
    return true;
  };

  const canSubmit =
    !isLoading &&
    !queueProcessingBlocked &&
    (draftText.trim() ||
      pastedImages.some((img) => img.dataUrl && !img.error && !img.isLoading) ||
      allDroppedFiles.some((file) => !file.error && !file.isLoading));

  const performSubmit = useCallback(
    async (text?: string, preserveDraft = false) => {
      if (submissionDisabled) return;
      // Control commands must remain usable while the ordinary prompt awaits completion.
      const commandText =
        text ?? (composerMode ? `/${composerMode} ${commandBody.trim()}` : commandBody.trim());
      const uiCommand = parseComposerUiCommand(commandText);
      if (uiCommand) {
        const revision = inputRevisionRef.current;
        try {
          if (uiCommand === 'file') {
            if (isFilePickerOpen) return;
            fileInputRef.current?.click();
          } else if (uiCommand === 'agent') setAgentOpenRequest((value) => value + 1);
          else if (uiCommand === 'permission') {
            if (!onOpenPermissions) {
              setCommandNotice(intl.formatMessage(composerMessages.noSession));
              return;
            }
            onOpenPermissions();
          } else if (uiCommand === 'model') setModelOpenRequest((value) => value + 1);
          else {
            if (!sessionId) {
              setCommandNotice(intl.formatMessage(composerMessages.noSession));
              return;
            }
            const json = await acpExportSession(sessionId);
            const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
            const anchor = document.createElement('a');
            try {
              anchor.href = url;
              anchor.download = `conversation-${sessionId}.json`;
              document.body.appendChild(anchor);
              anchor.click();
            } finally {
              anchor.remove();
              URL.revokeObjectURL(url);
            }
            setCommandNotice(intl.formatMessage(composerMessages.exported));
          }
          if (!preserveDraft && inputRevisionRef.current === revision) {
            inputRevisionRef.current += 1;
            setDisplayValue('');
            setValue('');
            setComposerMode(null);
          }
        } catch {
          setCommandNotice(composerCommandFailure(intl));
        }
        return;
      }
      if (isComposerControl(commandText)) {
        if (commandControlInFlight.current) return;
        const operation = Symbol('composer-command');
        commandControlInFlight.current = operation;
        const revision = inputRevisionRef.current;
        const release = () => {
          if (commandControlInFlight.current === operation) commandControlInFlight.current = null;
        };
        const clearCommand = () => {
          // Status-bar actions must preserve the user's unrelated message draft.
          if (preserveDraft) return;
          if (revision !== inputRevisionRef.current) return;
          inputRevisionRef.current += 1;
          setComposerMode(null);
          setDisplayValue('');
          setValue('');
        };
        try {
          const result = await prepareComposerCommand(
            { msg: commandText, images: [] },
            sessionId,
            isLoading,
            intl
          );
          if (result.notice) setCommandNotice(result.notice);
          if (result.input) {
            setCommandNotice(null);
            await handleSubmit(result.input, {
              onAccepted: () => {
                setGoalRefresh((value) => value + 1);
                clearCommand();
                release();
                if (queueSessionIdRef.current === sessionId) onSubmissionAccepted?.();
              },
              onRejectedBeforeAcceptance: () => setCommandNotice(composerCommandFailure(intl)),
            });
          } else {
            setGoalRefresh((value) => value + 1);
            clearCommand();
          }
        } catch {
          setCommandNotice(composerCommandFailure(intl));
        } finally {
          release();
        }
        return;
      }
      const submittedAtMs = Date.now();
      if (submitInFlightRef.current || isAnyImageLoading || isAnyDroppedFileLoading) return;

      const imageData = convertImagesToImageData();
      const textToSend = appendDroppedFilePaths(combineConversationDraft(commandText, referenceText));

      if (textToSend || imageData.length > 0) {
        if (guideExample.current !== undefined && newTaskDraftKey) {
          guideExample.current = undefined;
          updateNewTaskDraft(newTaskDraftKey, { text: displayValue });
        }
        const submittedDraft = createSubmittedDraftState(
          displayValue,
          imageData,
          inputRevisionRef.current
        );
        const submittedPastedImages = [...pastedImages];
        const submittedLocalDroppedFiles = [...localDroppedFiles];
        const persistedRevision = newTaskDraftKey ? getDraftRevision(newTaskDraftKey) : undefined;
        const pending = { sessionId, revision: submittedDraft.revision };
        const clearPendingDraft = () =>
          setPendingDraft((current) => (current === pending ? undefined : current));
        let accepted = false;
        const lifecycle: MessageSubmissionLifecycle = {
          submittedAtMs,
          onAccepted: () => {
            if (accepted) return;
            accepted = true;
            clearPendingDraft();
            setGoalRefresh((value) => value + 1);
            if (draftText.trim()) {
              LocalMessageStorage.addMessage(draftText);
            } else {
              const droppedFilePaths = allDroppedFiles
                .filter((file) => !file.isImage && !file.error && !file.isLoading)
                .map((file) => file.path);
              if (droppedFilePaths.length > 0) {
                LocalMessageStorage.addMessage(droppedFilePaths.join(' '));
              }
            }
            if (acceptSubmittedDraft(submittedDraft, inputRevisionRef.current).shouldClear &&
              (!newTaskDraftKey || getDraftRevision(newTaskDraftKey) === persistedRevision)) {
              inputRevisionRef.current += 1;
              clearInputState();
              setHistoryIndex(-1);
              setSavedInput('');
              setIsInGlobalHistory(false);
              setHasUserTyped(false);
            }
            // An explicit send resumes this viewport; automatic queued delivery
            // and unrelated session events must leave the reader in control.
            if (queueSessionIdRef.current === sessionId) onSubmissionAccepted?.();
          },
          onRejectedBeforeAcceptance: () => {
            clearPendingDraft();
            const rejected = rejectSubmittedDraft(submittedDraft, inputRevisionRef.current);
            if (!rejected.shouldRestore) return;
            restoreDraft(rejected.text);
            setValue(rejected.text);
            setPastedImages(submittedPastedImages);
            setLocalDroppedFiles(submittedLocalDroppedFiles);
          },
        };
        submitInFlightRef.current = true;
        setPendingDraft(pending);
        const releaseDraft = retainSessionDraft(newTaskDraftKey);
        try {
          // The welcome screen can be dismissed before the defaults have loaded.
          if (!sessionId && newTaskDraftKey === 'codepro' && (!effectiveModel || !effectiveProvider)) {
            const defaults = await getCurrentModelAndProvider().catch(() => null);
            if (!defaults?.model || !defaults.provider) {
              setModelOpenRequest((value) => value + 1);
              return;
            }
          }
          const prepared = await prepareComposerCommand(
            { msg: textToSend, images: imageData },
            sessionId,
            isLoading,
            intl
          );
          if (prepared.notice) {
            setCommandNotice(prepared.notice);
            return;
          }
          setCommandNotice(null);
          if (prepared.input) {
            const hints = mentionPresentation(prepared.input.msg, selectedFiles, skills);
            await handleSubmit(
              {
                ...prepared.input,
                ...(hints && { presentation: { ...prepared.input.presentation, ...hints } }),
              },
              lifecycle
            );
          }
        } catch {
          lifecycle.onRejectedBeforeAcceptance();
          return;
        } finally {
          releaseDraft();
          submitInFlightRef.current = false;
          clearPendingDraft();
        }
      }
    },
    [
      submissionDisabled, composerMode, effectiveModel, effectiveProvider, getCurrentModelAndProvider,
      isFilePickerOpen,
      onOpenPermissions,
      sessionId,
      isLoading,
      intl,
      convertImagesToImageData,
      appendDroppedFilePaths,
      commandBody,
      referenceText,
      selectedFiles,
      skills,
      displayValue,
      draftText,
      newTaskDraftKey,
      restoreDraft,
      pastedImages,
      localDroppedFiles,
      allDroppedFiles,
      isAnyImageLoading,
      isAnyDroppedFileLoading,
      handleSubmit,
      clearInputState,
      onSubmissionAccepted,
      setLocalDroppedFiles,
    ]
  );

  const handleKeyDown = (evt: React.KeyboardEvent<HTMLElement>) => {
    if (SPEECH_ENABLED && evt.code === 'Space' && !evt.nativeEvent.isComposing && !evt.ctrlKey && !evt.altKey && !evt.metaKey && !displayValue.trim()) {
      evt.preventDefault();
      if (!evt.repeat) beginVoiceHold();
      return;
    }
    if (submissionDisabled && evt.key === 'Enter' && !evt.shiftKey && !evt.altKey && !isComposing && !evt.nativeEvent.isComposing) { evt.preventDefault(); return; }
    if (evt.key === 'Enter' && (isComposing || evt.nativeEvent.isComposing)) return;
    if (mentionPopover.isOpen && mentionPopoverRef.current) {
      if (evt.key === 'ArrowDown') {
        evt.preventDefault();
        const displayFiles = mentionPopoverRef.current.getDisplayFiles();
        const maxIndex = Math.max(0, displayFiles.length - 1);
        setMentionPopover((prev) => ({
          ...prev,
          selectedIndex: Math.min(prev.selectedIndex + 1, maxIndex),
        }));
        return;
      }
      if (evt.key === 'ArrowUp') {
        evt.preventDefault();
        setMentionPopover((prev) => ({
          ...prev,
          selectedIndex: Math.max(prev.selectedIndex - 1, 0),
        }));
        return;
      }
      if (evt.key === 'Enter' || (evt.key === 'Tab' && !evt.shiftKey)) {
        evt.preventDefault();
        mentionPopoverRef.current.selectFile(mentionPopover.selectedIndex);
        return;
      }
      if (evt.key === 'Escape') {
        evt.preventDefault();
        setMentionPopover((prev) => ({ ...prev, isOpen: false }));
        return;
      }
    }

    if (composerMode && !displayValue && evt.key === 'Backspace') {
      setComposerMode(null);
      return;
    }
    handleHistoryNavigation(evt);

    if (evt.key === 'Enter') {
      // should not trigger submit on Enter if it's composing (IME input in progress) or shift/alt(option) is pressed
      if (evt.shiftKey || isComposing) {
        // Allow line break for Shift+Enter, or during IME composition
        return;
      }

      if (evt.altKey) {
        evt.preventDefault();
        const input = evt.currentTarget;
        if (!(input instanceof HTMLTextAreaElement)) {
          document.execCommand('insertLineBreak');
          return;
        }
        input.setRangeText('\n', input.selectionStart, input.selectionEnd, 'end');
        // setRangeText doesn't emit input. Let React track the inserted newline
        // so deleting it immediately still triggers the controlled onChange.
        input.dispatchEvent(new globalThis.InputEvent('input', { bubbles: true, inputType: 'insertLineBreak' }));
        return;
      }

      evt.preventDefault();

      if (
        composerMode ||
        parseComposerCommand(commandBody) ||
        parseComposerUiCommand(commandBody)
      ) {
        void performSubmit();
        return;
      }
      const mode = evt.ctrlKey || evt.metaKey ? (followUpMode === 'steer' ? 'queue' : 'steer') : followUpMode;
      if (queueWhileBusy(mode)) {
        return;
      }

      if (canSubmit) {
        performSubmit();
      }
    }
  };

  const onFormSubmit = (e: React.FormEvent | React.MouseEvent) => {
    e.preventDefault();
    if (submissionDisabled) return;
    if (
      composerMode ||
      parseComposerCommand(commandBody) ||
      parseComposerUiCommand(commandBody)
    ) {
      void performSubmit();
      return;
    }
    if (queueWhileBusy()) return;
    const canSubmit =
      !isLoading &&
      !queueProcessingBlocked &&
      (draftText.trim() ||
        pastedImages.some((img) => img.dataUrl && !img.error && !img.isLoading) ||
        allDroppedFiles.some((file) => !file.error && !file.isLoading));
    if (canSubmit) {
      performSubmit();
    }
  };

  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picker = e.currentTarget;
    const files = Array.from(picker.files ?? []);
    if (!files.length) return;
    inputRevisionRef.current += 1;
    const incoming = files.filter((file) => file.type.startsWith('image/')).length;
    if (attachmentCountRef.current + incoming > MAX_IMAGES_PER_MESSAGE) {
      setAttachmentNotice({
        text: intl.formatMessage(i18n.imageLimit, { count: MAX_IMAGES_PER_MESSAGE, current: attachmentCountRef.current, incoming }),
      });
      picker.value = '';
      return;
    }
    setIsFilePickerOpen(true);
    try {
      files.forEach(() => trackFileAttached('file'));
      await addLocalFiles(files);
    } finally {
      picker.value = '';
      setIsFilePickerOpen(false);
      textAreaRef.current?.focus();
    }
  };

  const toolboxSelectionRef = useRef(false);
  const selectionSessionRef = useRef(sessionId);
  selectionSessionRef.current = sessionId;

  const handleMentionItemSelect = async (itemText: string, item?: DisplayItem) => {
    if (item?.itemType === 'File' || item?.itemType === 'Directory') {
      const token = itemText.trim();
      const folder = item.itemType === 'Directory';
      setSelectedFiles(previous => new Map(previous).set(token, folder));
    }
    const incoming = conversationMentions(itemText)[0];
    if (incoming) {
      const selected = new Set(
        conversationMentions(draftText).map((reference) => reference.uri)
      );
      if (!selected.has(incoming.uri) && selected.size >= 3) {
        setCommandNotice(intl.formatMessage(i18n.referenceLimit));
        setMentionPopover((previous) => ({ ...previous, isOpen: false }));
        return;
      }
      setCommandNotice(null);
      if (selected.has(incoming.uri)) itemText = '';
    }
    if (item?.toolboxItem) {
      if (toolboxSelectionRef.current) return;
      const selected = item.toolboxItem;
      const revision = inputRevisionRef.current;
      const selectedSession = sessionId;
      setMentionPopover((prev) => ({ ...prev, isOpen: false }));
      if (selected.kind === 'skill' && selected.status === 'disabled') {
        setCommandNotice(intl.formatMessage(composerMessages.disabledSkill));
        return;
      }
      toolboxSelectionRef.current = true;
      try {
        const extension = selected.extensionSource;
        if (extension && sessionId) {
          setCommandNotice(intl.formatMessage(composerMessages.loadingTool));
          const loaded = await getSessionExtensions(sessionId);
          if (!loaded.some((entry) => entry.name === extension.name)) {
            await addSessionExtension(sessionId, extension);
            window.dispatchEvent(new Event(AppEvents.SESSION_EXTENSIONS_LOADED));
          }
        } else if (extension && nextChatExtensionDraft && onNextChatExtensionDraftChange) {
          onNextChatExtensionDraftChange({
            selectedNames: new Set([...nextChatExtensionDraft.selectedNames, extension.name]),
          });
        } else if (extension) {
          throw new Error('No conversation extension selection is available');
        }
        // Do not overwrite typing or a different conversation while a server connects.
        if (
          selectionSessionRef.current !== selectedSession ||
          inputRevisionRef.current !== revision
        )
          return;
        itemText = intl.formatMessage(
          selected.kind === 'skill' ? composerMessages.useSkill : composerMessages.useTool,
          { name: selected.name }
        );
        if (selected.kind === 'skill') {
          const skill = { name: selected.name, label: item.name || selected.name, token: itemText.trim() };
          if (skills.some(existing => existing.name === skill.name && displayValue.includes(existing.token))) itemText = '';
          else setSkills(previous => [...previous.filter(existing => existing.name !== skill.name), skill]);
        }
        setCommandNotice(null);
      } catch {
        if (selectionSessionRef.current === selectedSession)
          setCommandNotice(intl.formatMessage(composerMessages.toolLoadFailed));
        return;
      } finally {
        toolboxSelectionRef.current = false;
      }
    }
    if (mentionPopover.isSlashCommand && parseComposerUiCommand(itemText)) {
      setMentionPopover((prev) => ({ ...prev, isOpen: false }));
      void performSubmit(itemText.trim(), mentionPopover.addOnly);
      return;
    }
    if (mentionPopover.isSlashCommand && ['/goal', '/plan'].includes(itemText.trim())) {
      if (itemText.trim() === '/goal' && sessionId) {
        setMentionPopover((prev) => ({ ...prev, isOpen: false }));
        const revision = inputRevisionRef.current;
        void getSessionGoal(sessionId)
          .then((goal) => {
            if (revision !== inputRevisionRef.current) return;
            if (goal && goal.phase !== 'complete') {
              openGoalEditor(sessionId);
              if (!mentionPopover.addOnly) {
                setDisplayValue('');
                setValue('');
              }
            } else {
              setComposerMode('goal');
              if (!mentionPopover.addOnly) {
                setDisplayValue('');
                setValue('');
              }
              textAreaRef.current?.focus();
            }
            inputRevisionRef.current += 1;
          })
          .catch(() => setCommandNotice(composerCommandFailure(intl)));
        return;
      }
      setComposerMode(itemText.trim() === '/goal' ? 'goal' : 'plan');
      if (!mentionPopover.addOnly) {
        setDisplayValue('');
        setValue('');
      }
      inputRevisionRef.current += 1;
      setCommandNotice(null);
      setMentionPopover((prev) => ({ ...prev, isOpen: false }));
      textAreaRef.current?.focus();
      return;
    }
    if (
      mentionPopover.isSlashCommand &&
      isComposerControl(itemText) &&
      !['/goal', '/plan'].includes(itemText.trim())
    ) {
      setMentionPopover((prev) => ({ ...prev, isOpen: false }));
      void performSubmit(itemText.trim());
      return;
    }
    // Replace the @ mention with the file path
    const beforeMention = displayValue.slice(0, mentionPopover.mentionStart);
    const afterMention = displayValue.slice(
      mentionPopover.mentionStart + (mentionPopover.addOnly ? 0 : 1 + mentionPopover.query.length)
    );
    const newValue = `${beforeMention}${itemText}${afterMention}`;

    inputRevisionRef.current += 1;
    mentionCursor.current = beforeMention.length + itemText.length;
    setDisplayValue(newValue);
    setValue(newValue);
    setMentionPopover((prev) => ({ ...prev, isOpen: false }));
    textAreaRef.current?.focus();
  };

  const hasSubmittableContent =
    draftText.trim() ||
    pastedImages.some((img) => img.dataUrl && !img.error && !img.isLoading) ||
    allDroppedFiles.some((file) => !file.error && !file.isLoading);
  const { failedGuideId, canRequeueRejected, takeRejectedGuide } = serverQueue;
  const draftOccupied = Boolean(draftText || pastedImages.length || allDroppedFiles.length ||
    isComposing || isRecording || isTranscribing || composerMode);
  const exampleBlocked = Boolean(isComposing || isRecording || isTranscribing || creationStatus ||
    submissionDisabled || isCurrentDraftSubmitted || isFilePickerOpen || attachmentPreview || mentionPopover.isOpen);
  const composerBusy = draftOccupied || exampleBlocked;
  useEffect(() => onComposerBusyChange?.(composerBusy), [composerBusy, onComposerBusyChange]);

  React.useImperativeHandle(insertExampleRef, () => (text: string) => {
    if (exampleBlocked || (creationSlot && draftOccupied)) return;
    if (creationSlot) guideExample.current = text;
    inputRevisionRef.current += 1;
    setHistoryIndex(-1);
    setHasUserTyped(true);
    setDisplayValue(previous =>
      previous === text || previous.endsWith('\n' + text) ? previous : [previous, text].filter(Boolean).join('\n')
    );
    textAreaRef.current?.focus();
  }, [exampleBlocked, creationSlot, draftOccupied, textAreaRef]);

  useEffect(() => {
    // Only a definite rejection returns to the composer. Never overwrite a
    // newer draft or resend a guide against a different run.
    if (!failedGuideId || !sessionId || !canRequeueRejected || draftOccupied) return;
    const item = takeRejectedGuide(failedGuideId);
    if (!item) return;
    acpChatSessionActions.rejectPendingLocalSteerMessage(sessionId, failedGuideId);
    inputRevisionRef.current += 1;
    setSkills(item.presentation?.inlineSkills ?? []);
    setSelectedFiles(new Map(item.presentation?.inlineFiles?.map(({ token, directory }) => [token, directory])));
    restoreDraft(item.content);
    setValue(item.content);
    setPastedImages(item.images.map(image => ({
      id: crypto.randomUUID(), sourceSessionId: sessionId, isLoading: false,
      dataUrl: `data:${image.mimeType};base64,${image.data}`,
    })));
  }, [failedGuideId, sessionId, canRequeueRejected, draftOccupied, takeRejectedGuide, restoreDraft]);
  const actionVisibility = chatInputActionVisibility(
    turnActive || (stopping && chatState !== ChatState.LoadingConversation),
    Boolean(hasSubmittableContent) && !isCurrentDraftSubmitted
  );
  const [resumingQueue, setResumingQueue] = useState(false);
  useEffect(() => { setResumingQueue(false); }, [sessionId]);
  const continueAction = !stopping && chatState === ChatState.Idle && !draftText.trim() &&
    !pastedImages.length && !allDroppedFiles.length && !isRecording && !isTranscribing
    && onContinue ? () => {
      if (serverQueue.editing) return;
      // The continuation must own the run before the queue can drain.
      const resume = serverQueue.prepareQueueResume();
      setResumingQueue(true);
      void Promise.resolve(onContinue(async () => {
        try { await resume(); } finally { setResumingQueue(false); }
      })).finally(() => setResumingQueue(false));
    } : undefined;
  const primaryActionDisabled = submissionDisabled || (!!continueAction && serverQueue.editing) || (serverQueue.busy && !serverQueue.canEnqueue) || !continueAction && (
    ((isLoading || queueProcessingBlocked) && !followUpPreference.ready && !isComposerControl(commandBody)) ||
    isCurrentDraftSubmitted ||
    !hasSubmittableContent ||
    isAnyImageLoading ||
    isAnyDroppedFileLoading ||
    isRecording ||
    isTranscribing ||
    chatState === ChatState.RestartingAgent
  );

  const getSubmitButtonTooltip = (): string => {
    if (chatState === ChatState.RestartingAgent) return intl.formatMessage(i18n.restartingSession);
    if (isComposerControl(commandBody)) return intl.formatMessage(i18n.send);
    if (isLoading || queueProcessingBlocked)
      return queueBlockedReason ?? intl.formatMessage(!followUpPreference.ready
        ? followUpPreference.error ? followUpMessages.loadFailed : followUpMessages.loading
        : followUpMode === 'steer' ? followUpMessages.steerSend : followUpMessages.queuedSend);
    if (isAnyImageLoading) return intl.formatMessage(i18n.waitingForImages);
    if (isAnyDroppedFileLoading) return intl.formatMessage(i18n.processingDroppedFiles);
    if (isRecording) return intl.formatMessage(i18n.recording);
    if (isTranscribing) return intl.formatMessage(i18n.transcribing);
    if (!hasSubmittableContent) return intl.formatMessage(i18n.typeMessage);
    return intl.formatMessage(i18n.send);
  };

  const handleStop = () => {
    // The server cancellation endpoint pauses the durable queue before aborting.
    if (onStop) onStop();
  };
  const sendQueued = (ids: string[]) => {
    if (serverQueue.editing || !ids.length) return;
    void mutateVisibleQueue({ action: 'next-step', ids,
      expectedRunId: serverQueue.snapshot.activeRunId,
      desktopGeneration: getDesktopOwnership().generation ?? '',
    }, undefined, () => presentPendingStepMessages(queueItems.filter(item => ids.includes(item.id))));
  };
  const prioritizeQueued = (id: string) => {
    if (queueOperationPending || serverQueue.editing) return;
    if (serverQueue.snapshot.activeRunId !== null) { sendQueued([id]); return; }
    const pendingIds = queueItems.filter(item => item.state === 'pending').map(item => item.id);
    if (!pendingIds.includes(id)) return;
    const paused = serverQueue.snapshot.paused;
    void (async () => {
      if (pendingIds[0] !== id && !await mutateQueue({ action: 'reorder', ids: [id, ...pendingIds.filter(key => key !== id)] })) return;
      if (paused) await mutateQueue({ action: 'resume' });
    })();
  };
  const queueFollowsTask = stopping || !!onContinue || resumingQueue;
  const messageQueue = queuedMessages.length > 0 && (
    <MessageQueue queuedMessages={queuedMessages}
      onResume={() => { if (!serverQueue.editing) void mutateVisibleQueue({ action: 'resume' }); }}
      onBeginEdit={id => mutateVisibleQueue({ action: 'begin-edit', id })}
      onRemoveMessage={id => { void mutateVisibleQueue({ action: 'remove', id }); }}
      onConfirmNotSent={id => { void mutateVisibleQueue({ action: 'resolve', id }); }}
      onSteerMessage={prioritizeQueued}
      onReorderMessages={items => { void mutateVisibleQueue({ action: 'reorder', ids: items.filter(item => item.delivery !== 'submitting').map(item => item.id) }); }}
      onEditMessage={(id, content) => mutateVisibleQueue({ action: 'edit', id, content })}
      onEditingChange={serverQueue.setEditing}
      sendingMessageIds={sendNowInFlightMessageIdsRef.current}
      operationPending={queueOperationPending}
      isPaused={serverQueue.snapshot.paused && !queueFollowsTask}
      isBusy={isLoading || queueProcessingBlocked}
      hasActiveRun={serverQueue.snapshot.activeRunId !== null}
      blockedReason={serverQueue.snapshot.selection ? intl.formatMessage(i18n.waitingForCancellation) : queueBlockedReason}
      className="mx-2 mb-1 overflow-hidden rounded-xl bg-background-secondary/60"
    />
  );

  const inputCard = (
    <ChatInputCard
      style={reviewSlot ? { display: 'none' } : undefined}
      className={`shell-composer @container/composer flex min-w-0 flex-col relative h-auto p-3 transition-colors ${
        disableAnimation ? '' : 'page-transition'
      } z-10`}
      data-drop-zone="true"
      data-image-session={sessionId ?? ''}
      onDropCapture={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.stopPropagation();
        const incoming = Array.from(event.dataTransfer.files).filter((file) => file.type.startsWith('image/')).length;
        if (attachmentCountRef.current + incoming > MAX_IMAGES_PER_MESSAGE) {
          event.preventDefault();
          setAttachmentNotice({ text: intl.formatMessage(i18n.imageLimit, {
            count: MAX_IMAGES_PER_MESSAGE, current: attachmentCountRef.current, incoming,
          }) });
          return;
        }
        void handleLocalDrop(event);
      }}
      onDragOver={handleLocalDragOver}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={handleFileInputChange}
        style={{ display: 'none' }}
        accept="*/*"
      />
      <ComposerGoalBar
        sessionId={sessionId}
        busy={isLoading}
        refreshKey={goalRefresh}
        onCommand={(command) => performSubmit(command, true)}
        onEdit={() => {
          if (sessionId) openGoalEditor(sessionId);
        }}
      />
      {/* Message Queue Display */}
      {!followUpPreference.ready && hasSubmittableContent && (isLoading || queueProcessingBlocked) && !isComposerControl(commandBody) && (
        <div role={followUpPreference.error ? 'alert' : 'status'} className="px-3 py-1 text-sm text-text-secondary">
          {intl.formatMessage(followUpPreference.error ? followUpMessages.loadFailed : followUpMessages.loading)}
          {followUpPreference.error && <Button variant="outline" size="sm" onClick={followUpPreference.reload}>{intl.formatMessage(followUpMessages.retry)}</Button>}
        </div>
      )}
      {serverQueue.editConflict && <div role="alert" className="px-3 py-1 text-sm">
        {intl.formatMessage({ id: 'messageQueue.editConflict', defaultMessage: 'This message changed elsewhere. Copy your draft, then cancel and reopen the message to edit the latest version.' })}
      </div>}
      {serverQueue.savingInput && !serverQueue.savingSteering && !serverQueue.error && <div role="status" className="px-3 py-1 text-sm text-text-secondary">{intl.formatMessage(i18n.savingQueued)}</div>}
      {failedGuideId && (!canRequeueRejected || draftOccupied) && (
        <Button type="button" variant="ghost" size="sm" className="self-start text-text-secondary"
          onClick={() => void (canRequeueRejected ? serverQueue.requeueRejected(true) : serverQueue.retry())}>
          {intl.formatMessage(canRequeueRejected ? followUpMessages.holdForEdit : followUpMessages.retry)}
        </Button>
      )}
      {unknownGuide && !serverQueue.snapshot.activeRunId && !serverQueue.error && (
        <button type="button" className="mx-3 flex min-w-0 items-center gap-2 text-sm text-text-secondary"
          disabled={queueOperationPending}
          onClick={() => void mutateVisibleQueue({ action: 'resolve', id: unknownGuide.id })}>
          <span className="truncate">{unknownGuide.content}</span>
          <span className="shrink-0">{intl.formatMessage({ id: 'messageQueue.checkAndRequeue', defaultMessage: 'Check sending status and requeue' })}</span>
        </button>
      )}
      {serverQueue.error && !failedGuideId && <div role="alert" className="flex flex-wrap items-center gap-2 p-3 text-sm">
        <span className="mr-auto">{serverQueue.error}</span>
        {serverQueue.canRequeueRejected
          ? <Button variant="outline" size="sm" onClick={() => { void serverQueue.requeueRejected(true); }}>
              {intl.formatMessage(followUpMessages.holdForEdit)}
            </Button>
          : <Button variant="outline" size="sm" onClick={() => { void serverQueue.retry(); }}>{intl.formatMessage(i18n.retryDelivery)}</Button>}
        {serverQueue.canRequeueRejected && <Button variant="outline" size="sm" onClick={() => { void serverQueue.requeueRejected(); }}>
          {intl.formatMessage(followUpMessages.requeue)}
        </Button>}
      </div>}
      {attachmentNotice && (
        <p
          role="status"
          className="mx-3 mb-2 rounded-lg bg-background-secondary px-3 py-2 text-xs text-text-secondary"
        >
          {attachmentNotice.text}
        </p>
      )}
      {commandNotice && (
        <div
          role="status"
          className="mx-3 mb-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-background-secondary px-3 py-2 text-xs leading-5 text-text-secondary"
        >
          {commandNotice}
        </div>
      )}
      {/* Input row with inline action buttons wrapped in form */}
      {/* All attachment types share a separate tray above the full-width editor. */}
      {attachmentPreview && (
        <ImageLightbox
          src={attachmentPreview.src}
          title={attachmentPreview.title}
          open
          onOpenChange={(open) => {
            if (!open) setAttachmentPreview(null);
          }}
        />
      )}
      {!creationStatus && (compactText.prefix || pastedImages.length > 0 || allDroppedFiles.length > 0) && (
        <ComposerAttachmentTray>
          {compactText.blocks.map((block) => (
            <div key={block.id} data-attachment-kind="text" className="max-w-full pb-1">
              <PastedTextPreview
                text={block.text}
                onRemove={() => {
                  const remaining = compactText.removeBlock(block.id);
                  setDisplayValue(remaining);
                  updateValue(remaining);
                  inputRevisionRef.current += 1;
                  setHasUserTyped(true);
                }}
              />
            </div>
          ))}

          {/* Render pasted images first */}
          {pastedImages.map((img) => (
            <div key={img.id} data-attachment-kind="image" className="relative group w-20 h-20">
              {img.dataUrl && (
                <button
                  type="button"
                  className="h-full w-full rounded focus-visible:outline focus-visible:outline-2"
                  onClick={() =>
                    setAttachmentPreview({
                      src: img.dataUrl,
                      title: intl.formatMessage(i18n.pastedImage, { id: img.id }),
                    })
                  }
                >
                  <img
                    src={img.dataUrl}
                    alt={intl.formatMessage(i18n.pastedImage, { id: img.id })}
                    className={`w-full h-full object-cover rounded border ${img.error ? 'border-red-500' : 'border-border-primary'}`}
                  />
                </button>
              )}
              {img.isLoading && (
                <div className="absolute inset-0 flex items-center justify-center bg-black bg-opacity-50 rounded">
                  <div className="animate-spin rounded-full h-6 w-6 border-t-2 border-b-2 border-white"></div>
                </div>
              )}
              {img.error && !img.isLoading && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black bg-opacity-75 rounded p-1 text-center">
                  <p className="text-red-400 text-[10px] leading-tight break-all">
                    {img.error.substring(0, 50)}
                  </p>
                </div>
              )}
              {!img.isLoading && (
                <Button
                  type="button"
                  shape="round"
                  onClick={() => handleRemovePastedImage(img.id)}
                  className="absolute -top-1 -right-1 z-10 bg-text-primary text-background-primary ring-2 ring-background-primary hover:bg-text-primary/85 hover:text-background-primary"
                  aria-label={intl.formatMessage(i18n.removeImage)}
                  variant="ghost"
                  size="xs"
                >
                  <Close />
                </Button>
              )}
            </div>
          ))}

          {/* Render dropped files after pasted images */}
          {allDroppedFiles.map((file) => (
            <div
              key={file.id}
              data-attachment-kind={file.isImage ? 'image' : file.isVideo ? 'video' : 'file'}
              className="relative group max-w-full"
            >
              {file.error && !file.isImage && (
                <p role="alert" className="text-xs text-red-500 max-w-[200px]">
                  {file.error}
                </p>
              )}
              {file.isImage ? (
                // Image preview
                <div className="w-20 h-20">
                  {file.dataUrl && (
                    <button
                      type="button"
                      className="h-full w-full rounded focus-visible:outline focus-visible:outline-2"
                      onClick={() => setAttachmentPreview({ src: file.dataUrl!, title: file.name })}
                    >
                      <img
                        src={file.dataUrl}
                        alt={file.name}
                        className={`w-full h-full object-cover rounded border ${file.error ? 'border-red-500' : 'border-border-primary'}`}
                      />
                    </button>
                  )}
                  {file.isLoading && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black bg-opacity-50 rounded">
                      <div className="animate-spin rounded-full h-6 w-6 border-t-2 border-b-2 border-white"></div>
                    </div>
                  )}
                  {file.error && !file.isLoading && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-black bg-opacity-75 rounded p-1 text-center">
                      <p className="text-red-400 text-[10px] leading-tight break-all">
                        {file.error.substring(0, 30)}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                // File box preview
                <div className="flex items-center gap-2 px-3 py-2 bg-bgSubtle border border-border-primary rounded-lg min-w-[120px] max-w-[200px]">
                  <div className="flex-shrink-0 w-8 h-8 bg-background-primary border border-border-primary rounded flex items-center justify-center text-xs font-mono text-text-secondary">
                    {file.name.split('.').pop()?.toUpperCase() || 'FILE'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-text-primary truncate" title={file.name}>
                      {file.name}
                    </p>
                    <p
                      className="text-xs text-text-secondary"
                      title={file.videoSample?.timestampsSeconds.map(videoTimestamp).join(', ')}
                    >
                      {file.isVideo && file.videoSample
                        ? intl.formatMessage(
                            {
                              id: 'chatInput.videoSampleScope',
                              defaultMessage: '{count} sampled frames · audio not analyzed',
                            },
                            { count: file.frameDataUrls?.length ?? 0 }
                          )
                        : file.type || intl.formatMessage(i18n.unknownType)}
                    </p>
                  </div>
                </div>
              )}
              {!file.isLoading && (
                <Button
                  type="button"
                  shape="round"
                  onClick={() => handleRemoveDroppedFile(file.id)}
                  className="absolute -top-1 -right-1 z-10 bg-text-primary text-background-primary ring-2 ring-background-primary hover:bg-text-primary/85 hover:text-background-primary"
                  aria-label={intl.formatMessage(i18n.removeFile)}
                  variant="ghost"
                  size="xs"
                >
                  <Close />
                </Button>
              )}
            </div>
          ))}
        </ComposerAttachmentTray>
      )}

      {/* Input row with inline action buttons wrapped in form */}
      <form
        onSubmit={onFormSubmit}
        data-testid="composer-input-row"
        className="relative w-full min-w-0"
      >
        {!creationStatus && creationSlot && !composerMode &&
          !parseComposerCommand(commandBody) && !parseComposerUiCommand(commandBody) && creationSlot}
        <div className="relative flex w-full min-w-0 items-start overflow-hidden">
          {composerMode && !creationStatus && (
            <button
              type="button"
              ref={modePrefixRef}
              className="absolute start-2 top-2 z-10 inline-flex items-center gap-1 pe-1.5 text-sm font-medium text-blue-500 hover:underline"
              title={intl.formatMessage(composerMessages.cancelMode)}
              aria-label={intl.formatMessage(composerMessages.cancelMode)}
              onClick={() => {
                setComposerMode(null);
                textAreaRef.current?.focus();
              }}
            >
              <ModeIcon aria-hidden="true" className="size-4 text-text-secondary" />
              {intl.formatMessage(
                composerMode === 'plan' ? composerMessages.plan : composerMessages.goalPrefix
              )}
            </button>
          )}
          <InlineEditor
            data-testid="chat-input"
            id="dynamic-textarea"
            placeholder={
              creationStatus ?? (isRecording
                ? ''
                : composerMode
                  ? intl.formatMessage(
                      composerMode === 'plan'
                        ? composerMessages.planPlaceholder
                        : composerMessages.goalPlaceholder
                    )
                  : (placeholder ?? intl.formatMessage(composerMessages.messagePlaceholder)))
            }
            title={getNavigationShortcutText(intl)}
            aria-label={placeholder}
            value={creationStatus ? '' : compactText.editorValue}
            onText={handleChange}
            onCompositionStart={handleCompositionStart}
            onCompositionEnd={handleCompositionEnd}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            editorRef={textAreaRef}
            files={selectedFiles}
            skills={skills}
            readOnly={isRecording || Boolean(creationStatus)}
            style={{
              // Shrinking the live editor to measure it clamps the chat's scroll position.
              fieldSizing: 'content',
              minHeight: `${minTextareaHeight}px`,
              maxHeight: `${maxHeight}px`,
              overflowY: 'auto',
              scrollbarWidth: 'none',
            }}
          />

        </div>
        {(isRecording || isStarting || isTranscribing || voiceNotice) && (
          <div className="px-2 pb-2">
            <VoiceInputStatus recording={isRecording} starting={isStarting} startupStage={startupStage} transcribing={isTranscribing} waveform={waveform}
              notice={voiceNotice} onDismiss={clearVoiceNotice} onRetry={() => { clearVoiceNotice(); textAreaRef.current?.focus(); }} />
          </div>
        )}
      </form>

      {/* Move complete control groups together instead of wrapping individual actions. */}
      <div
        ref={bottomBarRef}
        data-compact={isBottomBarNarrow}
        className="composer-actions group/composer-toolbar relative grid grid-cols-[minmax(0,max-content)_minmax(7.5rem,1fr)] items-center gap-x-1 px-1 pt-2 pb-1 @min-[20rem]/composer:grid-cols-[minmax(0,max-content)_minmax(10rem,1fr)] @min-[36rem]/composer:gap-x-3"
      >
        <div className="composer-options flex min-w-0 max-w-full items-center gap-1">
          <button
            type="button"
            aria-label={intl.formatMessage(i18n.addAction)}
            className="flex size-8 shrink-0 items-center justify-center rounded-full text-text-primary hover:bg-background-secondary focus-visible:outline focus-visible:outline-2"
            onClick={() => {
              textAreaRef.current?.focus();
              setMentionPopover({
                isOpen: true,
                isSlashCommand: true,
                addOnly: true,
                query: '',
                mentionStart:
                  compactText.prefix.length + editorSelection(textAreaRef.current)[0],
                selectedIndex: 0,
              });
            }}
          >
            <Plus size={18} />
          </button>
          <div className="min-w-0 max-w-full">{modelToolbarSlot}</div>
          <AgentControl
            sessionId={sessionId}
            busy={isLoading}
            onNewTask={newAgentTask}
            openRequest={agentOpenRequest}
            onManage={manageAgents}
          />

          {/* Left: working directory (leaf folder name only) */}
          {!globalConversation &&
            !hideWorkingDirSwitcher &&
            shouldShowWorkingDirectorySwitcher(Boolean(onWorkingDirChange)) && (
              <DirSwitcher
                className=""
                sessionId={sessionId ?? undefined}
                workingDir={currentWorkingDir}
                workspaceLabel={workingDir === currentWorkingDir ? workspaceLabel : undefined}
                onWorkingDirChange={async (newDir) => {
                  await onWorkingDirChange?.(newDir);
                  setWorkingDirOverride(newDir);
                }}
              />
            )}

          <ComposerPlanMode
            sessionId={sessionId}
            busy={isLoading}
            refreshKey={goalRefresh}
            onExit={() => void performSubmit('/plan off', true)}
          />
        </div>

        <div className="composer-primary flex min-w-0 max-w-full items-center justify-end gap-1">
          <div className="min-w-0">
            <ModelControl
              sessionId={sessionId}
              turnActive={turnActive}
              openRequest={modelOpenRequest + externalModelOpenRequest}
              dropdownRef={dropdownRef}
              setView={setView}
              sessionModel={effectiveModel}
              sessionProvider={effectiveProvider}
              latestInference={latestInference}
              onModelChanged={setModelOverride}
              sessionLoaded={sessionLoaded}
            />
          </div>
          {actionVisibility.showStop && (
            <ChatInputStopButton label={intl.formatMessage(i18n.stop)} onStop={handleStop} stopping={stopping} />
          )}
          {actionVisibility.showSend && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <Button
                    type="button"
                    size="sm"
                    shape="round"
                    disabled={Boolean(creationStatus) || primaryActionDisabled}
                    aria-label={creationStatus ?? intl.formatMessage(continueAction ? i18n.continueTask : i18n.send)}
                    onClick={continueAction ?? onFormSubmit}
                    className="composer-primary active:scale-95 disabled:opacity-35"
                  >
                    {creationStatus ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : continueAction ? <Play className="w-4 h-4" fill="currentColor" /> : <ArrowUp className="w-4 h-4" strokeWidth={2.25} />}
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>
                <p>{creationStatus ?? (continueAction ? intl.formatMessage(i18n.continueTask) : getSubmitButtonTooltip())}</p>
              </TooltipContent>
            </Tooltip>
          )}
        </div>
        <MentionPopover
          ref={mentionPopoverRef}
          isOpen={mentionPopover.isOpen}
          isSlashCommand={mentionPopover.isSlashCommand}
          addOnly={mentionPopover.addOnly}
          onClose={() => setMentionPopover((prev) => ({ ...prev, isOpen: false }))}
          onSelect={handleMentionItemSelect}
          anchorRef={textAreaRef}
          query={mentionPopover.query}
          selectedIndex={mentionPopover.selectedIndex}
          onSelectedIndexChange={(index) =>
            setMentionPopover((prev) => ({ ...prev, selectedIndex: index }))
          }
          workingDir={currentWorkingDir}
          sessionId={sessionId}
        />
      </div>
    </ChatInputCard>
  );

  return (
    <>
      {messageQueue}
      {/* Keep draft, attachments and the toolbar observer attached during review. */}
      {inputCard}
      <UsageStrip sessionId={sessionId} chatState={chatState} handleSubmit={handleSubmit}
        effectiveProvider={effectiveProvider} effectiveModel={effectiveModel} />
    </>
  );
}

const UsageStrip = React.memo(function UsageStrip({
  sessionId, chatState, handleSubmit, effectiveModel, effectiveProvider,
}: Pick<ChatInputProps, 'sessionId' | 'chatState' | 'handleSubmit'> & {
  effectiveModel?: string | null;
  effectiveProvider?: string | null;
}) {
  const { totalTokens, contextLimit, pressureThreshold, requestBudget, contextUsageSource, replayedContext,
    sessionStats, liveSpeed, lastSampledSpeed, contextCapacitySource, hasMessages } = React.useContext(UsageContext);
  const intl = useIntl();
  const isLoading = chatState !== ChatState.Idle;
  const { alerts, addAlert, clearAlerts } = useAlerts();
  const capacity = useModelCapacity(effectiveProvider, effectiveModel, contextLimit);
  const tokenLimit = capacity?.contextLimit ?? 0;
  const isTokenLimitLoaded = capacity != null;
  // Handle token usage alerts
  useEffect(() => {
    clearAlerts();

    // Show alert when either there is registered token usage, or we know the limit
    if (shouldShowContextAlert(totalTokens || 0, tokenLimit, isTokenLimitLoaded)) {
      addAlert({
        type: getContextAlertType(totalTokens || 0, tokenLimit),
        message: intl.formatMessage(i18n.contextWindow),
        progress: {
          current: totalTokens || 0,
          total: tokenLimit,
        },
        showCompactButton: true,
        compactButtonDisabled: !totalTokens || isLoading,
        onCompact: () => {
          window.dispatchEvent(new CustomEvent(AppEvents.HIDE_ALERT_POPOVER));
          handleSubmit({ msg: MANUAL_COMPACT_TRIGGER, images: [] });
        },
        compactIcon: <ScrollText size={12} />,
      });
    }

  }, [totalTokens, tokenLimit, isTokenLimitLoaded, isLoading, addAlert, clearAlerts, handleSubmit, intl]);

  useEffect(() => () => { clearAlerts(); }, [clearAlerts]);

  if (!sessionId) return null;
  const loadingHistory = chatState === ChatState.LoadingConversation;
  if (!loadingHistory && !hasMessages && !liveSpeed && !lastSampledSpeed && !sessionStats?.decodeTokens) return null;
  // Like DSH, show the recorded pressure as a pair. A replayed window
  // never controls alerts or compaction for the selected model.
  const showRecorded = replayedContext && !isLoading && contextLimit != null && contextLimit > 0 &&
    (contextUsageSource === 'provider_actual' || contextUsageSource === 'local_estimate');
  const generating = chatState === ChatState.Streaming || chatState === ChatState.Thinking;
  return (
    <ComposerStats stats={sessionStats} pending={loadingHistory}
      liveSpeed={generating ? liveSpeed : null} lastSampledSpeed={generating ? lastSampledSpeed : undefined}>
      <ContextWindowIndicator
        showLabel
        requestBudget={requestBudget?.model === effectiveModel ? requestBudget : undefined}
        totalTokens={totalTokens}
        recorded={showRecorded}
        tokenLimit={showRecorded ? contextLimit : tokenLimit}
        pressureThreshold={contextLimit === tokenLimit ? pressureThreshold : undefined}
        usageSource={contextUsageSource}
        capacitySource={capacity?.contextLimit === contextLimit ? contextCapacitySource : undefined}
        alerts={alerts}
      />
    </ComposerStats>
  );
});
