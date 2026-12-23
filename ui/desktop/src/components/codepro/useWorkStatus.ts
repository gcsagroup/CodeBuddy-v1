import { useEffect, useState } from 'react';
import { createIntl, type IntlShape } from 'react-intl';
import { defineMessages, loadMessages, useIntl } from '../../i18n';
import type { PromptActivity } from '../../acp/chatSessionStore';
import { ChatState } from '../../types/chatState';
import { formatToolInputPreview } from '../ToolInputPreview';

const labels = defineMessages({
  processing: { id: 'codeProActivity.processingTask', defaultMessage: 'Processing task' },
  first: { id: 'workStatus.first', defaultMessage: 'Waiting for an activity update' },
  request: { id: 'workStatus.request', defaultMessage: 'Model call {number} 路 {status}' },
  preparing: { id: 'workStatus.preparing', defaultMessage: 'Getting ready' },
  connecting: { id: 'workStatus.connecting', defaultMessage: 'Connecting' },
  responseWait: {
    id: 'workStatus.responseWait',
    defaultMessage: 'Waiting for the model service',
  },
  responseRead: {
    id: 'workStatus.responseRead',
    defaultMessage: 'Receiving model output',
  },
  children: {
    id: 'workStatus.children',
    defaultMessage:
      '{count, plural, one {# assistant is working} other {# assistants are working}}',
  },
  childResult: {
    id: 'workStatus.childResult',
    defaultMessage: 'Bringing the results together',
  },
  toolResult: {
    id: 'workStatus.toolResult',
    defaultMessage: 'Reviewing the tool results',
  },
  text: { id: 'workStatus.text', defaultMessage: 'Writing a response' },
  thought: { id: 'workStatus.thought', defaultMessage: 'Thinking' },
  question: { id: 'workStatus.question', defaultMessage: 'Your input is needed' },
  cancel: { id: 'workStatus.cancel', defaultMessage: 'Stopping the current operation' },
  check: { id: 'workStatus.check', defaultMessage: 'Checking execution results' },
  approval: { id: 'workStatus.approval', defaultMessage: 'Please approve: {action}' },
  waitingHint: {
    id: 'workStatus.waitingHint',
    defaultMessage:
      'The model service has not returned content yet. You can keep waiting or stop this request.',
  },
  minutes: { id: 'workStatus.minutes', defaultMessage: '路 {minutes}m {seconds}s in this state' },
  elapsed: { id: 'workStatus.elapsed', defaultMessage: '{seconds}s' },
  requestElapsed: {
    id: 'workStatus.requestElapsed',
    defaultMessage: '路 {minutes, plural, =0 {} other {#m }}{seconds}s on this call',
  },
});

interface WorkStatusInput {
  assistantCount?: number;
  visible?: boolean;
  chatState: ChatState;
  activity?: PromptActivity;
  stage?: string;
  steerId?: string;
  step?: string;
  compact?: boolean;
  progressIntl?: IntlShape;
  receipt?: string;
  toolName?: string;
  action?: string;
  actionId?: string;
  toolPending?: boolean;
  checking: boolean;
  cancelling?: boolean;
  thinking?: boolean;
}

// Presentation thresholds only: no request, cancellation, task verdict or model ranking.
export function selectRunAdvice(input: WorkStatusInput, now: number) {
  if (
    ![ChatState.Streaming, ChatState.Thinking].includes(input.chatState) ||
    input.cancelling ||
    input.checking ||
    input.action ||
    input.toolPending
  )
    return undefined;
  const execution = input.activity?.execution;
  if (!execution || execution.childCount > 0 || !['model', 'tool_result'].includes(execution.phase))
    return undefined;
  if ((execution.consecutiveToolFailures ?? 0) >= 3)
    return { kind: 'tools' as const, count: execution.consecutiveToolFailures! };
  if ((execution.responseRetries ?? 0) >= 3)
    return { kind: 'responses' as const, count: execution.responseRetries! };
  if (
    execution.phase !== 'model' ||
    (execution.detail && !execution.toolInput) ||
    execution.modelRequestStartedAt === undefined
  )
    return undefined;
  const seconds = Math.max(0, Math.floor((now - execution.modelRequestStartedAt) / 1000));
  if (['connecting', 'waiting'].includes(execution.modelRequestPhase ?? '') && seconds >= 90)
    return { kind: 'waiting' as const, seconds };
  if (
    (execution.modelRequestPhase === 'receiving' || input.activity?.kind === 'thought') &&
    seconds >= 180
  )
    return { kind: 'generation' as const, seconds };
  return undefined;
}

export type RunAdvice = NonNullable<ReturnType<typeof selectRunAdvice>>;

