import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IntlTestWrapper } from '../i18n/test-utils';
import { readSubagentCatalog, type SubagentCatalogPage } from '../acp/subagentCatalog';
import {
  WorkspaceSubagents,
  SubagentCatalogProvider,
  useConversationChangeMessages,
  usePreloadedSubagentConversation,
  useObservedSubagentModels,
  RunningSubagents,
} from './WorkspaceSubagents';
import { readSubagentConversation } from '../acp/subagentConversation';
import { AppEvents } from '../constants/events';
import type { Message } from '../types/message';
import { collectConversationChanges } from '../components/codepro/conversationChanges';
import ProgressiveMessageList from '../components/ProgressiveMessageList';

vi.mock('../acp/subagentCatalog', () => ({ readSubagentCatalog: vi.fn() }));
vi.mock('../acp/subagentConversation', async (original) => ({
  ...(await original<typeof import('../acp/subagentConversation')>()),
  readSubagentConversation: vi.fn(),
}));
const parent = 'parent-product';
const root: SubagentCatalogPage = {
  sessionId: parent,
  ancestorSessionIds: [],
  children: [
    { id: 'review', createdAt: 1000, mode: 'continuable', label: 'Review files' },
    { id: 'external', createdAt: 1001, mode: 'external', label: 'External review' },
    { id: 'missing', createdAt: 1002, mode: 'unknown', label: 'Unavailable review' },
  ],
};
const settle = () =>
  act(async () => {
    await Promise.resolve();
  });
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.mocked(readSubagentConversation).mockResolvedValue({
    sessionId: parent,
    childSessionId: 'review',
    events: [],
    throughSeq: -1,
    hasMore: false,
  });
});
afterEach(() => vi.useRealTimers());

