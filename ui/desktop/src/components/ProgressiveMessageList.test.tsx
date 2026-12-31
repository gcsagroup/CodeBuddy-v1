import { MemoryRouter } from 'react-router-dom';
import { act, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IntlTestWrapper } from '../i18n/test-utils';
import type { ActivityEvent } from '../types/activityEvent';
import { IntlProvider } from 'react-intl';
import type { Message, NotificationEvent } from '../types/message';
import { isTurnTerminalRecord } from '../types/turnTerminal';
import ProgressiveMessageList from './ProgressiveMessageList';
import { ScrollFollowingContext, ScrollLayoutAnchorContext } from './ui/scroll-follow-context';
import { CodeProPlanDock } from './codepro/CodeProPlanDock';
import { applyGooseSessionNotification } from '../acp/adapter/gooseSessionNotifications';
import type { AdapterState } from '../acp/adapter/shared';
import { createAcpSessionNotificationAdapter } from '../acp/sessionNotificationAdapter';
import { createSubagentConversationProjection } from '../acp/subagentConversation';
import {
  cancelAcpPermissionRequestsForSession,
  requestAcpPermission,
  resolveAcpPermissionRequest,
} from '../acp/permissionRequests';

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
});

it('shows child actions once after native turn completion and preserves earlier completed actions during reuse', async () => {
  const child = createSubagentConversationProjection('native-child');
  child.append([
    { seq: 0, type: 'turn/start', data: { turn: 1 } },
    { seq: 1, type: 'user/message', data: { id: 'first-task', content: [{ type: 'text', text: 'Review imports' }] } },
    { seq: 2, type: 'assistant/message', data: { message: { id: 'progress', content: [{ type: 'text', text: 'Checking files' }] } } },
    { seq: 3, type: 'assistant/message', data: { message: { id: 'answer', content: [{ type: 'text', text: 'Checked the imports' }] } } },
  ]);
  const show = (messages: Message[] = child.messages) => <ScrollFollowingContext.Provider value={false}><ProgressiveMessageList messages={messages} chat={{ sessionId: 'native-child' }}
    sessionType="code_pro" readOnly isUserMessage={(message) => message.role === 'user'}
    isStreamingMessage={child.status === 'running'} /></ScrollFollowingContext.Provider>;
  const actions = () => document.querySelectorAll('.codepro-message-actions');
  const view = render(show(), { wrapper: IntlTestWrapper });
  await screen.findByText('Checked the imports');
  expect(actions()).toHaveLength(0);
  child.append([{ seq: 4, type: 'turn/end', data: { reason: { kind: 'completed' } } }]);
  view.rerender(show());
  await waitFor(() => expect(actions()).toHaveLength(1));
  expect(screen.queryByRole('button', { name: 'Branch after this turn' })).toBeNull();
  child.append([{ seq: 5, type: 'turn/start', data: { turn: 2 } }]);
  view.rerender(show());
  expect(actions()).toHaveLength(1);
  child.stream({ type: 'start', attemptId: 'reuse-request', turn: 2, step: 1 });
  view.rerender(show());
  expect(actions()).toHaveLength(1);
  child.stream({ type: 'chunk', attemptId: 'reuse-request', chunk: { type: 'text-delta', text: 'Rechecking live' } });
  view.rerender(show());
  await waitFor(() => expect(document.body.textContent).toContain('Rechecking live'));
  expect(actions()).toHaveLength(1);
  child.stream({ type: 'end', attemptId: 'reuse-request' });
  child.append([
    { seq: 6, type: 'assistant/message', data: { message: { id: 'rechecking', content: [{ type: 'text', text: 'Checking exports too' }] } } },
  ]);
  expect(child.messages.map(message => message.id)).toContain('rechecking');
  view.rerender(show());
  await waitFor(() => expect(document.body.textContent).toContain('Checking exports too'));
  expect(document.querySelectorAll('[data-chat-turn-id]')).toHaveLength(2);
  expect(actions()).toHaveLength(1);
  child.append([{ seq: 7, type: 'turn/end', data: { reason: { kind: 'interrupted' } } }]);
  view.rerender(show());
  await waitFor(() => expect(actions()).toHaveLength(2));
  child.append([
    { seq: 8, type: 'turn/start', data: { turn: 3 } },
    { seq: 9, type: 'tool/call', data: { callId: 'status-read', name: 'list_agents', arguments: {} } },
    { seq: 10, type: 'tool/result', data: { message: { toolCallId: 'status-read', content: [{ type: 'text', text: '[]' }] } } },
    { seq: 11, type: 'assistant/message', data: { message: { id: 'after-discovery', content: [{ type: 'text', text: 'Reviewing after internal discovery' }] } } },
  ]);
  view.rerender(show());
  await waitFor(() => expect(document.body.textContent).toContain('Reviewing after internal discovery'));
  expect(document.querySelectorAll('[data-chat-turn-id]')).toHaveLength(3);
  expect(actions()).toHaveLength(2);

  // The hidden discovery call owned this turn's start. Preserve the boundary
  // when only the last text changes, even with the same message ID.
  const history = child.messages;
  const tail = history[history.length - 1];
  const updated = 'Reviewing after internal discovery again';
  view.rerender(show([...history.slice(0, -1), { ...tail, content: [{ type: 'text', text: updated }] }]));
  await waitFor(() => expect(document.body.textContent).toContain(updated));
  expect(document.querySelectorAll('[data-chat-turn-id]')).toHaveLength(3);
  expect(actions()).toHaveLength(2);
});
function compactGroups() {
  return screen
    .getAllByTestId('message-container')
    .filter((element) => element.querySelector('.codepro-group-heading'));
}

function openTurnHistory() {
  const toggle = document.querySelector(
    '[data-turn-process-summary] > [data-slot="collapsible"] > div > button'
  );
  if (!toggle) throw new Error('Missing turn history disclosure');
  if (toggle.getAttribute('aria-expanded') === 'false') fireEvent.click(toggle);
  return toggle;
}

function openProcess(group?: HTMLElement) {
  if (!group && compactGroups().length === 0) openTurnHistory();
  group ??= compactGroups()[0];
  const toggle = group.querySelector('.codepro-group-heading')?.closest('button');
  if (!toggle) throw new Error('Missing process disclosure');
  if (toggle.getAttribute('aria-expanded') === 'false') fireEvent.click(toggle);
  return toggle;
}

function message(index: number): Message {
  return {
    id: `message-${index}`,
    role: 'assistant',
    created: index,
    content: [{ type: 'text', text: `message ${index}` }],
    metadata: { userVisible: true, agentVisible: true },
  };
}

it('reuses republished idle rows but refreshes same-id corrections and tool events', async () => {
  const classify = vi.fn((item: Message) => item.role === 'user');
  const initial = message(2);
  const catalog = {};
  let event: NotificationEvent = { type: 'Notification', request_id: 'tool', message: {} };
  const show = (reply = initial) => (
    <ProgressiveMessageList
      chat={{ sessionId: 'idle-history' }}
      messages={[sourceUserMessage, reply]}
      activeToolCallIds={[]}
      toolCallNotifications={new Map([[event.request_id, [event]]])}
      isUserMessage={classify}
      isStreamingMessage={false}
    />
  );
  const view = render(show(), {
    wrapper: ({ children }) => <IntlProvider locale="en" messages={catalog}>{children}</IntlProvider>,
  });
  expect(await screen.findByText('message 2')).toBeInTheDocument();
  expect(classify).toHaveBeenCalled();
  classify.mockClear();
  view.rerender(show());
  expect(classify).not.toHaveBeenCalled();
  event = { ...event, message: { progress: 2 } };
  view.rerender(show());
  expect(classify).toHaveBeenCalled();
  view.rerender(show({ ...initial, content: [{ type: 'text', text: 'Corrected idle reply' }] }));
  expect(await screen.findByText('Corrected idle reply')).toBeInTheDocument();
  expect(screen.queryByText('message 2')).toBeNull();
});

it('notifies a newly active history observer without rebuilding unchanged message bodies', () => {
  const renderMessage = vi.fn((item: Message) => <p>{item.id}</p>);
  const firstObserver = vi.fn();
  const nextObserver = vi.fn();
  const props = {
    messages: [message(1)],
    chat: { sessionId: 'history-observer' },
    isUserMessage: (item: Message) => item.role === 'user',
    renderMessage,
  };
  function History() {
    const [active, setActive] = useState(false);
    const [messages, setMessages] = useState(props.messages);
    return <>
      <button onClick={() => setActive(true)}>Activate history</button>
      <button onClick={() => setMessages([message(2)])}>Receive message</button>
      <ProgressiveMessageList {...props} messages={messages}
        onHistoryRendered={active ? nextObserver : firstObserver} />
    </>;
  }
  render(<History />, { wrapper: IntlTestWrapper });
  expect(firstObserver).toHaveBeenCalledWith('history-observer');
  const rendered = renderMessage.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: 'Activate history' }));
  expect(nextObserver).toHaveBeenCalledWith('history-observer');
  expect(renderMessage).toHaveBeenCalledTimes(rendered);
  fireEvent.click(screen.getByRole('button', { name: 'Receive message' }));
  expect(screen.getByText('message-2')).toBeVisible();
  expect(screen.queryByText('message-1')).toBeNull();
});

function activity(overrides: Partial<ActivityEvent>): ActivityEvent {
  return {
    schema_version: 1,
    event_id: 'event-1',
    event_type: 'file_read',
    session_id: 'activity-session',
    run_id: 'run-1',
    task_id: 'task-1',
    parent_task_id: null,
    agent_role: 'coder',
    effective_model: 'provider/model',
    status: 'running',
    started_at: '2026-08-02T08:00:00.000Z',
    finished_at: null,
    title: '正在执行动作',
    technical_details: null,
    path: null,
    command_summary: null,
    exit_code: null,
    diff_summary: null,
    include_in_model_context: false,
    retryable: false,
    retry_from_event_id: null,
    ...overrides,
  };
}

function activityMessage(index: number, event: ActivityEvent): Message {
  return {
    id: `activity-${index}`,
    role: 'assistant',
    created: index,
    content: [
      {
        type: 'systemNotification',
        notificationType: 'codeProActivity',
        msg: `CodePro · ${event.title}`,
        data: event,
      },
    ],
    metadata: { userVisible: true, agentVisible: false },
  };
}

function toolTransportMessage(index: number, id: string, type: 'request' | 'response'): Message {
  return {
    id: `tool-${type}-${index}`,
    role: type === 'request' ? 'assistant' : 'user',
    created: index,
    content:
      type === 'request'
        ? [
            {
              type: 'toolRequest',
              id,
              toolCall: { name: 'developer__read', arguments: { path: 'README.md' } },
            },
          ]
        : [
            {
              type: 'toolResponse',
              id,
              toolResult: {
                status: 'success',
                value: { content: [{ type: 'text', text: 'done' }], isError: false },
              },
            },
          ],
    metadata: { userVisible: type === 'request', agentVisible: true },
  } as Message;
}

function terminalMessage(
  retryStrategy: 'replay_user_request' | 'continue_checkpoint' | 'not_available',
  options: { askUser?: boolean; checkpointId?: string | null } = {}
): Message {
  const finishedAt = 205;
  return {
    id: `terminal-${retryStrategy}`,
    role: 'assistant',
    created: finishedAt,
    content: [
      {
        type: 'systemNotification',
        notificationType: 'turnTerminal',
        msg: 'Turn interrupted',
        data: {
          schema_version: 1,
          session_id: 'terminal-session',
          run_id: 'run-1',
          terminal_message_id: `terminal-${retryStrategy}`,
          source_user_message_id: 'source-user',
          status: 'interrupted',
          checkpoint_id: options.checkpointId ?? null,
          retry_strategy: retryStrategy,
          visible_text_available: false,
          tool_action_count: 1,
          copy_artifact_ref: null,
          finished_at: new Date(finishedAt * 1000).toISOString(),
          ...(options.askUser
            ? {
                report: {
                  outcome: 'waiting_for_user',
                  classification_counts: {
                    confirmed_bug: 0,
                    test_failure: 0,
                    environment_problem: 0,
                    codepro_incomplete: 1,
                    unverified: 0,
                  },
                  changed_files: [],
                  verification_summary: [],
                  limitations: ['User input required'],
                  recovery_action: 'ask_user',
                },
              }
            : {}),
        },
      },
    ],
    metadata: { userVisible: true, agentVisible: false },
  } as Message;
}

const sourceUserMessage: Message = {
  id: 'source-user',
  role: 'user',
  created: 1,
  content: [{ type: 'text', text: 'Analyze this project' }],
  metadata: { userVisible: true, agentVisible: true },
};