// A projection of existing facts, not another task/phase state machine.
export function selectWorkStatus(input: WorkStatusInput, now: number) {
  const { chatState, activity, stage, action, checking, cancelling } = input;
  if (cancelling) return { source: 'cancel' as const };
  if (chatState === ChatState.WaitingForUserInput)
    return action ? { source: 'approval' as const, action } : { source: 'question' as const };
  if (chatState !== ChatState.Streaming && chatState !== ChatState.Thinking)
    return { source: 'chat_state' as const };
  if (checking) return { source: 'check' as const };
  const silence = activity
    ? Math.max(0, Math.floor((now - (activity.receivedAt ?? activity.startedAt)) / 1000))
    : 0;
  const recent = activity?.receivedAt !== undefined && silence < 3;
  const execution = activity?.execution;
  if (input.assistantCount !== undefined && !action && !execution?.toolInput && activity?.kind !== 'text')
    return input.assistantCount > 0
      ? { source: 'children' as const, childCount: input.assistantCount, silence }
      : { source: 'childResult' as const, silence };
  if (input.step && !action && !execution?.toolInput && !execution?.detail && !(execution?.modelRequestPhase === 'waiting' && silence >= 20))
    return { source: 'step' as const, title: input.step, silence };
  if (input.compact && execution?.detail)
    return { source: 'stage' as const, title: execution.detail, silence };
  if (execution?.toolInput && !action)
    return { source: 'toolInput' as const, preview: execution.toolInput, silence };
  if (execution?.detail && !action)
    return { source: 'stage' as const, title: execution.detail, silence };
  const transportSource =
    execution?.phase === 'model' && execution.modelRequestPhase
      ? (
          {
            preparing: 'preparing',
            connecting: 'connecting',
            waiting: 'responseWait',
            receiving: 'responseRead',
          } as const
        )[execution.modelRequestPhase]
      : undefined;
  const source = action
    ? 'tool'
    : recent && activity?.kind === 'text'
      ? 'text'
      : recent && (input.thinking || activity?.kind === 'thought')
        ? 'thought'
        : execution?.phase === 'children' && execution.childCount > 0
          ? 'children'
          : execution?.phase === 'child_result'
            ? 'childResult'
            : execution?.phase === 'tool_result'
              ? 'toolResult'
              : (transportSource ?? (stage && activity ? 'stage' : 'first'));
  return {
    source,
    silence,
    title: source === 'stage' ? stage : source === 'tool' ? action : undefined,
    childCount: execution?.childCount ?? 0,
    toolPending: Boolean(input.toolPending),
  } as const;
}

// Sample only the composer caption. Approval, cancellation and long waits bypass
// this filter, and no previous turn's caption survives a change of attempt.
function useCaption(
  scope: string | undefined,
  message: string | undefined,
  source: ReturnType<typeof selectWorkStatus>['source'],
  now: number,
  toolName?: string
) {
  const [shown, setShown] = useState<{
    scope: string; message: string; source: typeof source; toolName?: string; since: number; expired?: boolean;
  }>();
  // Expiring a receipt is also a visible transition. Apply the same minimum dwell.
  if (shown?.scope === scope && shown?.source === 'toolResult' && !shown.expired &&
      now - shown.since >= 15_000) {
    setShown({ ...shown, since: now, expired: true });
  }
  useEffect(() => {
    if (!scope || !message) {
      setShown(undefined);
      return;
    }
    if (shown?.scope === scope && shown.message === message && shown.source === source) return;
    const remaining = shown?.scope === scope && shown.source !== 'first' && shown.source !== 'thought'
      ? 3500 - (Date.now() - shown.since) : 0;
    const show = () => setShown({ scope, message, source, toolName, since: Date.now() });
    // A complete heading may only precede its tool by a single frame.
    // Skip debounce, but respect the reading time of another useful caption.
    if (source === 'stage' && (remaining <= 0 || shown?.expired)) {
      show();
      return;
    }
    const timer = window.setTimeout(show, Math.max(source === 'children' ? 2500 : 500, remaining));
    return () => window.clearTimeout(timer);
  }, [scope, message, source, toolName, shown]);
  return scope && shown?.scope === scope && !shown.expired ? shown : undefined;
}

// Load the selected catalog only for the active turn, without changing app chrome.
export function useProgressIntl(locale?: string) {
  const ui = useIntl();
  const [catalog, setCatalog] = useState<IntlShape>();
  useEffect(() => {
    if (!locale || locale === ui.locale || catalog?.locale === locale) return;
    let current = true;
    void loadMessages(locale).then(messages => {
      if (current) setCatalog(createIntl({ locale, messages }));
    });
    return () => { current = false; };
  }, [locale, ui.locale, catalog]);
  return catalog && catalog.locale === locale ? catalog : ui;
}