it('shows exact running members in the composer entry from shared observations and hides stale or foreign results', async () => {
  vi.mocked(readSubagentCatalog).mockResolvedValue({ ...root, children: [root.children[0],
    { ...root.children[0], id: 'engineer', label: 'Implementation' }, root.children[1]] });
  vi.mocked(readSubagentConversation).mockImplementation(async (_parent, child) => ({
    sessionId: parent, childSessionId: child, hasMore: false, throughSeq: 1,
    memberSource: { profileId: 'role', profileRevision: 1, profileName: 'Saved role',
      memberName: child === 'review' ? 'Reviewer' : 'Engineer', modelSource: 'caller' },
    events: [{ seq: 1, type: 'turn/start', data: { turn: 1 } }],
  }));
  const open = vi.fn();
  window.addEventListener('codebuddy:open-subagent-conversation', open);
  try {
    const tree = (id: string) => <SubagentCatalogProvider parentSessionId={parent} active>
      <RunningSubagents sessionId={id} />
    </SubagentCatalogProvider>;
    const view = render(tree(parent), { wrapper: IntlTestWrapper });
    expect(screen.queryByRole('button')).toBeNull();
    await settle(); await settle();
    const entry = screen.getByRole('button', { name: 'Reviewer and others are working' });
    expect(entry).toHaveAttribute('type', 'button');
    expect(entry).toHaveAttribute('title', 'Reviewer\nEngineer');
    expect(entry.querySelector('[data-subagent-avatar]')).toHaveAttribute('data-subagent-avatar', 'review');
    expect(entry.querySelector('.animate-spin')).toBeNull();
    expect(readSubagentConversation).toHaveBeenCalledTimes(2);
    fireEvent.click(entry);
    expect(open.mock.calls[0][0].detail).toEqual({ parentSessionId: parent,
      childSessionId: 'review', title: 'Reviewer', revealLatest: true });
    expect(readSubagentConversation).toHaveBeenCalledTimes(2);
    vi.mocked(readSubagentConversation).mockImplementation(async (_parent, child) => {
      if (child === 'review') throw Error('Unavailable');
      return { sessionId: parent, childSessionId: child, hasMore: false, throughSeq: 1, events: [],
        memberSource: { profileId: 'role', profileRevision: 1, profileName: 'Saved role',
          memberName: 'Engineer', modelSource: 'caller' } };
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(screen.getByRole('button', { name: 'Engineer is working' })).toBeVisible();
    const engineer = screen.getByRole('button', { name: 'Engineer is working' });
    expect(engineer.querySelector('[data-subagent-avatar]')).toHaveAttribute('data-subagent-avatar', 'engineer');
    fireEvent.click(engineer);
    expect(open.mock.calls[open.mock.calls.length - 1][0].detail.childSessionId).toBe('engineer');
    view.rerender(tree('foreign'));
    expect(screen.queryByRole('button')).toBeNull();
  } finally { window.removeEventListener('codebuddy:open-subagent-conversation', open); }
});

it('shares request model observations with menu consumers without extra reads and clears them on conversation change', async () => {
  vi.mocked(readSubagentCatalog).mockResolvedValue({ ...root, children: [root.children[0]] });
  vi.mocked(readSubagentConversation).mockResolvedValue({ sessionId: parent, childSessionId: 'review', throughSeq: 2, hasMore: false,
    memberSource: { profileId: 'role', profileRevision: 1, profileName: 'Saved role', memberName: 'Reviewer', slotId: 'review', modelSource: 'caller' },
    events: [{ seq: 1, type: 'request/header', data: { config: { provider: 'native-route', model: 'original-model' } } },
      { seq: 2, type: 'turn/end', data: { reason: { kind: 'completed' } } }] });
  function Models({ sessionId }: { sessionId: string }) {
    const observations = useObservedSubagentModels(sessionId);
    return <output data-testid="models">{JSON.stringify(observations)}</output>;
  }
  const tree = (id: string, show = false) => <SubagentCatalogProvider parentSessionId={id} active>
    {show && <Models sessionId={id} />}
  </SubagentCatalogProvider>;
  const view = render(tree(parent), { wrapper: IntlTestWrapper }); await settle(); await settle();
  const reads = vi.mocked(readSubagentConversation).mock.calls.length;
  expect(reads).toBe(1);
  view.rerender(tree(parent, true)); await settle();
  expect(readSubagentConversation).toHaveBeenCalledTimes(reads);
  expect(screen.getByTestId('models')).toHaveTextContent('original-model');
  expect(screen.getByTestId('models')).toHaveTextContent('Saved role');
  expect(screen.getByTestId('models')).toHaveTextContent('"turnObserved":true');
  expect(screen.getByTestId('models')).toHaveTextContent('"turnStatus":"completed"');
  vi.mocked(readSubagentConversation).mockResolvedValue({ sessionId: parent, childSessionId: 'review', throughSeq: 2,
    hasMore: false, events: [] });
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(screen.getByTestId('models')).toHaveTextContent('original-model');
  expect(screen.getByTestId('models')).not.toHaveTextContent('Saved role');
  vi.mocked(readSubagentConversation).mockResolvedValue({ sessionId: parent, childSessionId: 'review', throughSeq: 2,
    hasMore: false, events: [], memberSource: { profileId: 'role', profileRevision: 1, profileName: 'Recovered original source',
      memberName: 'Reviewer', slotId: 'review', modelSource: 'caller' } });
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(screen.getByTestId('models')).toHaveTextContent('Recovered original source');
  vi.mocked(readSubagentCatalog).mockResolvedValue({ ...root, sessionId: 'other', children: [] });
  view.rerender(tree('other', true));
  expect(screen.getByTestId('models')).not.toHaveTextContent('original-model');
  await settle();
  expect(screen.getByTestId('models')).toHaveTextContent('[]');
});

it('switches readonly cache ownership without remounting the main chat subtree', async () => {
  vi.mocked(readSubagentCatalog).mockResolvedValue({ ...root, children: [] });
  const tree = (id: string, cacheKey = id) => (
    <SubagentCatalogProvider parentSessionId={id} cacheKey={cacheKey}>
      <input aria-label="Unsent draft" defaultValue="" />
    </SubagentCatalogProvider>
  );
  const view = render(tree(parent), { wrapper: IntlTestWrapper });
  fireEvent.change(screen.getByLabelText('Unsent draft'), {
    target: { value: 'Keep my draft and connection' },
  });
  view.rerender(tree('other'));
  expect(screen.getByLabelText('Unsent draft')).toHaveValue('Keep my draft and connection');
  view.rerender(tree('other', 'changed-workspace'));
  expect(screen.getByLabelText('Unsent draft')).toHaveValue('Keep my draft and connection');
  await settle();
});

it('keeps unchanged readonly polls out of chat consumers while relative times and catalog changes update', async () => {
  vi.setSystemTime(new Date('2026-10-21T11:00:00Z'));
  let label = 'Review files';
  vi.mocked(readSubagentCatalog).mockImplementation(async () => ({
    ...root,
    children: [{ ...root.children[0], label }],
  }));
  const endedAt = Date.now() - 50_000;
  vi.mocked(readSubagentConversation).mockImplementation(async (_parent, child, afterSeq) => ({
    sessionId: parent,
    childSessionId: child,
    hasMore: false,
    throughSeq: 1,
    events:
      afterSeq === -1
        ? [{ seq: 1, type: 'turn/end', time: endedAt, data: { reason: { kind: 'completed' } } }]
        : [],
  }));
  const messages: Message[] = [];
  const observed = vi.fn();
  function ChatConsumer() {
    observed(
      usePreloadedSubagentConversation(parent, 'review', []),
      useConversationChangeMessages(parent, messages)
    );
    return null;
  }
  render(
    <SubagentCatalogProvider parentSessionId={parent}>
      <ChatConsumer />
      <WorkspaceSubagents parentSessionId={parent} />
    </SubagentCatalogProvider>,
    { wrapper: IntlTestWrapper }
  );
  await settle();
  const renders = observed.mock.calls.length;
  expect(screen.getByText('50 seconds ago')).toBeVisible();
  for (let count = 0; count < 2; count += 1)
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
  expect(readSubagentConversation).toHaveBeenCalledTimes(3);
  expect(readSubagentConversation).toHaveBeenLastCalledWith(parent, 'review', 1, []);
  expect(observed).toHaveBeenCalledTimes(renders);
  expect(screen.getByText('1 minute ago')).toBeVisible();

  label = 'Renamed review';
  await act(async () => {
    vi.advanceTimersByTime(5000);
  });
  expect(screen.getByRole('button', { name: 'Renamed review' })).toBeVisible();
  expect(observed.mock.calls.length).toBeGreaterThan(renders);
});

it('shares preloaded child edit evidence with the main card without leaking into another chat', async () => {
  vi.mocked(readSubagentCatalog).mockResolvedValue(root);
  vi.mocked(readSubagentConversation).mockResolvedValue({
    sessionId: parent,
    childSessionId: 'review',
    throughSeq: 2,
    hasMore: false,
    events: [
      {
        seq: 0,
        time: 1100,
        type: 'tool/call',
        data: {
          callId: 'edit',
          name: 'write',
          arguments: '{"file_path":"/fixture/child.py"}',
          parentUserMessageId: 'human',
        },
      },
      {
        seq: 1,
        time: 1200,
        type: 'tool/result',
        data: {
          message: { id: 'receipt', role: 'tool', toolCallId: 'edit', content: [], isError: false },
          fileResult: {
            path: '/fixture/child.py',
            operation: 'create',
            diffs: [{ oldText: '', newText: 'child\n' }],
          },
        },
      },
      { seq: 2, time: 1300, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    ],
  });
  const messages: Message[] = [
    {
      id: 'human',
      role: 'user',
      created: 1,
      metadata: { userVisible: true, agentVisible: true },
      content: [{ type: 'text', text: 'Make a file' }],
    },
  ];
  function MainCard({ sessionId }: { sessionId: string }) {
    const boundary: Message = {
      id: 'phase', role: 'assistant', created: 2,
      metadata: { userVisible: true, agentVisible: false },
      content: [{
        type: 'systemNotification', notificationType: 'progressMessage', msg: '',
        data: {
          type: 'codepro_response_phase', schema_version: 1, event_type: 'response_phase',
          event_id: 'phase', session_id: sessionId, run_id: 'run', phase: 'answer',
          source_user_message_id: 'human', answer_message_id: 'answer', created_at: 2,
        },
      }],
    };
    const answer: Message = {
      id: 'answer', role: 'assistant', created: 3,
      metadata: { userVisible: true, agentVisible: true },
      content: [{ type: 'text', text: 'Done' }],
    };
    return (
      <ProgressiveMessageList
        messages={[...messages, boundary, answer]}
        chat={{ sessionId }}
        isUserMessage={(item) => item.role === 'user'}
      />
    );
  }
  const view = render(
    <SubagentCatalogProvider parentSessionId={parent}>
      <MainCard sessionId={parent} />
      <MainCard sessionId="other" />
    </SubagentCatalogProvider>,
    { wrapper: IntlTestWrapper }
  );
  await settle();
  expect(screen.getAllByRole('button', { name: 'Modified 1 files this turn' })).toHaveLength(1);
  const listener = vi.fn();
  window.addEventListener('codebuddy:open-conversation-change', listener);
  try {
    fireEvent.click(screen.getByRole('button', { name: '/fixture/child.py' }));
    expect(listener.mock.calls[0][0].detail).toEqual({
      sessionId: parent,
      turnId: 'human',
      filePath: '/fixture/child.py',
    });
  } finally {
    window.removeEventListener('codebuddy:open-conversation-change', listener);
  }
  view.rerender(
    <SubagentCatalogProvider parentSessionId="other">
      <MainCard sessionId="other" />
    </SubagentCatalogProvider>
  );
  expect(screen.queryByRole('button', { name: '/fixture/child.py' })).toBeNull();
});

it('backfills a temporarily unavailable parent attribution without duplicating readable child messages', async () => {
  vi.mocked(readSubagentCatalog).mockResolvedValue({ ...root, children: [root.children[0]] });
  const events = [
    {
      seq: 0,
      time: 1100,
      type: 'tool/call',
      data: { callId: 'edit', name: 'write', arguments: '{"file_path":"/fixture/child.py"}' },
    },
    {
      seq: 1,
      time: 1200,
      type: 'tool/result',
      data: {
        message: { id: 'receipt', role: 'tool', toolCallId: 'edit', content: [], isError: false },
        fileResult: {
          path: '/fixture/child.py',
          operation: 'create',
          diffs: [{ oldText: '', newText: 'child\n' }],
        },
      },
    },
    { seq: 2, time: 1300, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
  ];
  const page = {
    sessionId: parent,
    childSessionId: 'review',
    throughSeq: 2,
    hasMore: false,
    events,
  };
  vi.mocked(readSubagentConversation).mockResolvedValue({ ...page, attributionUnavailable: true });
  const messages: Message[] = [
    {
      id: 'human',
      role: 'user',
      created: 1,
      metadata: { userVisible: true, agentVisible: true },
      content: [{ type: 'text', text: 'Make a file' }],
    },
  ];
  function Evidence() {
    const source = useConversationChangeMessages(parent, messages);
    const history = usePreloadedSubagentConversation(parent, 'review')?.snapshot?.messages ?? [];
    return (
      <>
        <output aria-label="File count">
          {collectConversationChanges(source).flatMap((turn) => turn.files).length}
        </output>
        <output aria-label="Readable messages">{history.length}</output>
      </>
    );
  }
  render(
    <SubagentCatalogProvider parentSessionId={parent} active={false}>
      <Evidence />
    </SubagentCatalogProvider>,
    { wrapper: IntlTestWrapper }
  );
  await settle();
  const count = screen.getByLabelText('Readable messages').textContent;
  expect(Number(count)).toBeGreaterThan(0);
  expect(screen.getByLabelText('File count')).toHaveTextContent('0');
  vi.mocked(readSubagentConversation).mockResolvedValue({
    ...page,
    events: [
      { ...events[0], data: { ...events[0].data, parentUserMessageId: 'human' } },
      ...events.slice(1),
    ],
  });
  await act(async () => {
    vi.advanceTimersByTime(5000);
  });
  expect(readSubagentConversation).toHaveBeenLastCalledWith(parent, 'review', -1, []);
  expect(screen.getByLabelText('File count')).toHaveTextContent('1');
  expect(screen.getByLabelText('Readable messages')).toHaveTextContent(count!);
});

it('opens exact readonly children without tree arrows or creation dates and stops polling closed views', async () => {
  vi.mocked(readSubagentCatalog).mockResolvedValue(root);
  const listener = vi.fn();
  window.addEventListener('codebuddy:open-subagent-conversation', listener);
  const view = render(<WorkspaceSubagents parentSessionId={parent} />, {
    wrapper: IntlTestWrapper,
  });
  await settle();
  expect(readSubagentCatalog).toHaveBeenCalledTimes(1);
  expect(readSubagentCatalog).toHaveBeenLastCalledWith(parent, []);
  expect(screen.queryByRole('button', { name: 'External review' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Unavailable review' })).toBeNull();
  expect(screen.queryByText('Working')).toBeNull();
  expect(screen.queryByText('Completed')).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Review files' }).querySelector('[data-subagent-avatar]')
  ).toHaveAttribute('data-subagent-avatar', 'review');
  expect(view.container.querySelectorAll('[data-subagent-avatar]')).toHaveLength(3);
  fireEvent.click(screen.getByRole('button', { name: 'Review files' }));
  expect((listener.mock.calls[0][0] as CustomEvent).detail).toEqual({
    parentSessionId: parent,
    childSessionId: 'review',
    ancestorSessionIds: [],
    title: 'Review files',
  });
  expect(screen.queryByRole('button', { name: /Children of/ })).toBeNull();
  expect(view.container.querySelector('time')).toBeNull();
  expect(readSubagentConversation).toHaveBeenCalledExactlyOnceWith(parent, 'review', -1, []);
  view.unmount();
  const count = vi.mocked(readSubagentCatalog).mock.calls.length;
  const conversations = vi.mocked(readSubagentConversation).mock.calls.length;
  await act(async () => {
    vi.advanceTimersByTime(10000);
  });
  expect(readSubagentCatalog).toHaveBeenCalledTimes(count);
  expect(readSubagentConversation).toHaveBeenCalledTimes(conversations);
  window.removeEventListener('codebuddy:open-subagent-conversation', listener);
});

it('shows native running and stopped facts, updates reuse, and clears stale status on read failure', async () => {
  vi.setSystemTime(new Date('2026-10-21T07:02:00Z'));
  vi.mocked(readSubagentCatalog).mockResolvedValue(root);
  const page = { sessionId: parent, childSessionId: 'review', throughSeq: 1, hasMore: false };
  vi.mocked(readSubagentConversation).mockResolvedValueOnce({
    ...page,
    events: [{ seq: 1, type: 'turn/start', data: { turn: 1 } }],
  });
  const view = render(<WorkspaceSubagents parentSessionId={parent} />, {
    wrapper: IntlTestWrapper,
  });
  await settle();
  expect(screen.getByRole('status', { name: 'Turn record still open' })).toBeVisible();
  expect(screen.getByRole('region', { name: 'Running · 1' })).toHaveTextContent('Review files');
  const end = Date.now() - 60_000;
  vi.mocked(readSubagentConversation).mockResolvedValue({
    ...page,
    throughSeq: 2,
    events: [
      { seq: 2, type: 'turn/end', time: end, data: { turn: 1, reason: { kind: 'aborted' } } },
    ],
  });
  await act(async () => {
    vi.advanceTimersByTime(1500);
  });
  expect(screen.queryByRole('status', { name: 'Turn record still open' })).toBeNull();
  expect(screen.getByText('1 minute ago')).toHaveAttribute('datetime', new Date(end).toISOString());
  expect(screen.getByRole('region', { name: 'Ended · 1' })).toHaveTextContent('Review files');
  vi.mocked(readSubagentConversation).mockResolvedValue({
    ...page,
    throughSeq: 3,
    events: [{ seq: 3, type: 'turn/start', data: { turn: 2 } }],
  });
  await act(async () => {
    vi.advanceTimersByTime(5000);
  });
  expect(screen.getByRole('status', { name: 'Turn record still open' })).toBeVisible();
  vi.mocked(readSubagentConversation).mockRejectedValue(new Error('unavailable'));
  await act(async () => {
    vi.advanceTimersByTime(1500);
  });
  expect(screen.queryByRole('status', { name: 'Turn record still open' })).toBeNull();
  expect(view.container.querySelector('time')).toBeNull();
});

it('does not flash an old running state while history still has another page', async () => {
  vi.mocked(readSubagentCatalog).mockResolvedValue({ ...root, children: [root.children[0]] });
  vi.mocked(readSubagentConversation).mockResolvedValueOnce({
    sessionId: parent,
    childSessionId: 'review',
    throughSeq: 1,
    hasMore: true,
    events: [{ seq: 1, type: 'turn/start', data: { turn: 1 } }],
  });
  render(<WorkspaceSubagents parentSessionId={parent} />, { wrapper: IntlTestWrapper });
  await settle();
  expect(screen.getByText('Loading subagents…')).toBeVisible();
  expect(screen.queryByRole('region', { name: /Status unknown/ })).toBeNull();
  expect(screen.queryByText('No subagents running')).toBeNull();
  expect(screen.queryByRole('status', { name: 'Turn record still open' })).toBeNull();
  vi.mocked(readSubagentConversation).mockResolvedValue({
    sessionId: parent,
    childSessionId: 'review',
    throughSeq: 2,
    hasMore: false,
    events: [
      {
        seq: 2,
        type: 'turn/end',
        time: Date.now(),
        data: { turn: 1, reason: { kind: 'completed' } },
      },
    ],
  });
  await act(async () => {
    vi.advanceTimersByTime(1);
  });
  expect(screen.queryByText('Loading subagents…')).toBeNull();
  expect(screen.getByRole('region', { name: 'Ended · 1' })).toHaveTextContent('Review files');
});

it('preserves visible entries during a read failure and automatically recovers without user refresh', async () => {
  vi.mocked(readSubagentCatalog)
    .mockResolvedValueOnce(root)
    .mockRejectedValue(new Error('Catalog unreadable'));
  render(<WorkspaceSubagents parentSessionId={parent} />, { wrapper: IntlTestWrapper });
  await settle();
  await act(async () => {
    vi.advanceTimersByTime(5000);
  });
  expect(screen.getByRole('alert')).toHaveTextContent('Catalog unreadable');
  expect(screen.getByRole('button', { name: 'Review files' })).toBeVisible();
  expect(screen.queryByText('No subagents in this directory.')).toBeNull();
  expect(readSubagentCatalog).toHaveBeenCalledTimes(2);
  vi.mocked(readSubagentCatalog).mockResolvedValue({ ...root, children: [] });
  await act(async () => {
    vi.advanceTimersByTime(5000);
  });
  expect(readSubagentCatalog).toHaveBeenCalledTimes(3);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('No subagents in this directory.')).toBeVisible();
});

it('discards a stale directory response after switching parent conversations', async () => {
  let resolveOld!: (page: SubagentCatalogPage) => void;
  vi.mocked(readSubagentCatalog)
    .mockReturnValueOnce(
      new Promise((resolve) => {
        resolveOld = resolve;
      })
    )
    .mockResolvedValue({ sessionId: 'new-parent', ancestorSessionIds: [], children: [] });
  const view = render(<WorkspaceSubagents parentSessionId={parent} />, {
    wrapper: IntlTestWrapper,
  });
  view.rerender(<WorkspaceSubagents parentSessionId="new-parent" />);
  await settle();
  await act(async () => {
    resolveOld(root);
  });
  expect(screen.queryByRole('button', { name: 'Review files' })).toBeNull();
  expect(screen.getByText('No subagents in this directory.')).toBeVisible();
});

it('preloads behind the main page, reuses settled facts on opening, and avoids idle history requests', async () => {
  const local = { ...root, children: [root.children[0]] };
  let resolveCatalog!: (page: SubagentCatalogPage) => void;
  vi.mocked(readSubagentCatalog)
    .mockReturnValueOnce(
      new Promise((resolve) => {
        resolveCatalog = resolve;
      })
    )
    .mockResolvedValue(local);
  vi.mocked(readSubagentConversation).mockResolvedValue({
    sessionId: parent,
    childSessionId: 'review',
    throughSeq: 2,
    hasMore: false,
    events: [
      {
        seq: 2,
        type: 'turn/end',
        time: Date.now(),
        data: { turn: 1, reason: { kind: 'completed' } },
      },
    ],
  });
  const tree = (enabled: boolean, open: boolean) => (
    <SubagentCatalogProvider parentSessionId={parent} enabled={enabled} active={open}>
      <p>Main conversation</p>
      {open && <WorkspaceSubagents parentSessionId={parent} />}
    </SubagentCatalogProvider>
  );
  const view = render(tree(false, false), { wrapper: IntlTestWrapper });
  await settle();
  expect(readSubagentCatalog).not.toHaveBeenCalled();
  view.rerender(tree(true, false));
  await settle();
  expect(screen.getByText('Main conversation')).toBeVisible();
  expect(readSubagentConversation).not.toHaveBeenCalled();
  await act(async () => {
    resolveCatalog(local);
  });
  await settle();
  expect(readSubagentConversation).toHaveBeenCalledTimes(1);
  await act(async () => {
    vi.advanceTimersByTime(10_000);
  });
  expect(readSubagentConversation).toHaveBeenCalledTimes(1);
  view.rerender(tree(true, true));
  expect(screen.getByRole('region', { name: 'Ended · 1' })).toHaveTextContent('Review files');
  expect(screen.queryByText('Loading subagents…')).toBeNull();
  await settle();
  expect(readSubagentConversation).toHaveBeenCalledTimes(2);
  expect(readSubagentConversation).toHaveBeenLastCalledWith(parent, 'review', 2, []);
});

it('invalidates preloaded addresses when the native conversation changes', async () => {
  vi.mocked(readSubagentCatalog).mockResolvedValue({ ...root, children: [root.children[0]] });
  const view = render(<WorkspaceSubagents parentSessionId={parent} />, {
    wrapper: IntlTestWrapper,
  });
  await settle();
  expect(screen.getByRole('button', { name: 'Review files' })).toBeVisible();
  let resolveFresh!: (page: SubagentCatalogPage) => void;
  vi.mocked(readSubagentCatalog).mockReturnValueOnce(
    new Promise((resolve) => {
      resolveFresh = resolve;
    })
  );
  act(() => {
    window.dispatchEvent(
      new CustomEvent(AppEvents.SESSION_CONVERSATION_CHANGED, { detail: { sessionId: parent } })
    );
  });
  expect(screen.queryByRole('button', { name: 'Review files' })).toBeNull();
  expect(screen.getByText('Loading subagents…')).toBeVisible();
  await act(async () => {
    resolveFresh({ ...root, children: [] });
  });
  expect(screen.getByText('No subagents in this directory.')).toBeVisible();
  view.unmount();
});