it('fills a short streaming viewport before the first wheel and keeps its history on returning', async () => {
  const earlier = { ...sourceUserMessage, id: 'older' };
  const rows = [earlier, message(1), sourceUserMessage, message(2)];
  const list = (following: boolean) => (
    <div data-radix-scroll-area-viewport="" ref={node => {
      if (!node) return;
      Object.defineProperties(node, {
        clientHeight: { configurable: true, value: 540 },
        scrollHeight: { configurable: true, value: 540 },
      });
    }}>
      <ScrollFollowingContext.Provider value={following}>
        <ProgressiveMessageList messages={rows} chat={{ sessionId: 'short-live' }} maxVisibleMessages={2}
          isStreamingMessage isUserMessage={item => item.role === 'user'} />
      </ScrollFollowingContext.Provider>
    </div>
  );
  let measure: (() => void) | undefined;
  vi.stubGlobal('ResizeObserver', class {
    constructor(private readonly callback: () => void) {}
    observe(element: HTMLElement) {
      if (element.hasAttribute('data-radix-scroll-area-viewport')) measure = this.callback;
    }
    disconnect() {}
    unobserve() {}
  });
  try {
    const view = render(list(true), { wrapper: IntlTestWrapper });
    act(() => measure?.());
    expect(await screen.findByText('message 1')).toBeVisible();
    view.rerender(list(false));
    view.rerender(list(true));
    expect(screen.getByText('message 1')).toBeVisible();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('keeps loaded history when scrolling back to latest, releasing it only after new work settles', async () => {
  let load: IntersectionObserverCallback | undefined;
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private readonly callback: IntersectionObserverCallback) {}
    observe(element: HTMLElement) {
      if (element.hasAttribute('data-history-sentinel')) load = this.callback;
    }
    disconnect() {}
  });
  const earlier = { ...sourceUserMessage, id: 'earlier' };
  const oldest = { ...sourceUserMessage, id: 'oldest' };
  let rows = [oldest, message(1), earlier, message(2), sourceUserMessage, message(4)];
  let position = 0;
  const anchors: [number, boolean][] = [];
  const hold = () => {
    anchors.push([position, !!screen.queryByText('message 2')]);
    return () => anchors.push([position, !!screen.queryByText('message 2')]);
  };
  const list = (following: boolean, searchActive = false, streaming = false) => (
    <ScrollLayoutAnchorContext.Provider value={hold}>
      <ScrollFollowingContext.Provider value={following}>
        <ProgressiveMessageList
          messages={rows}
          chat={{ sessionId: 'read-back' }}
          isStreamingMessage={streaming}
          maxVisibleMessages={2}
          searchActive={searchActive}
          isUserMessage={(item) => item.role === 'user'}
        />
      </ScrollFollowingContext.Provider>
    </ScrollLayoutAnchorContext.Provider>
  );
  const reveal = () => act(() => {
    load?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    // Another wheel event before React commits the older page.
    position += 1;
  });
  const selection = window.getSelection()!;
  try {
    const view = render(list(false), { wrapper: IntlTestWrapper });
    expect(screen.queryByText('message 2')).toBeNull();
    reveal();
    expect(anchors).toEqual([[1, false], [1, true]]);
    expect(screen.queryByText('message 1')).toBeNull();
    reveal();
    expect(screen.getByText('message 1')).toBeVisible();
    expect(screen.getAllByText('message 2')).toHaveLength(1);
    const range = document.createRange();
    range.selectNodeContents(screen.getByText('message 2'));
    selection.addRange(range);
    view.rerender(list(true));
    expect(selection.toString()).toBe('message 2');
    selection.removeAllRanges();
    view.rerender(list(false, true));
    view.rerender(list(true, true));
    view.rerender(list(true));
    expect(screen.getByText('message 2')).toBeInTheDocument();
    view.rerender(list(false));
    let pending!: ReturnType<typeof requestAcpPermission>;
    act(() => {
      pending = requestAcpPermission({
        sessionId: 'read-back',
        toolCall: { toolCallId: 'read-back-request', title: 'read_document', rawInput: {} },
        options: [{ optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' }],
      });
    });
    try {
      view.rerender(list(true));
      expect(screen.getByText('message 2')).toBeInTheDocument();
    } finally {
      act(() => { cancelAcpPermissionRequestsForSession('read-back'); });
      await pending;
    }
    view.rerender(list(false));
    view.rerender(list(true));
    expect(screen.getByText('message 1')).toBeVisible();
    expect(screen.getByText('message 2')).toBeVisible();
    rows = [...rows, { ...sourceUserMessage, id: 'new-turn' }, message(5)];
    view.rerender(list(true, false, true));
    view.rerender(list(true));
    expect(await screen.findByText('message 5')).toBeInTheDocument();
    expect(screen.queryByText('message 2')).toBeNull();
    view.rerender(list(false));
    reveal();
    expect(await screen.findByText('message 4')).toBeInTheDocument();
  } finally {
    selection.removeAllRanges();
    vi.unstubAllGlobals();
  }
});

it.each([false, true])('checks earlier turns when the first reply arrives (corrected=%s)', (corrected) => {
  const earlier = message(2);
  const prompt: Message = {
    ...sourceUserMessage, id: 'next', created: 3, content: [{ type: 'text', text: 'Follow up' }],
    metadata: { ...sourceUserMessage.metadata, nativeTurn: { start: true, ended: false } },
  };
  const reply = message(4);
  reply.metadata.nativeTurn = { start: false, ended: false };
  const classify = vi.fn((item: Message) => item.role === 'user');
  const catalog = {};
  const show = (messages: Message[]) => (
    <ScrollFollowingContext.Provider value={false}>
      <ProgressiveMessageList messages={messages} isUserMessage={classify} isStreamingMessage
        chat={{ sessionId: 'first-text' }} readOnly sessionType="code_pro" />
    </ScrollFollowingContext.Provider>
  );
  const view = render(show([sourceUserMessage, earlier, prompt]), {
    wrapper: ({ children }) => <IntlProvider locale="en" messages={catalog}>{children}</IntlProvider>,
  });
  expect(screen.getByText('message 2')).toBeInTheDocument();
  classify.mockClear();
  const prior = corrected ? { ...message(5), id: earlier.id } : earlier;
  view.rerender(show([sourceUserMessage, prior, prompt, reply]));
  expect(screen.getByText('message 4')).toBeInTheDocument();
  expect(screen.getByText(corrected ? 'message 5' : 'message 2')).toBeInTheDocument();
  if (!corrected) expect(classify).not.toHaveBeenCalledWith(earlier);
});

it.each([true, false])('updates streaming text, corrected history and settlement (readOnly=%s)', (readOnly) => {
  const prompt = sourceUserMessage;
  const first = message(2);
  const live = message(3);
  const classify = vi.fn((item: Message) => item.role === 'user');
  const catalog = {};
  let event: NotificationEvent = { type: 'Notification', request_id: 'tool', message: {} };
  const show = (text: string, earlier = first, streaming = true, visible = true) => (
    <ScrollFollowingContext.Provider value={false}>
      <ProgressiveMessageList
        readOnly={readOnly}
        toolCallNotifications={new Map([[event.request_id, [event]]])}
        messageEditingDisabled={streaming}
        chat={{ sessionId: 'active-child' }}
        isUserMessage={classify}
        isStreamingMessage={streaming}
        messages={[prompt, earlier, {
          ...live,
          metadata: { ...live.metadata, userVisible: visible },
          content: [{ type: 'text', text }],
        }]}
      />
    </ScrollFollowingContext.Provider>
  );
  const view = render(show('Initial'), {
    wrapper: ({ children }) => <IntlProvider locale="en" messages={catalog}>{children}</IntlProvider>,
  });
  expect(classify).toHaveBeenCalled();
  classify.mockClear();
  view.rerender(show('Initial reply'));
  expect(screen.getByText('Initial reply')).toBeInTheDocument();
  expect(classify).not.toHaveBeenCalled();
  event = { ...event, message: { progress: 1 } };
  view.rerender(show('Revised reply'));
  expect(classify).toHaveBeenCalled();
  expect(screen.queryByText('Initial reply')).toBeNull();
  expect(screen.getByText('Revised reply')).toBeInTheDocument();
  const corrected: Message = { ...first, content: [{ type: 'text', text: 'Earlier revision' }] };
  view.rerender(show('More text', corrected));
  expect(screen.getByText('Earlier revision')).toBeInTheDocument();
  expect(screen.getByText('More text')).toBeInTheDocument();
  view.rerender(show('More text', corrected, true, false));
  expect(screen.queryByText('More text')).toBeNull();
  view.rerender(show('Final answer', corrected, false));
  expect(screen.getByText('Final answer')).toBeInTheDocument();
  expect(screen.queryAllByRole('button', { name: 'Branch after this turn' }).length > 0).toBe(!readOnly);
});

it.each([false, true])('updates the paced reply after a thought without rebuilding history or freezing corrections (trailing receipt %s)', async (trailing) => {
  const receipt: Message = { ...message(4), content: [{ type: 'systemNotification', notificationType: 'inlineMessage', msg: 'Done' }] };
  const classify = vi.fn((item: Message) => item.role === 'user');
  const catalog = {};
  const live = message(3);
  const show = (thought: string, text: string, suppress = false) => (
    <ProgressiveMessageList
      chat={{ sessionId: 'mixed-tail' }}
      isUserMessage={classify}
      isStreamingMessage
      messageEditingDisabled
      suppressProviderThinking={suppress}
      messages={[sourceUserMessage, {
        ...live,
        content: [{ type: 'thinking', thinking: thought, signature: '' }, { type: 'text', text }],
      }, ...(trailing ? [receipt] : [])]}
    />
  );
  const view = render(show('Original thought', 'First reply!'), {
    wrapper: ({ children }) => <IntlProvider locale="en" messages={catalog}>{children}</IntlProvider>,
  });
  classify.mockClear();
  view.rerender(show('Original thought', 'Latest reply'));
  expect(screen.getByText('Latest reply')).toBeVisible();
  expect(classify).not.toHaveBeenCalled();
  view.rerender(show('Corrected thought', 'Revised reply'));
  openProcess();
  const inner = view.container.querySelector('[data-process-group] button[aria-expanded="false"]');
  if (inner) fireEvent.click(inner);
  expect(await screen.findByText('Corrected thought')).toBeVisible();
  expect(screen.queryByText('Original thought')).toBeNull();
  view.rerender(show('Corrected thought', 'Revised reply', true));
  view.rerender(show('Corrected thought', 'Final reply', true));
  expect(screen.queryByText('Corrected thought')).toBeNull();
  expect(await screen.findByText('Final reply')).toBeVisible();
});

it.each([false, true])('keeps a live thought current through disclosure, suppression and transition to text (trailing receipt %s)', async (trailing) => {
  const receipt: Message = {
    ...message(4),
    content: [{ type: 'systemNotification', notificationType: 'progressMessage', msg: 'Progress' }],
  };
  const live = message(3);
  const catalog = {};
  const classify = vi.fn((item: Message) => item.role === 'user');
  const show = (n: number, suppress = false, answer = false) => (
    <ProgressiveMessageList
      chat={{ sessionId: 'thinking-tail' }}
      isUserMessage={classify}
      isStreamingMessage
      messageEditingDisabled
      suppressProviderThinking={suppress}
      thinkingActivity={answer ? undefined : { messageId: live.id ?? undefined, receivedAt: n }}
      messages={[sourceUserMessage, {
        ...live,
        content: answer ? [{ type: 'text', text: 'Final text' }]
          : [{ type: 'thinking', thinking: 'Thought ' + n, signature: '' }],
      }, ...(trailing ? [receipt] : [])]}
    />
  );
  const view = render(show(1), {
    wrapper: ({ children }) => <IntlProvider locale="en" messages={catalog}>{children}</IntlProvider>,
  });
  expect(classify).toHaveBeenCalled();
  classify.mockClear();
  view.rerender(show(2));
  expect(classify).not.toHaveBeenCalled();
  openProcess();
  const inner = view.container.querySelector('[data-process-group] button[aria-expanded="false"]');
  if (inner) fireEvent.click(inner);
  expect(screen.getByText('Thought 2')).toBeVisible();
  view.rerender(show(3));
  expect(screen.getByText('Thought 3')).toBeVisible();
  view.rerender(show(4, true));
  expect(screen.queryByText(/Thought [34]/)).toBeNull();
  view.rerender(show(5, false, true));
  expect(await screen.findByText('Final text')).toBeVisible();
  expect(screen.queryByText(/Thought [1-5]/)).toBeNull();
});

it('notifies a following subagent only once when a complete turn is added', () => {
  vi.useFakeTimers();
  try {
    const complete = vi.fn();
    const show = (messages: Message[]) => (
      <ProgressiveMessageList
        chat={{ sessionId: 'following-history' }}
        skipReplay
        messages={messages}
        readOnly
        isUserMessage={(item) => item.role === 'user'}
        onRenderingComplete={complete}
      />
    );
    const first = [sourceUserMessage, message(2)];
    const view = render(show(first), { wrapper: IntlTestWrapper });
    act(() => vi.advanceTimersByTime(100));
    expect(complete).toHaveBeenCalledTimes(1);
    complete.mockClear();
    view.rerender(show([...first, { ...sourceUserMessage, id: 'next-user' }, message(4)]));
    act(() => vi.advanceTimersByTime(100));
    expect(screen.getByText('message 4')).toBeVisible();
    expect(complete).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it('updates an earlier reply corrected under the same id while another turn streams', () => {
  const first = message(2);
  const second = { ...sourceUserMessage, id: 'next-user' };
  const classify = (item: Message) => item.role === 'user';
  const show = (reply: Message, text: string) => (
    <ScrollFollowingContext.Provider value={false}>
      <ProgressiveMessageList
        chat={{ sessionId: 'correct-history' }}
        messages={[sourceUserMessage, reply, second,
          { ...message(4), content: [{ type: 'text', text }] }]}
        isUserMessage={classify}
        isStreamingMessage
      />
    </ScrollFollowingContext.Provider>
  );
  const view = render(show(first, 'Live'), { wrapper: IntlTestWrapper });
  view.rerender(show(first, 'Live update'));
  expect(screen.getByText('message 2')).toBeInTheDocument();
  view.rerender(show({ ...first, content: [{ type: 'text', text: 'Updated answer' }] }, 'Live update 2'));
  expect(screen.getByText('Updated answer')).toBeInTheDocument();
  expect(screen.queryByText('message 2')).toBeNull();
  expect(screen.getByText('Live update 2')).toBeInTheDocument();
});

it('keeps repeated continuations in the original reply with one action footer after replay', async () => {
  const first = message(2);
  const continuation = (index: number): Message => ({
    ...sourceUserMessage,
    id: `continue-${index}`,
    content: [{ type: 'text', text: 'Hidden continuation instruction' }],
    metadata: { userVisible: false, agentVisible: true,
      presentation: { afterMessageId: `message-${index - 1}`, continuation: true } },
  });
  const trace = [sourceUserMessage, first, continuation(3), message(4), continuation(5), message(6)];
  const onMessageUpdate = vi.fn();
  const show = (messages: Message[], streaming = false) => <ProgressiveMessageList
    messages={messages} chat={{ sessionId: 'continuation-test' }} sessionType="code_pro"
    isStreamingMessage={streaming}
    isUserMessage={(m) => m.role === 'user'} onMessageUpdate={onMessageUpdate} />;
  const view = render(show(trace), { wrapper: IntlTestWrapper });
  await waitFor(() => expect(screen.getAllByRole('button', { name: /Retry/i })).toHaveLength(1));
  expect(document.querySelectorAll('[data-chat-turn-id]')).toHaveLength(1);
  for (const index of [2, 4, 6]) expect(screen.getByText(`message ${index}`)).toBeVisible();
  expect(screen.queryByText('Hidden continuation instruction')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
  expect(onMessageUpdate).toHaveBeenCalledWith('source-user', 'Analyze this project', 'retry');
  view.rerender(show([...trace, continuation(7), message(8)], true));
  await waitFor(() => expect(screen.queryByRole('button', { name: /Retry/i })).not.toBeInTheDocument());
  for (const index of [2, 4, 6]) expect(screen.getByText(`message ${index}`)).toBeVisible();
  view.unmount();
  render(show(JSON.parse(JSON.stringify(trace))), { wrapper: IntlTestWrapper });
  await waitFor(() => expect(screen.getAllByRole('button', { name: /Retry/i })).toHaveLength(1));
  expect(document.querySelectorAll('[data-chat-turn-id]')).toHaveLength(1);
  for (const index of [2, 4, 6]) expect(screen.getByText(`message ${index}`)).toBeVisible();
});

it('hides a superseded stop even when replay delivers it after the resumed answer', async () => {
  const adapter = createAcpSessionNotificationAdapter();
  const text = (id: string, role: 'user' | 'assistant', content: string, continuation = false) =>
    adapter.apply({ sessionId: 'cold-restore', update: {
      sessionUpdate: role === 'user' ? 'user_message_chunk' : 'agent_message_chunk',
      messageId: id, content: { type: 'text', text: content },
      _meta: { goose: { messageId: id, ...(continuation
        ? { presentation: { afterMessageId: 'old-stop', continuation: true } } : {}) } },
    } });
  text('original', 'user', 'Build the CSV importer');
  text('partial', 'assistant', 'The first files have been written');
  text('resume', 'user', 'Internal resume instruction', true);
  text('final', 'assistant', 'All 51 tests passed');
  const terminal = {
    schema_version: 1, session_id: 'cold-restore', run_id: 'same-run',
    terminal_message_id: 'old-stop', source_user_message_id: 'original',
    status: 'interrupted', user_requested_stop: true, checkpoint_id: null,
    retry_strategy: 'not_available', visible_text_available: true,
    tool_action_count: 1, copy_artifact_ref: null, finished_at: '2026-12-03T00:00:00Z',
  };
  adapter.applyGoose({ sessionId: 'cold-restore', update: { sessionUpdate: 'status_message',
    status: { type: 'progress', message: 'Stopped', data: terminal } } }, true);
  adapter.applyGoose({ sessionId: 'cold-restore', update: { sessionUpdate: 'status_message',
    status: { type: 'progress', message: 'Completed', data: { ...terminal,
      terminal_message_id: 'completed', source_user_message_id: 'resume', status: 'completed',
      user_requested_stop: false, finished_at: '2026-12-03T00:01:00Z' } } } }, true);
  render(<ProgressiveMessageList messages={adapter.getMessages()} chat={{ sessionId: 'cold-restore' }}
    sessionType="code_pro" isUserMessage={(m) => m.role === 'user'} />, { wrapper: IntlTestWrapper });
  expect(await screen.findByText('All 51 tests passed')).toBeVisible();
  expect(screen.queryByText('Stopped')).not.toBeInTheDocument();
  expect(screen.getByText('The first files have been written')).toBeVisible();
  expect(screen.queryByText('Internal resume instruction')).not.toBeInTheDocument();
  expect(document.querySelectorAll('[data-chat-turn-id]')).toHaveLength(1);
});

it('keeps an explicit follow-up separate from the preceding continued reply', async () => {
  const continuation: Message = {
    ...sourceUserMessage,
    id: 'hidden-continuation',
    metadata: { userVisible: false, agentVisible: true,
      presentation: { afterMessageId: 'message-2', continuation: true } },
  };
  const followUp: Message = {
    ...sourceUserMessage,
    id: 'explicit-follow-up',
    content: [{ type: 'text', text: '继续' }],
  };
  const onMessageUpdate = vi.fn();
  const { container } = render(
    <ProgressiveMessageList
      messages={[sourceUserMessage, message(2), continuation, message(4), followUp, message(6)]}
      chat={{ sessionId: 'continuation-test' }} sessionType="code_pro"
      isUserMessage={(m) => m.role === 'user'} onMessageUpdate={onMessageUpdate}
    />,
    { wrapper: IntlTestWrapper }
  );
  await waitFor(() => expect(screen.getAllByRole('button', { name: /Retry/i })).toHaveLength(2));
  expect(container.querySelectorAll('[data-chat-turn-id]')).toHaveLength(2);
  expect(screen.getByText('继续', { exact: true })).toBeVisible();
  const latestTurn = container.querySelector('[data-chat-turn-id="explicit-follow-up"]') as HTMLElement;
  fireEvent.click(within(latestTurn).getByRole('button', { name: /Retry/i }));
  expect(onMessageUpdate).toHaveBeenCalledWith('explicit-follow-up', '继续', 'retry');
});

it('keeps the committed compaction receipt visible in the conversation', async () => {
  const receipt: Message = {
    id: 'compact-receipt',
    role: 'assistant',
    created: 2,
    content: [
      {
        type: 'systemNotification',
        notificationType: 'progressMessage',
        msg: '',
        data: {
          schema_version: 1,
          event: 'compaction_lifecycle',
          operation_id: 'compact-one',
          status: 'completed',
          trigger: 'auto',
          started_at: '2026-11-05T00:00:00Z',
        },
      },
    ],
    metadata: { userVisible: true, agentVisible: false },
  };
  render(
    <ProgressiveMessageList
      messages={[sourceUserMessage, receipt]}
      chat={{ sessionId: 'receipt-test' }}
      sessionType="code_pro"
      isUserMessage={(m) => m.role === 'user'}
    />,
    { wrapper: IntlTestWrapper }
  );
  expect(await screen.findByText('Context automatically compacted')).toBeVisible();
});

it('keeps native lifecycle captions at the same disclosure level as ordinary work records', async () => {
  const adapter = createAcpSessionNotificationAdapter([sourceUserMessage]);
  for (const phase of ['start', 'end'] as const)
    adapter.apply({
      sessionId: 'terminal-session',
      update: {
        sessionUpdate: 'session_info_update',
        _meta: {
          goose: {
            subagentLifecycle: {
              type: 'subagent_lifecycle',
              schema_version: 1,
              event_id: `child:${phase}`,
              session_id: 'terminal-session',
              child_session_id: 'native-child',
              activation_id: 'activation',
              phase,
              label: 'Code review',
              created_at: 2,
            },
          },
        },
      },
    });
  const messages = adapter.getMessages();
  const props = {
    chat: { sessionId: 'terminal-session' },
    sessionType: 'code_pro' as const,
    isUserMessage: (message: Message) => message.role === 'user',
  };
  const view = render(
    <ProgressiveMessageList {...props} messages={messages.slice(0, -1)} isStreamingMessage />,
    { wrapper: IntlTestWrapper }
  );
  expect(compactGroups()[0].querySelector('.codepro-group-heading')).toHaveTextContent(
    'Code review started working'
  );
  view.rerender(<ProgressiveMessageList {...props} messages={messages} isStreamingMessage />);
  await waitFor(() =>
    expect(compactGroups()[0].querySelector('.codepro-group-heading')).toHaveTextContent(
      'Code review ended'
    )
  );
  const process = openProcess();
  expect(process).not.toHaveTextContent('Thinking');
  const records = screen.getByRole('region', { name: 'Tool operation records' });
  expect(
    within(records).getByRole('button', { name: 'Code review started working' })
  ).toBeVisible();
  expect(within(records).getByRole('button', { name: 'Code review ended' })).toBeVisible();
  view.rerender(
    <ProgressiveMessageList {...props} messages={[...messages, terminalMessage('not_available')]} />
  );
  await waitFor(() => expect(process).toHaveAttribute('aria-expanded', 'false'));
  expect(process).toHaveTextContent('Code review ended');
  fireEvent.click(
    within(view.container.querySelector('[data-process-group]') as HTMLElement).getByRole(
      'button',
      { expanded: false }
    )
  );
  const completedRecords = screen.getByRole('region', { name: 'Tool operation records' });
  expect(
    within(completedRecords).getByRole('button', { name: 'Code review started working' })
  ).toBeVisible();
  expect(within(completedRecords).getByRole('button', { name: 'Code review ended' })).toBeVisible();
  expect(view.container.querySelectorAll('[data-subagent-avatar="native-child"]')).toHaveLength(2);
});

describe('work / answer presentation boundary', () => {
  it.each([
    { earlierText: true, finalText: false, notice: true },
    { earlierText: false, finalText: false, notice: true },
    { earlierText: true, finalText: true, notice: false },
    { earlierText: false, finalText: undefined, notice: true },
    { earlierText: true, finalText: undefined, notice: false },
  ])(
    'reports a missing reply without promoting reasoning: %o',
    ({ earlierText, finalText, notice }) => {
      const thought: Message = {
        ...message(2),
        content: [
          {
            type: 'thinking',
            thinking: 'Private reasoning with <|close|>message<|sep|>.',
            signature: '',
          },
        ],
      };
      const terminal = terminalMessage('not_available', { askUser: true });
      terminal.content = terminal.content.map((content) =>
        content.type === 'systemNotification' && isTurnTerminalRecord(content.data)
          ? {
              ...content,
              data: {
                ...content.data,
                status: 'completed',
                visible_text_available: earlierText || finalText === true,
                ...(finalText === undefined ? {} : { last_response_text_available: finalText }),
                report: { ...content.data.report!, outcome: 'completed', recovery_action: 'none' },
              },
            }
          : content
      );
      const trace = [
        sourceUserMessage,
        ...(earlierText
          ? [{ ...message(1), content: [{ type: 'text' as const, text: 'Earlier progress.' }] }]
          : []),
        thought,
        ...(finalText === true
          ? [{ ...message(3), content: [{ type: 'text' as const, text: 'Final reply.' }] }]
          : []),
        terminal,
      ];
      const original = JSON.stringify(trace);
      render(show(trace, false), { wrapper: IntlTestWrapper });
      const missingReply = screen.queryByText(/The model response ended without a final reply/);
      expect(missingReply !== null).toBe(notice);
      if (missingReply) expect(missingReply).toBeVisible();
      expect(screen.queryByText(/Private reasoning with/)).not.toBeInTheDocument();
      expect(screen.queryByText('FAIL')).not.toBeInTheDocument();
      expect(screen.queryByText('PASS')).not.toBeInTheDocument();
      expect(JSON.stringify(trace)).toBe(original);
      if (earlierText) expect(screen.getByText('Earlier progress.')).toBeVisible();
      if (finalText) expect(screen.getByText('Final reply.')).toBeVisible();
    }
  );

  it.each(['error', 'missing'] as const)(
    'does not label %s tool evidence successful just because Harness completed the turn',
    async (result) => {
      const request = toolTransportMessage(2, 'declined-read', 'request');
      const response = toolTransportMessage(3, 'declined-read', 'response');
      response.content = [
        {
          type: 'toolResponse',
          id: 'declined-read',
          toolResult: { status: 'error', error: 'Tool execution was declined.' },
        },
      ];
      const terminal = terminalMessage('not_available');
      terminal.content = terminal.content.map((content) =>
        content.type === 'systemNotification' && isTurnTerminalRecord(content.data)
          ? {
              ...content,
              data: {
                ...content.data,
                session_id: 'phase-session',
                status: 'completed',
                visible_text_available: true,
              },
            }
          : content
      );
      const answer = {
        ...message(4),
        content: [{ type: 'text' as const, text: 'Read was not approved.' }],
      };
      render(
        show(
          [sourceUserMessage, request, ...(result === 'error' ? [response] : []), answer, terminal],
          false
        ),
        { wrapper: IntlTestWrapper }
      );
      await screen.findByText('Read was not approved.');
      expect(screen.queryByText('Completed 1 operations')).not.toBeInTheDocument();
      openTurnHistory();
      openProcess();
      const tool = within(screen.getByRole('region', { name: 'Tool operation records' })).getByRole(
        'button',
        {
          name:
            result === 'error'
              ? /Read file README.md.*Unsuccessful/
              : /Read file README.md.*Unknown status/,
        }
      );
      expect(tool).toBeVisible();
      expect(tool.querySelector('[data-tool-call-id="declined-read"]')).toHaveAttribute(
        'data-tool-phase',
        result === 'error' ? 'error' : 'unknown'
      );
      if (result === 'error') {
        fireEvent.click(tool);
        expect(
          within(screen.getByRole('region', { name: 'Execution result' })).getByText(
            'Tool execution was declined.'
          )
        ).toBeVisible();
      }
      expect(screen.queryByText('Tool call completed')).not.toBeInTheDocument();
    }
  );
  it.each(['separate', 'answer'] as const)(
    'keeps %s reasoning in manually readable work history for a completed ordinary answer',
    async (location) => {
      const thought: Message = {
        ...message(2),
        id: 'ordinary-thought',
        content: [
          { type: 'thinking', thinking: 'Consider the greeting without any tools.', signature: '' },
        ],
      };
      const answer: Message = {
        ...message(3),
        content: [
          ...(location === 'answer' ? thought.content : []),
          { type: 'text', text: 'Hello, how can I help?' },
        ],
      };
      const terminal = terminalMessage('not_available');
      terminal.content = terminal.content.map((content) =>
        content.type === 'systemNotification' && isTurnTerminalRecord(content.data)
          ? {
              ...content,
              data: {
                ...content.data,
                session_id: 'phase-session',
                status: 'completed',
                tool_action_count: 0,
                visible_text_available: true,
              },
            }
          : content
      );
      const trace = [
        sourceUserMessage,
        ...(location === 'separate' ? [thought] : []),
        answer,
        terminal,
      ];
      const view = render(show(trace, false), { wrapper: IntlTestWrapper });
      expect(await screen.findByText('Hello, how can I help?')).toBeVisible();
      const history = view.container
        .querySelector<HTMLElement>('.codepro-group-heading')!
        .closest('button')!;
      expect(history).toHaveAttribute('aria-expanded', 'false');
      expect(
        screen.queryByText('Consider the greeting without any tools.')
      ).not.toBeInTheDocument();
      expect(screen.queryByText('Completed 0 operations')).not.toBeInTheDocument();
      fireEvent.click(history);
      expect(
        screen.queryByText('Consider the greeting without any tools.')
      ).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Reasoning details' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Thinking', expanded: false }));
      const record = view.container.querySelector<HTMLElement>('.codepro-thinking-record')!;
      fireEvent.click(within(record).getByRole('button', { name: 'Thinking', expanded: false }));
      expect(within(record).getByText('Consider the greeting without any tools.')).toBeVisible();
      view.rerender(
        show(
          [...JSON.parse(JSON.stringify(trace)), { ...sourceUserMessage, id: 'next-user' }],
          true
        )
      );
      expect(history).toHaveAttribute('aria-expanded', 'true');
      expect(view.container.querySelector('[data-process-group]')).not.toBeNull();
      expect(screen.getByText('Consider the greeting without any tools.')).toBeVisible();
      expect(screen.getByText('Hello, how can I help?')).toBeVisible();
    }
  );
  it('transports and replays a presentation boundary without sealing the prompt', () => {
    const state: AdapterState = { messages: [], localSteerTextByMessageId: new Map() };
    const data = {
      type: 'codepro_response_phase',
      schema_version: 1,
      event_type: 'response_phase',
      event_id: 'transport-phase',
      session_id: 'phase-session',
      run_id: 'run-1',
      source_user_message_id: 'source-user',
      phase: 'answer',
      created_at: 200,
    };
    const notification = {
      sessionId: 'phase-session',
      update: {
        sessionUpdate: 'status_message' as const,
        status: { type: 'progress' as const, message: '', data },
      },
    };
    const changes = applyGooseSessionNotification(state, notification);
    expect(changes.every((change) => change.type === 'messages')).toBe(true);
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0].created).toBe(200);
    expect(state.messages[0].content[0]).toMatchObject({
      notificationType: 'progressMessage',
      data,
    });
    applyGooseSessionNotification(state, notification, true);
    expect(state.messages).toHaveLength(1);
    applyGooseSessionNotification(state, {
      ...notification,
      update: {
        ...notification.update,
        status: {
          ...notification.update.status,
          data: { ...data, event_id: 'foreign', session_id: 'foreign-session' },
        },
      },
    });
    expect(state.messages).toHaveLength(1);
  });
  const stage = {
    ...message(201),
    content: [{ type: 'text' as const, text: 'Checking the saved changes.' }],
  };
  const answer = {
    ...message(202),
    content: [{ type: 'text' as const, text: 'The result and its limitations.' }],
  };
  const boundary = (source = 'source-user', session = 'phase-session'): Message => ({
    ...message(200),
    content: [
      {
        type: 'systemNotification',
        notificationType: 'progressMessage',
        msg: '',
        data: {
          type: 'codepro_response_phase',
          schema_version: 1,
          event_type: 'response_phase',
          event_id: 'answer-1',
          session_id: session,
          run_id: 'run-1',
          source_user_message_id: source,
          phase: 'answer',
          created_at: 200,
        },
      },
    ],
    metadata: { userVisible: true, agentVisible: false },
  });
  const work = [
    sourceUserMessage,
    stage,
    toolTransportMessage(190, 'read-before-answer', 'request'),
    toolTransportMessage(191, 'read-before-answer', 'response'),
  ];
  const show = (messages: Message[], streaming = true, activeRunId = 'run-1') => (
    <ProgressiveMessageList
      messages={messages}
      sessionType="code_pro"
      chat={{ sessionId: 'phase-session' }}
      activeRunId={activeRunId}
      isUserMessage={(message) => message.role === 'user'}
      isStreamingMessage={streaming}
    />
  );

  it('folds the prior reply only when a retry has a new answer and keeps it retrievable', async () => {
    const retry: Message = { ...sourceUserMessage, id: 'retry',
      metadata: { userVisible: false, agentVisible: true,
        presentation: { afterMessageId: stage.id!, continuation: true, retryOf: sourceUserMessage.id! } } };
    const trace = [sourceUserMessage, stage, retry];
    const view = render(show(trace), { wrapper: IntlTestWrapper });
    expect(screen.getByText('Checking the saved changes.')).toBeVisible();
    view.rerender(show([...trace, boundary('retry'), answer], false));
    expect(await screen.findByText(
      (_, element) => element?.tagName === 'P' && element.textContent === 'The result and its limitations.',
      {}, { timeout: 3000 }
    )).toBeVisible();
    expect(screen.queryByText('Checking the saved changes.')).not.toBeInTheDocument();
    openTurnHistory();
    expect(screen.getByText('Checking the saved changes.')).toBeVisible();
  });

  it('folds stage text with settled work and keeps the answer outside during streaming', async () => {
    const view = render(show(work), { wrapper: IntlTestWrapper });
    expect(screen.getByText('Checking the saved changes.')).toBeVisible();
    view.rerender(show([...work, boundary(), answer]));
    expect(
      await screen.findByText(
        (_, element) =>
          element?.tagName === 'P' && element.textContent === 'The result and its limitations.',
        {},
        { timeout: 3000 }
      )
    ).toBeVisible();
    expect(screen.queryByText('Checking the saved changes.')).not.toBeInTheDocument();
    const whole = openTurnHistory();
    const savedStage = screen.getByText('Checking the saved changes.');
    expect(savedStage).toBeVisible();
    expect(savedStage.closest('[aria-busy="true"]')).toBeNull();
    const toggle = view.container.querySelector('[data-process-group] button')!;
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getByText('Checking the saved changes.')).toBeVisible();
    view.rerender(
      show([
        ...work,
        boundary(),
        {
          ...answer,
          content: [{ type: 'text', text: 'The result and its limitations. More tokens.' }],
        },
      ])
    );
    expect(
      await screen.findByText(
        (_, element) =>
          element?.tagName === 'P' &&
          element.textContent === 'The result and its limitations. More tokens.',
        {},
        { timeout: 3000 }
      )
    ).toBeVisible();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(whole).toHaveAttribute('aria-expanded', 'true');
  });

  it('retains stage-only work in history and keeps the bound answer outside', async () => {
    const view = render(show([sourceUserMessage, stage, boundary(), answer]), {
      wrapper: IntlTestWrapper,
    });
    expect(view.container.querySelector('[data-process-group]')).toBeNull();
    expect(screen.queryByText('Checking the saved changes.')).not.toBeInTheDocument();
    openTurnHistory();
    await waitFor(() => expect(screen.getByText('Checking the saved changes.')).toBeVisible());
    expect(
      await screen.findByText(
        (_, element) =>
          element?.tagName === 'P' && element.textContent === 'The result and its limitations.',
        {},
        { timeout: 3000 }
      )
    ).toBeVisible();
  });

  it('keeps the completed answer without the acceptance reminder in the real list', () => {
    const receipt = terminalMessage('not_available', { askUser: true });
    receipt.content = receipt.content.map(content => content.type === 'systemNotification' && isTurnTerminalRecord(content.data)
      ? { ...content, data: { ...content.data, status: 'completed', tool_action_count: 0,
        report: { ...content.data.report!, outcome: 'completed', recovery_action: 'none', verification_summary: [],
          classification_counts: { confirmed_bug: 0, test_failure: 0, environment_problem: 0, codepro_incomplete: 0, unverified: 1 } } } }
      : content);
    render(show([sourceUserMessage, { ...message(1), content: [{ type: 'text', text: 'All tests passed.' }] }, receipt], false), { wrapper: IntlTestWrapper });
    expect(screen.queryByTestId('acceptance-unverified')).not.toBeInTheDocument();
    expect(screen.getByText('All tests passed.')).toBeVisible();
  });

  it.each(
    (['cancelled', 'failed', 'interrupted'] as const).flatMap((status) =>
      [false, true].map((withTools) => ({ status, withTools }))
    )
  )(
    'keeps the bound $status receipt outside retrievable stage history (tools: $withTools)',
    async ({ status, withTools }) => {
      const terminal = terminalMessage('not_available');
      terminal.content = terminal.content.map((content) =>
        content.type === 'systemNotification' && isTurnTerminalRecord(content.data)
          ? { ...content, data: { ...content.data, session_id: 'phase-session', status } }
          : content
      );
      terminal.content.push({ type: 'text', text: 'Stopped here; verification is incomplete.' });
      const trace = withTools ? [...work, terminal] : [sourceUserMessage, stage, terminal];
      const original = JSON.stringify(trace);
      const view = render(show(trace), { wrapper: IntlTestWrapper });
      expect(screen.queryByText('Checking the saved changes.')).not.toBeInTheDocument();
      const history = openTurnHistory();
      expect(screen.getByText('Checking the saved changes.')).toBeVisible();
      expect(
        await screen.findByText(
          (_, element) =>
            element?.tagName === 'P' &&
            element.textContent === 'Stopped here; verification is incomplete.'
        )
      ).toBeVisible();
      if (withTools) {
        openProcess();
        expect(
          view.container.querySelector('[data-tool-call-id="read-before-answer"]')
        ).not.toBeNull();
      } else expect(view.container.querySelector('[data-process-group]')).toBeNull();
      view.rerender(show(JSON.parse(original), false));
      expect(history).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByText('Checking the saved changes.')).toBeVisible();
      expect(screen.getByText('Stopped here; verification is incomplete.')).toBeVisible();
      expect(JSON.stringify(trace)).toBe(original);
    }
  );

  it('leaves model Git steps in chat but excludes manual Git steps on replay', () => {
    const call = (index: number, id: string, direct: boolean) => {
      const request = toolTransportMessage(index, id, 'request');
      request.content = request.content.map(part => ({
        ...part, toolCall: { name: 'git__git_stage', arguments: {} },
        _meta: { goose: { directToolCall: direct } },
      }));
      return [request, toolTransportMessage(index + 1, id, 'response')];
    };
    const view = render(show([sourceUserMessage, ...call(190, 'model', false),
      ...call(192, 'manual', true)], false), { wrapper: IntlTestWrapper });
    openProcess();
    expect(view.container.querySelector('[data-tool-call-id="model"]')).not.toBeNull();
    expect(view.container.querySelector('[data-tool-call-id="manual"]')).toBeNull();
  });

  it('keeps the final reply visible after a direct panel action on replay', async () => {
    const direct = toolTransportMessage(210, 'panel-action', 'request');
    direct.content = direct.content.map(part => ({
      ...part, _meta: { goose: { directToolCall: true } },
    }));
    const terminal = terminalMessage('not_available');
    terminal.content = terminal.content.map(part =>
      part.type === 'systemNotification' && isTurnTerminalRecord(part.data)
        ? { ...part, data: { ...part.data, session_id: 'phase-session', status: 'completed',
            last_response_text_available: true } }
        : part
    );
    const panel = [direct, toolTransportMessage(211, 'panel-action', 'response')];
    const view = render(show([...work, boundary(), answer, ...panel, terminal], false), {
      wrapper: IntlTestWrapper,
    });
    expect(await screen.findByText('The result and its limitations.')).toBeVisible();
    expect(screen.queryByText('Checking the saved changes.')).not.toBeInTheDocument();
    view.rerender(show([...work, boundary(), answer, terminal, ...panel], false));
    expect(screen.getByText('The result and its limitations.')).toBeVisible();
    expect(screen.queryByText('Checking the saved changes.')).not.toBeInTheDocument();
  });

  it('does not let an older terminal hide an active run or a later tool request', () => {
    const terminal = terminalMessage('not_available');
    terminal.content = terminal.content.map((content) =>
      content.type === 'systemNotification' && isTurnTerminalRecord(content.data)
        ? { ...content, data: { ...content.data, session_id: 'phase-session' } }
        : content
    );
    const view = render(show([...work, terminal], true, 'new-run'), {
      wrapper: IntlTestWrapper,
    });
    expect(view.container.querySelector('.codepro-turn-history')).toBeNull();
    view.rerender(show([...work, terminal, toolTransportMessage(210, 'later', 'request')]));
    expect(view.container.querySelector('.codepro-turn-history')).toBeNull();
  });

  it.each([
    ['different-user', 'phase-session'],
    ['source-user', 'different-session'],
  ])('does not fold for a boundary belonging to %s / %s', (source, session) => {
    const view = render(show([...work, boundary(source, session), answer]), {
      wrapper: IntlTestWrapper,
    });
    expect(view.container.querySelector('.codepro-turn-history')).toBeNull();
    expect(screen.getByText('Checking the saved changes.')).toBeVisible();
  });

  it('does not infer an answer boundary from done prose or idle transport', () => {
    const view = render(show([...work, answer], false), { wrapper: IntlTestWrapper });
    expect(view.container.querySelector('.codepro-turn-history')).toBeNull();
    expect(screen.getByText('Checking the saved changes.')).toBeVisible();
  });

  it('ignores a stale answer boundary when the host identifies a different active run', () => {
    const view = render(show([...work, boundary(), answer], true, 'run-2'), {
      wrapper: IntlTestWrapper,
    });
    expect(view.container.querySelector('.codepro-turn-history')).toBeNull();
    expect(screen.getByText('Checking the saved changes.')).toBeVisible();
  });

  it('reopens execution presentation if an actual later tool request arrives', () => {
    const view = render(
      show([...work, boundary(), answer, toolTransportMessage(210, 'later-action', 'request')]),
      { wrapper: IntlTestWrapper }
    );
    expect(view.container.querySelector('.codepro-turn-history')).toBeNull();
    expect(screen.getByText('Checking the saved changes.')).toBeVisible();
  });

  it('keeps steering and earlier prose visible in order when work settles', async () => {
    const steer = {
      ...sourceUserMessage,
      id: 'steer-user',
      content: [{ type: 'text' as const, text: 'Immediate supplementary requirement.' }],
      metadata: { ...sourceUserMessage.metadata, steer: true },
    };
    const second = { ...steer, id: 'second-steer', content: [{ type: 'text' as const, text: 'One more detail.' }] };
    const view = render(show([...work, steer, second]), { wrapper: IntlTestWrapper });
    expect(screen.getByText('Immediate supplementary requirement.')).toBeVisible();
    view.rerender(show([...work, steer, second, boundary(), answer]));
    const earlier = screen.getByText('Checking the saved changes.');
    const first = screen.getByText('Immediate supplementary requirement.');
    const last = screen.getByText('One more detail.');
    expect(earlier).toBeVisible();
    expect(first).toBeVisible();
    expect(last).toBeVisible();
    expect(earlier.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(first.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(view.container.querySelectorAll('[data-chat-turn-id]')).toHaveLength(1);
    expect(last.closest('[data-turn-process-summary]')).toBeNull();
    view.rerender(
      show([
        ...work,
        steer,
        second,
        boundary(),
        answer,
        {
          ...sourceUserMessage,
          id: 'queued-next',
          content: [{ type: 'text', text: 'The next independent request.' }],
        },
      ])
    );
    expect(screen.getByText('The next independent request.')).toBeVisible();
    expect(
      await screen.findByText(
        (_, element) =>
          element?.tagName === 'P' && element.textContent === 'The result and its limitations.',
        {},
        { timeout: 3000 }
      )
    ).toBeVisible();
  });

  it('replays the same presentation without treating the boundary as a terminal', () => {
    const trace = JSON.parse(JSON.stringify([...work, boundary(), answer])) as Message[];
    const view = render(show(trace, false), { wrapper: IntlTestWrapper });
    expect(screen.getByRole('button', { name: /^Work history/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(screen.queryByText('Checking the saved changes.')).not.toBeInTheDocument();
    openTurnHistory();
    expect(screen.getByText('Checking the saved changes.')).toBeVisible();
    expect(view.container.querySelector('[data-process-group] button')).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === 'P' && element.textContent === 'The result and its limitations.'
      )
    ).toBeVisible();
    expect(screen.queryByText('Completed 1 operations')).not.toBeInTheDocument();
  });
});

describe('CodePro ordinary tool message presentation', () => {
  it('moves from live thinking to file generation without leaving an updating thought badge', () => {
    vi.useFakeTimers({
      toFake: [
        'setTimeout',
        'clearTimeout',
        'performance',
        'requestAnimationFrame',
        'cancelAnimationFrame',
      ],
    });
    try {
      const thought: Message = {
        ...message(1),
        id: 'live-thought',
        content: [
          { type: 'thinking', thinking: 'Inspecting the requested project.', signature: '' },
        ],
      };
      const preview: Message = {
        ...message(2),
        id: 'preview',
        content: [
          {
            type: 'toolRequest',
            id: 'write-preview',
            toolCall: {
              status: 'success',
              value: {
                name: 'write',
                arguments: { path: 'app.js', content: 'one\ntwo\n', __inputPreview: true },
              },
            },
          },
        ],
      };
      const show = (generating: boolean) => (
        <ProgressiveMessageList
          messages={generating ? [thought, preview] : [thought]}
          sessionType="code_pro"
          chat={{ sessionId: 'live-progress' }}
          isUserMessage={() => false}
          isStreamingMessage
          activeToolCallIds={generating ? ['write-preview'] : []}
          thinkingActivity={
            generating ? undefined : { messageId: 'live-thought', receivedAt: Date.now() }
          }
        />
      );
      const view = render(show(false), { wrapper: IntlTestWrapper });
      expect(screen.getByRole('button', { name: 'Thinking (updating)' })).toHaveAttribute(
        'aria-expanded',
        'false'
      );
      view.rerender(show(true));
      expect(screen.queryByRole('button', { name: 'Thinking (updating)' })).toBeNull();
      expect(view.container.querySelectorAll('[data-process-group]')).toHaveLength(1);
      act(() => vi.advanceTimersByTime(1000));
      expect(screen.queryByRole('button', { name: 'Thinking (updating)' })).toBeNull();
      expect(screen.queryByText('Inspecting the requested project.')).not.toBeInTheDocument();
      expect(screen.getByText('Generating app.js, 2 lines received — not saved yet')).toBeVisible();
      expect(screen.queryByText('Wrote file app.js')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
  it.each(['code_pro', 'sub_agent', 'user'] as const)(
    'keeps compact history and expanded details stable when loading resolves to %s',
    (sessionType) => {
      const messages = [
        toolTransportMessage(1, 'hydrating-call-' + sessionType, 'request'),
        toolTransportMessage(2, 'hydrating-call-' + sessionType, 'response'),
      ];
      const props = {
        messages,
        chat: { sessionId: 'hydrating-' + sessionType },
        isUserMessage: (item: Message) => item.role === 'user',
      };
      const view = render(<ProgressiveMessageList {...props} />, { wrapper: IntlTestWrapper });
      fireEvent.click(
        within(view.container.querySelector('[data-process-group]') as HTMLElement).getByRole(
          'button',
          { expanded: false }
        )
      );
      const toggle = screen.getByRole('button', {
        name: 'Read file README.md Tool call completed',
      });
      const file = screen.getByRole('button', { name: 'README.md' });
      expect(toggle.contains(file)).toBe(false);
      const group = toggle.closest('[data-testid="message-container"]')!;
      fireEvent.click(toggle);
      const before = group.innerHTML;
      view.rerender(<ProgressiveMessageList {...props} sessionType={sessionType} />);
      expect(screen.getByRole('button', { name: 'Read file README.md Tool call completed' })).toBe(
        toggle
      );
      expect(screen.getByRole('button', { name: 'README.md' })).toBe(file);
      expect(toggle.querySelector('[data-tool-call-id]')).toHaveAttribute(
        'data-tool-phase',
        'success'
      );
      expect(group.innerHTML).toBe(before);
      expect(group.querySelector('button')).toHaveAttribute('aria-expanded', 'true');
    }
  );

  it.each([
    ['strategy_selected', 'completed'],
    ['plan_created', 'completed'],
    ['plan_updated', 'completed'],
    ['plan_created', 'running'],
    ['plan_updated', 'running'],
  ] as const)(
    'hides projected %s %s cards over ACP but preserves distinct failed events',
    (eventType, status) => {
      const props = {
        sessionType: 'code_pro' as const,
        chat: { sessionId: 'strategy' },
        isUserMessage: (item: Message) => item.role === 'user',
      };
      const event = activity({
        event_type: eventType,
        status,
        title: 'Routing bookkeeping',
      });
      const state: AdapterState = { messages: [], localSteerTextByMessageId: new Map() };
      const receive = (data: ActivityEvent) =>
        applyGooseSessionNotification(state, {
          sessionId: data.session_id,
          update: {
            sessionUpdate: 'status_message',
            status: { type: 'progress', message: data.title, data },
          },
        });
      receive(event);
      const view = render(<ProgressiveMessageList {...props} messages={[...state.messages]} />, {
        wrapper: IntlTestWrapper,
      });
      expect(screen.queryByTestId('message-container')).not.toBeInTheDocument();
      receive({ ...event, event_id: 'failed-event', status: 'failed' });
      expect(state.messages).toHaveLength(2);
      view.rerender(<ProgressiveMessageList {...props} messages={[...state.messages]} />);
      expect(screen.getByTestId('message-container')).toBeInTheDocument();
    }
  );
  it.each([false, true])(
    'separates internal checks from action counts, accepted later: %s',
    (accepted) => {
      // 20261008_20: two rejected coverage submissions, then an accepted submission.
      // No error-text matching: the same presentation also applies to an unrecovered rejection.
      const calls = [
        {
          id: 'call_38st80zs',
          name: 'task_contract',
          operation: 'propose_coverage',
          error: 'no selected successful action changed target; duplicate requirement coverage',
        },
        {
          id: 'call_pk85na9t',
          name: 'task_contract',
          operation: 'propose_coverage',
          error: 'duplicate requirement coverage',
        },
        ...(accepted
          ? [
              {
                id: 'call_u3mas6qd',
                name: 'task_contract',
                operation: 'propose_coverage',
                error: '',
              },
            ]
          : []),
        {
          id: 'real-shell-failure',
          name: 'developer__shell',
          operation: '',
          error: 'test process exited 1',
        },
      ];
      const trace = calls.flatMap((call, index): Message[] => [
        {
          ...toolTransportMessage(index * 2, call.id, 'request'),
          content: [
            {
              type: 'toolRequest',
              id: call.id,
              toolCall: {
                status: 'success',
                value: {
                  name: call.name,
                  arguments: { operation: call.operation },
                },
              },
            },
          ],
        },
        {
          ...toolTransportMessage(index * 2 + 1, call.id, 'response'),
          content: [
            {
              type: 'toolResponse',
              id: call.id,
              toolResult: call.error
                ? { status: 'error', error: call.error }
                : {
                    status: 'success',
                    value: {
                      content: [
                        { type: 'text', text: '{"status":"completion_accepted","completed":true}' },
                      ],
                    },
                  },
            },
          ],
        },
      ]);
      render(
        <ProgressiveMessageList
          messages={trace}
          sessionType="code_pro"
          chat={{ sessionId: `check-history-${accepted}` }}
          isUserMessage={(item) => item.role === 'user'}
        />,
        { wrapper: IntlTestWrapper }
      );
      const group = compactGroups()[0].querySelector('.codepro-group-heading')!;
      expect(group).toHaveTextContent('Run command');
      expect(group).not.toHaveTextContent('Completed');
      expect(group).not.toHaveTextContent('unsuccessful');
      expect(screen.queryByText(/Completed .*other operation/)).not.toBeInTheDocument();
      openProcess();
      const rejections = screen.getAllByRole('button', {
        name: /Check delivery evidence\s*Not accepted, view details/,
      });
      expect(rejections).toHaveLength(2);
      fireEvent.click(rejections[1]);
      expect(
        within(screen.getByRole('region', { name: 'Execution result' })).getByText(
          'duplicate requirement coverage'
        )
      ).toBeVisible();
      expect(screen.getByText('Unsuccessful')).toBeVisible();
      expect(
        compactGroups()[0].querySelector('[data-tool-call-id="real-shell-failure"]')
      ).toHaveAttribute('data-tool-phase', 'error');
    }
  );

  // EDU-0924-1125: ordinary Change traffic uses wrapped toolCall/toolResult,
  // not ActivityEvent. Keep its request identities and envelope shape; shorten
  // the todo/tree payloads and remove local paths from this replay fixture.
  const changeTrace: Message[] = [
    {
      ...toolTransportMessage(1, 'call_1sa30kcc', 'request'),
      content: [
        {
          type: 'toolRequest',
          id: 'call_1sa30kcc',
          toolCall: {
            status: 'success',
            value: { name: 'todo__todo_write', arguments: { content: '- [ ] Inspect enrollment' } },
          },
        },
      ],
    },
    {
      ...toolTransportMessage(2, 'call_1sa30kcc', 'response'),
      content: [
        {
          type: 'toolResponse',
          id: 'call_1sa30kcc',
          toolResult: {
            status: 'success',
            value: {
              isError: false,
              content: [],
              structuredContent: {
                codepro_plan: {
                  binding: {
                    session_id: 'ordinary-change',
                    run_id: 'run-edu',
                    requirement_revision: 1,
                  },
                  request_id: 'call_1sa30kcc',
                  content: '- [-] Build backend\n- [ ] Build frontend',
                },
              },
            },
          },
        },
      ],
    },
    {
      ...toolTransportMessage(3, 'call_xaav2ft9', 'request'),
      content: [
        {
          type: 'toolRequest',
          id: 'call_xaav2ft9',
          toolCall: {
            status: 'success',
            value: { name: 'tree', arguments: { path: 'fixture', depth: 3 } },
          },
        },
      ],
    },
    toolTransportMessage(4, 'call_xaav2ft9', 'response'),
    toolTransportMessage(5, 'read-followup', 'request'),
    toolTransportMessage(6, 'read-followup', 'response'),
  ] as Message[];

  const renderTrace = (messages: Message[], active: string[] = []) => (
    <ProgressiveMessageList
      messages={messages}
      sessionType="code_pro"
      chat={{ sessionId: 'ordinary-change' }}
      isUserMessage={(item) => item.role === 'user'}
      isStreamingMessage={active.length > 0}
      activeToolCallIds={active}
      maxVisibleMessages={400}
      showLoadingThreshold={400}
    />
  );

  it('preserves all thoughts in the combined process while hiding successful internal discovery', () => {
    const thought = (index: number, text: string): Message => ({
      ...message(index),
      content: [{ type: 'thinking', thinking: text, signature: '' }],
    });
    const discovery = toolTransportMessage(3, 'discovery', 'request');
    const request = discovery.content[0];
    if (request.type !== 'toolRequest') throw Error('Expected tool request');
    request.toolCall = {
      status: 'success',
      value: { name: 'search_mcp_tools', arguments: { query: 'web_fetch' } },
    };
    const records = [
      thought(1, 'First thought.'),
      thought(2, 'Continued thought.'),
      discovery,
      toolTransportMessage(4, 'discovery', 'response'),
      thought(5, 'After discovery.'),
    ];
    const original = structuredClone(records);
    render(renderTrace(records, ['discovery']), { wrapper: IntlTestWrapper });
    expect(compactGroups()).toHaveLength(1);
    openProcess();
    expect(screen.queryByText('Find available tools')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reasoning details' })).toBeNull();
    const region = screen.getByRole('region', { name: 'Tool operation records' });
    const thoughts = within(region).getAllByRole('button', { name: 'Thinking', expanded: false });
    expect(thoughts).toHaveLength(3);
    for (const thought of thoughts) fireEvent.click(thought);
    expect(compactGroups()[0].querySelector('.codepro-operation-details')?.className).not.toMatch(
      /max-h-|overflow-y-auto|overflow-y-scroll/
    );
    for (const text of ['First thought.', 'Continued thought.', 'After discovery.'])
      expect(screen.getByText(text)).toBeVisible();
    expect(records).toEqual(original);
  });

  it('[retest-20261016] keeps whitespace and thinking between tool batches in one live collapsible group', async () => {
    const first = toolTransportMessage(1, 'first-batch', 'request');
    first.content.push({ type: 'text', text: '  \n ' });
    const thinking: Message = {
      ...message(3),
      content: [
        { type: 'thinking', thinking: 'Checking the next files.', signature: '' },
        { type: 'text', text: '' },
      ],
    };
    const records = [
      first,
      toolTransportMessage(2, 'first-batch', 'response'),
      thinking,
      toolTransportMessage(4, 'second-batch', 'request'),
    ];
    const view = render(renderTrace(records, ['second-batch']), { wrapper: IntlTestWrapper });
    expect(view.container.querySelectorAll('[data-process-group]')).toHaveLength(1);
    const toggle = compactGroups()[0].querySelector('button')!;
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getAllByTestId('tool-message-group')).toHaveLength(1);
    fireEvent.click(toggle);
    view.rerender(
      renderTrace(
        [
          first,
          toolTransportMessage(2, 'first-batch', 'response'),
          message(3),
          toolTransportMessage(4, 'second-batch', 'request'),
        ],
        ['second-batch']
      )
    );
    await waitFor(() =>
      expect(view.container.querySelectorAll('[data-process-group]')).toHaveLength(2)
    );
    expect(screen.getByText('message 3')).toBeVisible();
  });

  it('does not split tools at invisible host plan updates or standalone whitespace', () => {
    const context: Message = {
      ...message(3),
      content: [
        {
          type: 'systemNotification',
          notificationType: 'progressMessage',
          msg: '',
          data: {
            type: 'codepro_plan_context',
            schema_version: 1,
            event_id: 'between-reads',
            session_id: 'ordinary-change',
            selected: {
              session_id: 'ordinary-change',
              run_id: 'run',
              requirement_revision: 1,
            },
            plan: null,
          },
        },
      ],
    };
    const records = [
      toolTransportMessage(1, 'read-one', 'request'),
      toolTransportMessage(2, 'read-one', 'response'),
      context,
      { ...message(4), content: [{ type: 'text' as const, text: '  \n ' }] },
      toolTransportMessage(5, 'read-two', 'request'),
    ];
    render(renderTrace(records, ['read-two']), { wrapper: IntlTestWrapper });
    expect(compactGroups()).toHaveLength(1);
    openProcess();
    expect(screen.getAllByTestId('tool-message-group')).toHaveLength(1);
  });

  it('[retest-20261016] hides successful agent discovery while retaining public prose, pending calls and errors', async () => {
    const request: Message = {
      ...toolTransportMessage(1, 'agent-status', 'request'),
      content: [
        {
          type: 'toolRequest',
          id: 'agent-status',
          toolCall: { name: 'list_agents', arguments: {} },
        },
        { type: 'text', text: 'Public progress stays visible.' },
      ],
    };
    const success = toolTransportMessage(2, 'agent-status', 'response');
    const view = render(renderTrace([request, success]), { wrapper: IntlTestWrapper });
    expect(screen.getByText('Public progress stays visible.')).toBeVisible();
    expect(view.container.querySelectorAll('.goose-message-tool')).toHaveLength(0);
    view.rerender(renderTrace([{ ...request, content: request.content.slice(0, 1) }, success]));
    expect(view.container.querySelectorAll('.goose-message-tool')).toHaveLength(0);
    expect(screen.queryByText('Public progress stays visible.')).toBeNull();
    view.rerender(renderTrace([request], ['agent-status']));
    await waitFor(() =>
      expect(view.container.querySelector('[data-process-group] button')).not.toBeNull()
    );
    openProcess();
    await waitFor(() =>
      expect(view.container.querySelectorAll('.goose-message-tool')).toHaveLength(1)
    );
    const failure: Message = {
      ...success,
      content: [
        {
          type: 'toolResponse',
          id: 'agent-status',
          toolResult: { status: 'error', error: 'Fixture status lookup failed' },
        },
      ],
    };
    view.rerender(renderTrace([request, failure]));
    await screen.findByText('Public progress stays visible.');
    openProcess();
    expect(view.container.querySelectorAll('.goose-message-tool')).toHaveLength(1);
    expect(screen.getByText('Public progress stays visible.')).toBeVisible();
  });

  it('reuses a host-bound plan across inputs, isolates new tasks and stops animation while idle', () => {
    const activePlan = { ...changeTrace[0] };
    activePlan.content = [
      {
        type: 'toolRequest',
        id: 'call_1sa30kcc',
        toolCall: {
          status: 'success',
          value: {
            name: 'todo__todo_write',
            arguments: {
              content: '- [-] Build backend\n- [ ] Build frontend',
            },
          },
        },
      },
    ];
    const context: Message = {
      ...message(0),
      content: [
        {
          type: 'systemNotification',
          notificationType: 'progressMessage',
          msg: '',
          data: {
            type: 'codepro_plan_context',
            schema_version: 1,
            event_id: 'select-edu',
            session_id: 'ordinary-change',
            selected: { session_id: 'ordinary-change', run_id: 'run-edu', requirement_revision: 1 },
            plan: null,
          },
        },
      ],
    };
    const trace = [sourceUserMessage, context, activePlan];
    const dock = (messages: Message[], running = true, activeRunId = 'run-edu') => (
      <CodeProPlanDock
        sessionId="ordinary-change"
        activeRunId={activeRunId}
        messages={messages}
        running={running}
      />
    );
    const view = render(dock(trace), { wrapper: IntlTestWrapper });
    expect(screen.queryByTestId('plan-dock')).not.toBeInTheDocument();
    trace.push(changeTrace[1]);
    view.rerender(dock([...trace]));
    const plan = screen.getByTestId('work-plan');
    expect(plan).not.toHaveAttribute('open');
    expect(plan.querySelector('[aria-label="In progress"]')).not.toBeNull();
    expect(plan.querySelectorAll('.animate-spin')).toHaveLength(1);
    fireEvent.click(plan.querySelector('summary')!);
    expect(plan).toHaveAttribute('open');
    const updated = structuredClone(changeTrace[1]);
    const response = updated.content[0];
    if (response.type !== 'toolResponse') throw new Error('Expected plan receipt');
    const value = response.toolResult.value as {
      structuredContent: { codepro_plan: { content: string; request_id: string } };
    };
    response.id = 'plan-update';
    value.structuredContent.codepro_plan.request_id = 'plan-update';
    value.structuredContent.codepro_plan.content = '- [x] Build backend\n- [-] Build frontend';
    const nextRequest = structuredClone(activePlan);
    if (nextRequest.content[0].type !== 'toolRequest') throw new Error('Expected plan call');
    nextRequest.content[0].id = 'plan-update';
    trace.push(nextRequest, updated);
    view.rerender(dock([...trace]));
    expect(screen.getByTestId('work-plan')).toBe(plan);
    expect(plan).toHaveAttribute('open');
    expect(plan.querySelector('summary')).toHaveTextContent('1 done · 1 in progress · 0 pending');
    expect(plan.querySelector('li')?.className).not.toContain('line-through');
    // Native todo updates increment the projected revision on the same run.
    const binding = { session_id: 'ordinary-change', run_id: 'run-edu', requirement_revision: 2 };
    trace.push({
      ...context,
      content: [
        {
          type: 'systemNotification',
          notificationType: 'progressMessage',
          msg: '',
          data: {
            type: 'codepro_plan_context',
            schema_version: 1,
            event_id: 'native-update',
            session_id: 'ordinary-change',
            selected: binding,
            plan: {
              binding,
              request_id: 'native-plan-2',
              content: '[x] Build backend\n[-] Build frontend',
            },
          },
        },
      ],
    });
    view.rerender(dock([...trace]));
    expect(screen.getByTestId('work-plan')).toBe(plan);
    expect(plan).toHaveAttribute('open');
    view.rerender(dock([...trace], false));
    expect(plan.querySelectorAll('.animate-spin')).toHaveLength(0);
    view.rerender(dock([...trace, { ...sourceUserMessage, id: 'next-turn' }]));
    expect(plan.querySelectorAll('.animate-spin')).toHaveLength(1);
    view.rerender(dock(trace, true, 'question-prompt'));
    expect(plan.querySelectorAll('.animate-spin')).toHaveLength(0);
    const newTask: Message = {
      ...context,
      content: [
        {
          type: 'systemNotification',
          notificationType: 'progressMessage',
          msg: '',
          data: {
            type: 'codepro_plan_context',
            schema_version: 1,
            event_id: 'select-app',
            session_id: 'ordinary-change',
            selected: { session_id: 'ordinary-change', run_id: 'run-app', requirement_revision: 1 },
            plan: null,
          },
        },
      ],
    };
    view.rerender(dock([...trace, newTask, changeTrace[1]], true, 'run-app'));
    expect(screen.queryByTestId('plan-dock')).not.toBeInTheDocument();
  });

  it('shows action labels and preserves detail expansion on live input and history replay', () => {
    const view = render(renderTrace(changeTrace), { wrapper: IntlTestWrapper });
    const group = compactGroups()[0];
    expect(screen.queryByTestId('work-plan')).not.toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'Completed 1 operation Read 1 file' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(group.querySelector('.codepro-operation-details')).toHaveClass(
      'codepro-operation-details'
    );
    view.rerender(renderTrace(JSON.parse(JSON.stringify(changeTrace))));
    expect(compactGroups()[0].querySelector('button')).toHaveAttribute('aria-expanded', 'true');
    expect(group.querySelectorAll('.goose-message-tool')).toHaveLength(2);
    expect(screen.queryByText(/Tool records 2/)).not.toBeInTheDocument();
    view.unmount();
    render(renderTrace(JSON.parse(JSON.stringify(changeTrace))), { wrapper: IntlTestWrapper });
    expect(compactGroups()[0].querySelector('button')).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps public stage text outside collapsed execution and retains failure details inside it', () => {
    const stage = {
      ...message(5),
      content: [
        { type: 'text', text: 'I found the configuration issue; next I will validate it.' },
      ],
    } as Message;
    const privateThinking = {
      ...message(5),
      id: 'private-thought',
      content: [
        { type: 'thinking', thinking: 'private reasoning must not be shown', signature: '' },
      ],
    } as Message;
    const failed = toolTransportMessage(7, 'failed-call', 'response');
    failed.content = [
      {
        type: 'toolResponse',
        id: 'failed-call',
        toolResult: { status: 'error', error: 'Permission rejected' },
      },
    ];
    const running = toolTransportMessage(8, 'running-call', 'request');
    running.content = [
      {
        type: 'toolRequest',
        id: 'running-call',
        toolCall: {
          status: 'success',
          value: { name: 'developer__shell', arguments: { command: 'npm.cmd test' } },
        },
      },
    ];
    render(
      renderTrace(
        [
          ...changeTrace,
          privateThinking,
          stage,
          toolTransportMessage(6, 'failed-call', 'request'),
          failed,
          running,
        ],
        ['running-call']
      ),
      { wrapper: IntlTestWrapper }
    );
    expect(
      screen.getByText(stage.content[0].type === 'text' ? stage.content[0].text : '')
    ).toBeVisible();
    expect(screen.queryByText('private reasoning must not be shown')).not.toBeInTheDocument();
    expect(screen.queryByText('npm.cmd test')).not.toBeInTheDocument();
    expect(screen.queryByText('Permission rejected')).not.toBeInTheDocument();
    const currentProcess = compactGroups()[1];
    expect(currentProcess.querySelector('.codepro-group-heading')).toHaveTextContent(
      'Running: Run command npm.cmd test'
    );
    expect(currentProcess.querySelector('.codepro-group-heading')).not.toHaveTextContent(
      'Completed'
    );
    openProcess(currentProcess);
    expect(screen.getByText('Unsuccessful')).toBeVisible();
    expect(currentProcess.querySelector('[data-tool-call-id="failed-call"]')).toHaveAttribute(
      'data-tool-phase',
      'error'
    );
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Tool operation records' })).getByRole('button', {
        name: /Run command/,
      })
    );
    expect(screen.getByText('npm.cmd test')).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Completed 1 operation Read 1 file' })
    ).toHaveAttribute('aria-expanded', 'false');
    expect(compactGroups()).toHaveLength(2);
  });

  it('stops sweeping a finished group with an earlier failure when a steer starts new work', () => {
    const failed = toolTransportMessage(2, 'lookup', 'response');
    failed.content = [{
      type: 'toolResponse', id: 'lookup',
      toolResult: { status: 'success', value: { content: [], isError: true } },
    }];
    const check = toolTransportMessage(3, 'check', 'request');
    check.content = [{
      type: 'toolRequest', id: 'check',
      toolCall: { status: 'success', value: { name: 'git_push_preview', arguments: {} } },
    }];
    const steer: Message = {
      ...sourceUserMessage, id: 'steer-now', created: 5,
      metadata: { ...sourceUserMessage.metadata, steer: true },
    };
    render(renderTrace([
      sourceUserMessage, toolTransportMessage(1, 'lookup', 'request'), failed, check,
      toolTransportMessage(4, 'check', 'response'), steer,
      toolTransportMessage(6, 'next', 'request'),
    ], ['next']), { wrapper: IntlTestWrapper });
    const [previous, current] = compactGroups();
    expect(previous.querySelector('.codepro-group-heading')).not.toHaveClass('codepro-running-label');
    expect(current.querySelector('.codepro-group-heading')).toHaveClass('codepro-running-label');
    fireEvent.click(within(previous).getByRole('button', { name: 'Check remote branch' }));
    expect(screen.getByText('Unsuccessful')).toBeVisible();
  });

  it('includes unsuccessful receipts beside successful work in a mixed group', () => {
    const failed = toolTransportMessage(7, 'failed-call', 'response');
    failed.content = [
      {
        type: 'toolResponse',
        id: 'failed-call',
        toolResult: { status: 'success', value: { content: [], isError: true } },
      },
    ];
    render(
      renderTrace([...changeTrace, toolTransportMessage(6, 'failed-call', 'request'), failed]),
      { wrapper: IntlTestWrapper }
    );
    const toggle = screen.getByRole('button', {
      name: 'Read file README.md',
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getByText('Unsuccessful')).toBeVisible();
  });

  it('shows a hundred action labels in one bounded scroll region without opening code', () => {
    const records = Array.from({ length: 100 }, (_, index) => [
      toolTransportMessage(index * 2, `read-${index}`, 'request'),
      toolTransportMessage(index * 2 + 1, `read-${index}`, 'response'),
    ]).flat();
    render(renderTrace(records), { wrapper: IntlTestWrapper });
    const toggle = screen.getByRole('button', { name: 'Read 1 file' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // Radix reads animation styles on mount. Avoid 100 full jsdom style passes
    // for identical hidden detail shells while opening this group.
    const readStyle = window.getComputedStyle.bind(window);
    let hiddenStyle: ReturnType<typeof readStyle> | undefined;
    const styles = vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
      if (!pseudo && element.matches('div[hidden][data-state="closed"]')) {
        return (hiddenStyle ??= readStyle(element));
      }
      return readStyle(element, pseudo);
    });
    try {
      fireEvent.click(toggle);
    } finally {
      styles.mockRestore();
    }
    const region = compactGroups()[0].querySelector('.codepro-operation-details')!;
    expect(region).toHaveClass('codepro-operation-details');
    expect(region.querySelectorAll('.goose-message-tool')).toHaveLength(100);
    expect(region.querySelector('[aria-expanded="true"]')).toBeNull();
  }, process.platform === 'win32' ? 45_000 : undefined);
});

describe('ProgressiveMessageList TurnTerminal retry actions', () => {
  it.each([
    { status: 'cancelled', stopped: true, userRequested: false },
    { status: 'interrupted', stopped: false, userRequested: false },
    { status: 'interrupted', stopped: true, userRequested: true },
  ] as const)(
    'projects the stop receipt for $status with explicit stop $userRequested',
    ({ status, stopped, userRequested }) => {
      const terminal = terminalMessage('not_available');
      terminal.content = terminal.content.map((content) =>
        content.type === 'systemNotification' && isTurnTerminalRecord(content.data)
          ? { ...content, data: { ...content.data, status, user_requested_stop: userRequested } }
          : content
      );
      const trace = [sourceUserMessage, terminal];
      const original = JSON.stringify(trace);
      const view = render(
        <ProgressiveMessageList
          messages={trace}
          chat={{ sessionId: 'terminal-session' }}
          isUserMessage={(item) => item.role === 'user'}
        />,
        { wrapper: IntlTestWrapper }
      );
      if (stopped) expect(screen.getByRole('status')).toHaveTextContent('Stopped');
      else expect(screen.queryByText('Stopped')).not.toBeInTheDocument();
      expect(screen.queryByText(/Stopped at your request/)).not.toBeInTheDocument();
      expect(screen.getAllByTestId('message-container')).toHaveLength(1);
      expect(JSON.stringify(trace)).toBe(original);

      terminal.content.push({ type: 'text', text: '已记下当前进度。' });
      view.rerender(
        <ProgressiveMessageList
          messages={[sourceUserMessage, { ...terminal }]}
          chat={{ sessionId: 'terminal-session' }}
          isUserMessage={(item) => item.role === 'user'}
        />
      );
      expect(screen.getByText('已记下当前进度。')).toBeVisible();
    }
  );

  it('does not show stopped while cancellation still awaits native confirmation', () => {
    const terminal = terminalMessage('replay_user_request');
    terminal.content = terminal.content.map((content) =>
      content.type === 'systemNotification' && isTurnTerminalRecord(content.data)
        ? { ...content, data: { ...content.data, status: 'cancelled' } }
        : content
    );
    render(
      <ProgressiveMessageList
        messages={[sourceUserMessage, terminal]}
        chat={{ sessionId: 'terminal-session' }}
        cancelling
        isUserMessage={(item) => item.role === 'user'}
      />,
      { wrapper: IntlTestWrapper }
    );
    expect(screen.queryByText('Stopped')).not.toBeInTheDocument();
    expect(screen.queryByText(/Stopped at your request/)).not.toBeInTheDocument();
  });

  it('shows Retry and replays the source request for an interrupted replay contract', () => {
    const onMessageUpdate = vi.fn();
    render(
      <ProgressiveMessageList
        messages={[sourceUserMessage, terminalMessage('replay_user_request')]}
        chat={{ sessionId: 'terminal-session' }}
        isUserMessage={(item) => item.role === 'user'}
        onMessageUpdate={onMessageUpdate}
      />,
      { wrapper: IntlTestWrapper }
    );

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onMessageUpdate).toHaveBeenCalledWith(
      'terminal-replay_user_request',
      'Analyze this project',
      'replay'
    );
  });

  it('does not show Retry for AskUser plus not_available', () => {
    render(
      <ProgressiveMessageList
        messages={[sourceUserMessage, terminalMessage('not_available', { askUser: true })]}
        chat={{ sessionId: 'terminal-session' }}
        isUserMessage={(item) => item.role === 'user'}
        onMessageUpdate={vi.fn()}
      />,
      { wrapper: IntlTestWrapper }
    );

    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('keeps checkpoint retry wired to continue', () => {
    const onMessageUpdate = vi.fn();
    render(
      <ProgressiveMessageList
        messages={[
          sourceUserMessage,
          terminalMessage('continue_checkpoint', { checkpointId: 'checkpoint-1' }),
        ]}
        chat={{ sessionId: 'terminal-session' }}
        isUserMessage={(item) => item.role === 'user'}
        onMessageUpdate={onMessageUpdate}
      />,
      { wrapper: IntlTestWrapper }
    );

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onMessageUpdate).toHaveBeenCalledWith(
      'terminal-continue_checkpoint',
      '继续执行',
      'continue'
    );
  });
});

describe('ProgressiveMessageList retention window', () => {
  it('suspends hidden presentation effects and restores the latest messages and disclosure state', async () => {
    const committed = vi.fn();
    const rows = [message(1)];
    const renderRow = vi.fn((item: Message) => (
      <details key={item.id}><summary>{item.id}</summary><p>details</p></details>
    ));
    const show = (active: boolean, messages = rows) => <ProgressiveMessageList
      active={active} messages={messages} chat={{sessionId:'hidden-history'}}
      isUserMessage={() => false} onHistoryRendered={committed}
      renderMessage={renderRow} />;
    const view = render(show(true), {wrapper:IntlTestWrapper});
    const disclosure = view.container.querySelector('details')!;
    disclosure.open = true;
    view.rerender(show(false));
    committed.mockClear();
    renderRow.mockClear();
    view.rerender(show(false, [...rows, message(2)]));
    await act(async () => {});
    expect(committed).not.toHaveBeenCalled();
    expect(renderRow.mock.calls.some(([item]) => item.id === message(2).id)).toBe(false);
    // Showing a cached Activity restarts CSS animations on already open cards.
    const expand = { animationName: 'codepro-disclosure-open', finish: vi.fn() };
    const other = { animationName: 'spinner', finish: vi.fn() };
    Object.defineProperty(disclosure.closest('.contents')!, 'getAnimations', {
      value: () => [expand, other],
    });
    view.rerender(show(true, [...rows, message(2)]));
    await waitFor(() => expect(committed).toHaveBeenCalledWith('hidden-history'));
    expect(expand.finish).toHaveBeenCalled();
    expect(other.finish).not.toHaveBeenCalled();
    expect(view.container.querySelectorAll('details')).toHaveLength(2);
    expect(view.container.querySelector('details')).toBe(disclosure);
    expect(disclosure.open).toBe(true);
  });
  it('keeps an operation group stable across hidden messages and the pagination boundary', () => {
    const start: Message = {
      ...message(0),
      role: 'user',
      content: [{ type: 'text', text: 'Build the enrollment flow' }],
    };
    const operations = Array.from({ length: 25 }, (_, index) => [
      toolTransportMessage(index * 3 + 1, `call-${index}`, 'request'),
      { ...message(index * 3 + 2), metadata: { userVisible: false, agentVisible: true } },
      toolTransportMessage(index * 3 + 3, `call-${index}`, 'response'),
    ]).flat();
    render(
      <ProgressiveMessageList
        messages={[start, ...operations]}
        chat={{ sessionId: 'group' }}
        sessionType="code_pro"
        isUserMessage={(item) => item.role === 'user'}
        batchSize={100}
        showLoadingThreshold={0}
      />,
      { wrapper: IntlTestWrapper }
    );
    expect(compactGroups()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Read 1 file' }));
    expect(compactGroups()[0].querySelectorAll('.goose-message-tool')).toHaveLength(25);
  });

  it.each([12, 40])('loads older history from a %i-message window without a load-more button', (limit) => {
    const intersections: IntersectionObserverCallback[] = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: IntersectionObserverCallback) {
          intersections.push(callback);
        }
        observe() {}
        disconnect() {}
      }
    );
    const messages = Array.from({ length: 100 }, (_, index) => message(index));

    const list = (following: boolean) => (
      <ScrollFollowingContext.Provider value={following}>
        <ProgressiveMessageList
          messages={messages}
          chat={{ sessionId: 'long-session' }}
          maxVisibleMessages={limit}
          isUserMessage={() => false}
          batchSize={100}
          showLoadingThreshold={0}
          renderMessage={(item) => <div data-testid="rendered-message">{item.id}</div>}
        />
      </ScrollFollowingContext.Provider>
    );
    const { rerender } = render(list(true), { wrapper: IntlTestWrapper });

    expect(screen.getAllByTestId('rendered-message')).toHaveLength(limit);
    expect(screen.queryByText(`message-${99 - limit}`)).not.toBeInTheDocument();
    expect(screen.getByText(`message-${100 - limit}`)).toBeInTheDocument();
    expect(screen.getByText('message-99')).toBeInTheDocument();
    expect(intersections).toHaveLength(0);
    rerender(list(false));
    expect(intersections.length).toBeGreaterThan(0);

    expect(
      screen.queryByRole('button', { name: /load earlier messages/i })
    ).not.toBeInTheDocument();
    act(() => {
      for (const callback of [...intersections]) {
        callback(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver
        );
      }
    });
    vi.unstubAllGlobals();

    expect(screen.getAllByTestId('rendered-message')).toHaveLength(100);
    expect(screen.getByText('message-0')).toBeInTheDocument();
  });

  it.each([true, false])('bounds retained render measures on cached reactivation only in development (%s)', (development) => {
    vi.stubEnv('DEV', development);
    window.performance.clearMeasures();
    const props = {
      messages: [message(1)],
      chat: { sessionId: 'performance-session' },
      isUserMessage: () => false,
      renderMessage: (item: Message) => <div>{item.id}</div>,
    };
    try {
      const view = render(<ProgressiveMessageList {...props} />, { wrapper: IntlTestWrapper });
      // Reopening an unchanged transcript previously accumulated tens of
      // thousands of native entries without hitting a message-count interval.
      for (let i = 0; i < 12_000; i++) window.performance.measure('cached-history-render');
      view.rerender(<ProgressiveMessageList {...props} onHistoryRendered={() => {}} />);
      expect(window.performance.getEntriesByType('measure').length).toBe(development ? 0 : 12_000);
      expect(screen.getByText('message-1')).toBeVisible();
    } finally {
      window.performance.clearMeasures();
      vi.unstubAllEnvs();
    }
  });
});

describe('ProgressiveMessageList CodePro activity orchestration', () => {
  it('groups real activity streams across represented tool transport and hides duplicate tool cards', () => {
    const messages = [
      activityMessage(
        1,
        activity({
          event_id: 'read-1',
          event_type: 'file_read',
          status: 'completed',
          path: 'D:\\project\\README.md',
          title: '已读取文件',
          finished_at: '2026-08-02T08:00:01.000Z',
        })
      ),
      toolTransportMessage(2, 'read-1', 'request'),
      toolTransportMessage(3, 'read-1', 'response'),
      {
        ...message(3),
        id: 'hidden-internal-message',
        metadata: { userVisible: false, agentVisible: true },
      },
      activityMessage(
        4,
        activity({
          event_id: 'read-2',
          event_type: 'file_read',
          status: 'completed',
          path: 'D:\\project\\app.txt',
          title: '已读取文件',
          finished_at: '2026-08-02T08:00:02.000Z',
        })
      ),
      toolTransportMessage(5, 'read-2', 'request'),
      toolTransportMessage(6, 'read-2', 'response'),
    ];

    render(
      <ProgressiveMessageList
        messages={messages}
        chat={{ sessionId: 'activity-session' }}
        isUserMessage={(item) => item.role === 'user'}
      />,
      { wrapper: IntlTestWrapper }
    );

    const timeline = screen.getByRole('button', { name: 'Operations recorded 2 actions' });
    expect(timeline).toBeVisible();
    expect(timeline).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Read' })).not.toBeInTheDocument();
  });

  it('keeps separate tasks in the same run as separate activity timelines', () => {
    render(
      <ProgressiveMessageList
        messages={[
          activityMessage(
            1,
            activity({ event_id: 'task-1-read', task_id: 'task-1', status: 'completed' })
          ),
          activityMessage(
            2,
            activity({ event_id: 'task-2-read', task_id: 'task-2', status: 'completed' })
          ),
        ]}
        chat={{ sessionId: 'activity-session' }}
        isUserMessage={() => false}
      />,
      { wrapper: IntlTestWrapper }
    );

    expect(screen.getAllByRole('button', { name: /^Activity:/ })).toHaveLength(2);
  });

  it('merges lifecycles and shows mixed actions in one expandable timeline without hiding failures', () => {
    const messages = [
      activityMessage(
        1,
        activity({
          event_id: 'read-1',
          event_type: 'file_read',
          path: 'D:\\project\\README.md',
        })
      ),
      activityMessage(
        2,
        activity({
          event_id: 'read-1',
          event_type: 'file_read',
          status: 'completed',
          path: 'D:\\project\\README.md',
          title: '已读取文件',
          finished_at: '2026-08-02T08:00:01.000Z',
        })
      ),
      activityMessage(
        3,
        activity({
          event_id: 'read-2',
          event_type: 'file_read',
          status: 'completed',
          path: 'D:\\project\\src\\app.ts',
          title: '已读取文件',
          finished_at: '2026-08-02T08:00:02.000Z',
        })
      ),
      activityMessage(
        4,
        activity({
          event_id: 'command-1',
          event_type: 'command_completed',
          status: 'completed',
          path: 'D:\\project',
          command_summary: 'pnpm test',
          title: '命令执行完成',
          finished_at: '2026-08-02T08:00:03.000Z',
          exit_code: 0,
        })
      ),
      activityMessage(
        5,
        activity({
          event_id: 'change-1',
          event_type: 'file_changed',
          status: 'failed',
          path: 'D:\\project\\src\\broken.ts',
          title: '文件修改失败',
          finished_at: '2026-08-02T08:00:04.000Z',
        })
      ),
    ];

    render(
      <ProgressiveMessageList
        messages={messages}
        chat={{ sessionId: 'activity-session' }}
        isUserMessage={() => false}
      />,
      { wrapper: IntlTestWrapper }
    );

    expect(screen.getByRole('button', { name: 'Operations recorded 4 actions' })).toBeVisible();
    expect(screen.queryByText('1 failed action')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Activity: Run pnpm test Completed' })).toBeVisible();
    expect(
      screen.getByRole('button', {
        name: 'Activity: Change D:\\project\\src\\broken.ts Failed',
      })
    ).toBeVisible();
    expect(screen.getByRole('region', { name: 'Execution log' })).toBeVisible();
    expect(
      screen.getAllByRole('button', {
        name: 'Activity: Read D:\\project\\README.md Completed',
      })
    ).toHaveLength(1);
    expect(
      screen.getByRole('button', {
        name: 'Activity: Read D:\\project\\src\\app.ts Completed',
      })
    ).toBeVisible();
  });

  it('keeps the first retained activity visible at the progressive history boundary', () => {
    const messages = [
      ...Array.from({ length: 40 }, (_, index) => message(index)),
      activityMessage(
        40,
        activity({
          event_id: 'boundary-command',
          event_type: 'command_completed',
          status: 'completed',
          command_summary: 'pnpm test --filter boundary',
          finished_at: '2026-08-02T08:00:01.000Z',
        })
      ),
    ];

    render(
      <ProgressiveMessageList
        messages={messages}
        chat={{ sessionId: 'activity-session' }}
        isUserMessage={() => false}
        batchSize={100}
        showLoadingThreshold={0}
      />,
      { wrapper: IntlTestWrapper }
    );

    const timeline = screen.getByRole('button', {
      name: 'Activity: Run pnpm test --filter boundary Completed',
    });
    expect(timeline).toBeVisible();
    expect(
      screen.getByRole('button', {
        name: 'Activity: Run pnpm test --filter boundary Completed',
      })
    ).toBeVisible();
  });
});

describe('tool cards across active-turn notification messages', () => {
  it('tracks current tools across approval and notification messages without reviving old unknown calls', async () => {
    const old = toolTransportMessage(1, 'old-call', 'request');
    old.content = [
      {
        type: 'toolRequest',
        id: 'old-call',
        toolCall: {
          status: 'success',
          value: { name: 'read_document', arguments: { path: 'old-fixture.txt' } },
        },
      },
    ];
    const user: Message = {
      ...message(2),
      role: 'user',
      content: [{ type: 'text', text: 'Run the next task' }],
    };
    const current = toolTransportMessage(3, 'current-call', 'request');
    current.content = [
      {
        type: 'toolRequest',
        id: 'current-call',
        toolCall: {
          status: 'success',
          value: { name: 'read_document', arguments: { path: 'current-fixture.txt' } },
        },
      },
    ];
    const notice = message(4);
    const approval: Message = {
      ...message(5),
      content: [
        {
          type: 'actionRequired',
          data: {
            actionType: 'toolConfirmation',
            id: 'separate-permission-id',
            toolName: 'read_document',
            arguments: { path: 'current-fixture.txt' },
          },
        },
      ],
    };
    const card = (messages: Message[], streaming: boolean) => (
      <ProgressiveMessageList
        messages={messages}
        chat={{ sessionId: 'native-display-turn' }}
        foldTurns={false}
        isUserMessage={(item) => item.role === 'user'}
        isStreamingMessage={streaming}
        activeToolCallIds={['current-call']}
      />
    );
    const view = render(card([old, user, current, notice], true), { wrapper: IntlTestWrapper });
    expect(compactGroups()).toHaveLength(2);
    for (const group of compactGroups()) {
      expect(group.querySelector('button')).toHaveAttribute('aria-expanded', 'false');
      openProcess(group);
    }
    expect(
      screen.getByRole('button', { name: /Read file current-fixture.txt.*Running/ })
    ).toBeVisible();
    expect(view.container.querySelector('[data-tool-call-id="old-call"]')).toHaveAttribute(
      'data-tool-phase',
      'unknown'
    );
    view.rerender(card([old, user, current, notice, approval], true));
    expect(
      screen.getByRole('button', { name: /Read file current-fixture.txt.*Running/ })
    ).toBeVisible();
    const matchingApproval: Message = {
      ...approval,
      content: [
        {
          type: 'actionRequired',
          data: {
            actionType: 'toolConfirmation',
            id: 'current-call',
            toolName: 'read_document',
            arguments: { path: 'current-fixture.txt' },
          },
        },
      ],
    };
    view.rerender(card([old, user, current, notice, matchingApproval], true));
    expect(
      screen.getByRole('button', { name: /Read file current-fixture.txt.*Running/ })
    ).toBeVisible();
    let permissionResponse: ReturnType<typeof requestAcpPermission> | undefined;
    try {
      act(() => {
        permissionResponse = requestAcpPermission({
          sessionId: 'native-display-turn',
          toolCall: {
            toolCallId: 'current-call',
            title: 'read_document',
            rawInput: { path: 'current-fixture.txt' },
          },
          options: [{ optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' }],
        });
      });
      expect(
        screen.getByRole('button', { name: /Read file current-fixture.txt.*Pending/ })
      ).toBeVisible();
      expect(view.container.querySelector('[data-tool-call-id="old-call"]')).toHaveAttribute(
        'data-tool-phase',
        'unknown'
      );
      act(() => {
        expect(
          resolveAcpPermissionRequest('native-display-turn', 'current-call', 'allow_once')
        ).toBe(true);
      });
      await expect(permissionResponse).resolves.toEqual({
        outcome: { outcome: 'selected', optionId: 'allow-once' },
      });
      expect(
        screen.getByRole('button', { name: /Read file current-fixture.txt.*Running/ })
      ).toBeVisible();
      view.rerender(card([old, user, current, notice], true));
      expect(
        screen.getByRole('button', { name: /Read file current-fixture.txt.*Running/ })
      ).toBeVisible();
      const response = toolTransportMessage(6, 'current-call', 'response');
      view.rerender(card([old, user, current, notice, response], true));
      const currentGroup = view.container.querySelectorAll<HTMLElement>('[data-process-group]')[1];
      const currentHistory = within(currentGroup).getByRole('button', { expanded: false });
      fireEvent.click(currentHistory);
      const settledTool = screen.getByRole('button', {
        name: 'Read file current-fixture.txt Tool call completed',
      });
      expect(screen.getByRole('button', { name: 'current-fixture.txt' })).toBeVisible();
      expect(settledTool).toBeVisible();
      expect(settledTool.querySelector('[data-tool-call-id="current-call"]')).toHaveAttribute(
        'data-tool-phase',
        'success'
      );
      view.rerender(card([old, user, current, notice, response], false));
      expect(
        screen
          .getByRole('button', { name: 'Read file current-fixture.txt Tool call completed' })
          .querySelector('[data-tool-call-id="current-call"]')
      ).toHaveAttribute('data-tool-phase', 'success');
      expect(
        screen.getByRole('button', { name: 'Read file current-fixture.txt Tool call completed' })
      ).toBeVisible();
      expect(screen.getByRole('button', { name: 'current-fixture.txt' })).toBeVisible();
      expect(view.container.querySelector('[data-tool-call-id="old-call"]')).toHaveAttribute(
        'data-tool-phase',
        'unknown'
      );
    } finally {
      act(() => cancelAcpPermissionRequestsForSession('native-display-turn'));
      await permissionResponse;
    }
  });
});

it('reveals an unmounted historical turn for timeline navigation without dropping later replies', async () => {
  const history = Array.from({ length: 70 }, (_, index) => ({
    ...message(index),
    role: index % 2 ? ('assistant' as const) : ('user' as const),
  }));
  const ready = vi.fn();
  const props = {
    messages: history,
    chat: { sessionId: 'timeline-history-test' },
    isUserMessage: (m: Message) => m.role === 'user',
    maxVisibleMessages: 4,
    onNavigationReady: ready,
  };
  const view = render(<ProgressiveMessageList {...props} />, { wrapper: IntlTestWrapper });
  expect(view.container.querySelector('[data-chat-turn-id="message-0"]')).toBeNull();
  view.rerender(
    <ProgressiveMessageList {...props} navigationTarget={{ messageId: 'message-0', request: 1 }} />
  );
  await waitFor(() => expect(ready).toHaveBeenCalledTimes(1));
  expect(ready.mock.calls[0][0]).toHaveAttribute('data-chat-turn-id', 'message-0');
  expect(view.container.querySelector('[data-chat-turn-id="message-68"]')).not.toBeNull();
  view.rerender(
    <ProgressiveMessageList {...props} navigationTarget={{ messageId: 'message-0', request: 2 }} />
  );
  await waitFor(() => expect(ready).toHaveBeenCalledTimes(2));
});

it('loads intermediate turn bodies on intersection after a distant jump and exposes them during search', async () => {
  const observed = new Map<HTMLElement, (entries: Partial<IntersectionObserverEntry>[]) => void>();
  vi.stubGlobal('IntersectionObserver', class {
    target?: HTMLElement;
    constructor(private callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {}
    observe(element: HTMLElement) { this.target = element; observed.set(element, this.callback); }
    disconnect() { if (this.target) observed.delete(this.target); }
    unobserve(element: HTMLElement) { observed.delete(element); }
  });
  try {
    const props = {
      messages: Array.from({ length: 70 }, (_, index) => ({
        ...message(index), role: index % 2 ? ('assistant' as const) : ('user' as const),
      })),
      chat: { sessionId: 'deferred-turns' }, isUserMessage: (m: Message) => m.role === 'user',
      maxVisibleMessages: 4,
    };
    const view = render(<ProgressiveMessageList {...props} />, { wrapper: IntlTestWrapper });
    const target = { messageId: 'message-0', request: 1 };
    view.rerender(<ProgressiveMessageList {...props} navigationTarget={target} />);
    expect(screen.getByText('message 0')).toBeVisible();
    expect(screen.getByText('message 69')).toBeVisible();
    expect(screen.queryByText('message 30')).toBeNull();
    const placeholder = view.container.querySelector<HTMLElement>('[data-chat-turn-id="message-30"] > [aria-hidden]')!;
    expect(observed.has(placeholder)).toBe(true);
    act(() => observed.get(placeholder)!([{ isIntersecting: true }]));
    expect(screen.getByText('message 30')).toBeVisible();
    view.rerender(<ProgressiveMessageList {...props} navigationTarget={target} searchActive />);
    expect(screen.getByText('message 40')).toBeVisible();
    view.rerender(<ProgressiveMessageList {...props} navigationTarget={target} />);
    expect(screen.queryByText('message 40')).toBeNull();
    expect(screen.getByText('message 30')).toBeVisible();
    view.unmount();
    expect(observed.size).toBe(0);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('waits for the response to finish before showing the agent candidate card', async () => {
  const call = {
    ...message(901),
    content: [
      {
        type: 'toolRequest',
        id: 'native-candidate',
        metadata: { extensionName: 'harness' },
        toolCall: { status: 'success', value: { name: 'propose_custom_agent', arguments: {} } },
      },
    ],
  } as Message;
  const result = {
    ...message(902),
    role: 'user',
    content: [
      {
        type: 'toolResponse',
        id: 'native-candidate',
        metadata: { extensionName: 'harness' },
        toolResult: {
          status: 'success',
          value: {
            isError: false,
            content: [],
            structuredContent: {
              kind: 'agent_configuration_draft',
              version: 1,
              candidateId: 'candidate-card',
              revision: 1,
              status: 'pending',
              name: 'Native reviewer',
              newAgents: 1,
              newTeams: 0,
              source: { sessionId: 'source-chat', callId: 'native-candidate' },
            },
          },
        },
      },
    ],
  } as Message;
  const showTurn = (streaming: boolean) => (
    <MemoryRouter>
      <ProgressiveMessageList
        messages={[call, result]}
        chat={{ sessionId: 'source-chat' }}
        sessionType="code_pro"
        readOnly
        isUserMessage={(m) => m.role === 'user'}
        isStreamingMessage={streaming}
      />
    </MemoryRouter>
  );
  const view = render(showTurn(true), { wrapper: IntlTestWrapper });
  expect(screen.queryByText('Native reviewer')).not.toBeInTheDocument();
  view.rerender(showTurn(false));
  expect(await screen.findByText('Native reviewer')).toBeVisible();
  expect(screen.getByRole('button', { name: /View and adjust/ })).toBeDisabled();
});