export function useWorkStatus(input: WorkStatusInput) {
  const ui = useIntl();
  const intl = input.progressIntl ?? ui;
  const [now, setNow] = useState(Date.now);
  const active = input.chatState === ChatState.Streaming || input.chatState === ChatState.Thinking;
  useEffect(() => {
    if (!active || input.visible === false) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active, input.visible]);
  const selection = selectWorkStatus(input, Math.max(now, Date.now()));
  const { source } = selection;
  const statusKey = JSON.stringify([
    input.activity?.promptAttemptId,
    source,
    input.activity?.execution?.modelRequestNumber,
    input.activity?.execution?.modelRequestStartedAt,
    source === 'tool'
      ? [input.actionId ?? input.action, Boolean(input.toolPending)]
      : source === 'toolInput'
        ? selection.preview.id
        : source === 'stage'
          ? selection.title
          : source === 'chat_state'
            ? input.chatState
            : source === 'children'
              ? selection.childCount
              : null,
  ]);
  const [clock, setClock] = useState(() => ({ key: statusKey, startedAt: Date.now() }));
  let startedAt = clock.startedAt;
  if (clock.key !== statusKey) {
    // Synchronize only on a semantic display boundary, never each received
    // chunk or timer tick. This avoids one frame with the previous state's age.
    startedAt = Date.now();
    setClock({ key: statusKey, startedAt });
  }
  const execution = input.activity?.execution;
  const requestStart = execution?.phase === 'model' &&
    ['preparing', 'connecting', 'responseWait', 'responseRead', 'text', 'thought'].includes(source)
    ? execution.modelRequestStartedAt : undefined;
  const measuredStart = typeof requestStart === 'number' && Number.isFinite(requestStart)
    ? requestStart : undefined;
  const elapsedSeconds = active
    ? Math.max(0, Math.floor((Math.max(now, Date.now()) - (measuredStart ?? startedAt)) / 1000))
    : undefined;
  const title =
    source === 'toolInput'
      ? formatToolInputPreview(intl, selection.preview)
      : 'title' in selection && selection.title
        ? selection.title
        : source === 'chat_state' || source === 'stage' || source === 'step' || source === 'tool'
          ? undefined
          : intl.formatMessage(labels[source], {
              count: 'childCount' in selection ? selection.childCount : 0,
              action: 'action' in selection ? selection.action : '',
            });
  const elapsed =
    !input.compact && elapsedSeconds !== undefined && elapsedSeconds >= 1
      ? measuredStart !== undefined
        ? intl.formatMessage(labels.requestElapsed, { minutes: Math.floor(elapsedSeconds / 60), seconds: elapsedSeconds % 60 })
        : elapsedSeconds >= 90
        ? intl.formatMessage(labels.minutes, { minutes: Math.floor(elapsedSeconds / 60), seconds: elapsedSeconds % 60 })
        : intl.formatMessage(labels.elapsed, { seconds: elapsedSeconds })
      : undefined;
  const waiting = source === 'responseWait' && selection.silence >= 20;
  const sample = input.compact && active && !waiting && !input.cancelling && !input.checking;
  // A previous thought can still be recent when a new request is waiting.
  // Promote only on current output, including when an old receipt expires.
  const thinking = source === 'thought' && (!execution ||
    (execution.phase === 'model' && execution.modelRequestPhase === 'receiving'));
  const fallback = intl.formatMessage(thinking ? labels.thought : labels.processing);
  const toolName = source === 'toolInput' ? selection.preview.name : input.toolName;
  const gathering = source === 'childResult' && input.assistantCount === 0;
  const transient = !gathering && ['first', 'preparing', 'connecting', 'responseWait', 'responseRead',
    'thought', 'toolResult', 'childResult'].includes(source);
  const caption = useCaption(
    // Changing the active group invalidates any sampled caption about the previous group.
    sample && input.activity
      ? `${intl.locale}:${input.activity.promptAttemptId}:${input.steerId ?? ''}:${input.assistantCount ?? execution?.childCount ?? 0}:${gathering}`
      : undefined,
    transient ? input.receipt ?? fallback : title,
    transient ? (input.receipt ? 'toolResult' : thinking ? 'thought' : 'first') : source,
    now,
    transient ? undefined : toolName
  );
  const message = sample && input.activity
    ? caption?.message ?? (source === 'children' || gathering ? title : fallback)
    : title;
  return {
    ...selection,
    displaySource: sample && input.activity ? caption?.source ?? (source === 'children' || gathering ? source : 'first') : source,
    displayTool: sample && input.activity ? caption?.toolName : toolName,
    advice: selectRunAdvice(input, Math.max(now, Date.now())),
    elapsedSeconds,
    hint:
      active &&
      source === 'responseWait' &&
      'silence' in selection &&
      (selection.silence ?? 0) >= 20
        ? intl.formatMessage(labels.waitingHint)
        : undefined,
    announcement: message,
    message: elapsed && message ? `${message} ${elapsed}` : message,
  };
}
