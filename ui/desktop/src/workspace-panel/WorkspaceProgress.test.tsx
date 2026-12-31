import { render, screen, fireEvent } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { OPEN_CONVERSATION_CHANGE } from './conversationChangePanel';
import { IntlTestWrapper } from '../i18n/test-utils';
import { createUserMessage, type Message } from '../types/message';
import { createCancelledToolTurnTerminalMessage } from '../types/turnTerminal';
import { ChatState } from '../types/chatState';
import type { AcpChatSessionSnapshot } from '../acp/chatSessionStore';
import { currentAssistantActivity, TaskProgressMenu, WorkspaceProgress } from './WorkspaceProgress';

it('keeps steering in its turn and separates failed, successful and missing receipts without exposing payloads', () => {
  const user = { ...createUserMessage('private text'), created: 100 };
  const message = (created: number, content: Message['content']): Message => ({
    ...user,
    created,
    role: 'assistant',
    content,
  });
  const requests = ['first', 'second', 'third'].map((id) => ({
    type: 'toolRequest' as const,
    id,
    toolCall: {
      name: id === 'second' ? 'write' : 'read',
      arguments: { file_path: '/private/' + id + '.md' },
    },
  }));
  const messages: Message[] = [
    user,
    message(101, requests),
    { ...user, created: 102, metadata: { ...user.metadata, steer: true } },
    message(104, [
      {
        type: 'toolResponse',
        id: 'first',
        toolResult: { status: 'error', error: 'private error' },
      },
      {
        type: 'toolResponse',
        id: 'second',
        toolResult: { status: 'success', value: { isError: false } },
      },
    ]),
  ];
  const { container, rerender } = render(<WorkspaceProgress messages={messages} />, {
    wrapper: IntlTestWrapper,
  });
  expect(screen.getByText('1 turn · 3 actions')).toBeTruthy();
  expect(screen.getAllByText('Review files')).toHaveLength(2);
  fireEvent.click(screen.getByText('Grouped'));
  expect(screen.getAllByText('Review files')).toHaveLength(1);
  fireEvent.click(screen.getByText('Expand details'));
  for (const label of ['Unsuccessful', 'Succeeded', 'No result', 'first.md'])
    expect(container.textContent).toContain(label);
  expect(container.textContent).not.toContain('private');
  rerender(<WorkspaceProgress messages={[...messages, { ...user, created: 114, id: 'new' }]} />);
  expect(screen.getByText('2 turns · 3 actions')).toBeTruthy();
  expect(screen.getByText('10s')).toBeTruthy();
});

it('shows the chat phase without a spinning or estimated ring for ordinary replies', () => {
  const menu = (kind: 'thought' | 'text') => (
    <TaskProgressMenu messages={[]} snapshot={{
      chatState: ChatState.Streaming,
      promptActivity: { kind, promptAttemptId: 'p', sourceUserMessageId: 'm', startedAt: 1 },
    }} />
  );
  const { rerender } = render(menu('thought'), { wrapper: IntlTestWrapper });
  const trigger = screen.getByTestId('progress-trigger');
  expect(trigger.title).toBe('Thinking');
  const icon = trigger.querySelector('svg');
  expect(icon).toBeTruthy();
  rerender(menu('text'));
  expect(trigger.title).toBe('Writing reply');
  expect(trigger.querySelector('svg')).toBe(icon);
});

it('opens the live estimate and action history together, closes on Escape and drops stale estimates', async () => {
  const messages = [createUserMessage('task')];
  const menu = (chatState: ChatState) => (
    <TaskProgressMenu
      messages={messages}
      snapshot={{
        chatState,
        promptActivity: {
          execution: { estimatedPercent: 42 },
        } as AcpChatSessionSnapshot['promptActivity'],
      }}
    />
  );
  const { rerender } = render(menu(ChatState.Thinking), { wrapper: IntlTestWrapper });
  const button = screen.getByRole('button', { name: 'Task progress 42%' });
  expect(button.textContent).toBe('');
  expect(button.title).toBe('Task progress 42%');
  fireEvent.click(button);
  const panel = await screen.findByRole('dialog', { name: 'Task progress' });
  expect(panel.textContent).toContain('42%');
  expect(panel.textContent).not.toContain('≈');
  expect(panel.textContent).toContain('Grouped');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  rerender(menu(ChatState.Idle));
  expect(button.textContent).not.toContain('42%');
  expect(button.getAttribute('aria-label')).toBe('Task progress');
});

it('shows a click target from the matching browser observation without input values or query data', () => {
  const user = createUserMessage('task');
  const messages: Message[] = [user];
  const step = (id: string, args: Record<string, unknown>, browserResult: object) => {
    messages.push(
      {
        ...user,
        role: 'assistant',
        content: [
          { type: 'toolRequest', id, toolCall: { name: 'browser_control', arguments: args } },
        ],
      },
      {
        ...user,
        role: 'assistant',
        content: [
          {
            type: 'toolResponse',
            id,
            toolResult: {
              status: 'success',
              value: { isError: false, content: [], structuredContent: { browserResult } },
            },
          },
        ],
      }
    );
  };
  step(
    'open',
    { operation: 'open' },
    {
      id: 'tab',
      title: 'Book reviews',
      url: 'https://example.org/book?token=private',
      nodes: [],
      observationId: 'obs',
      candidates: [{ id: 'a', name: 'All reviews', value: 'private' }],
    }
  );
  step('click', { operation: 'click', id: 'tab', observationId: 'obs', candidateId: 'a' }, {});
  const { container } = render(<WorkspaceProgress messages={messages} />, {
    wrapper: IntlTestWrapper,
  });
  fireEvent.click(screen.getByText('Expand details'));
  const button = screen.getByRole('button', { name: /All reviews/ });
  fireEvent.click(button);
  expect(screen.getByText('example.org/book')).toBeTruthy();
  expect(container.textContent).not.toContain('private');
  fireEvent.click(button);
  expect(screen.queryByText('example.org/book')).toBeNull();
});

it('keeps a manually inspected operation open through completion and reopening', () => {
  const user = createUserMessage('task');
  const request: Message = {
    ...user,
    role: 'assistant',
    content: [
      {
        type: 'toolRequest',
        id: 'tool',
        toolCall: { name: 'read', arguments: { file_path: '/tmp/demo.md' } },
      },
    ],
  };
  const result: Message = {
    ...user,
    role: 'assistant',
    content: [
      {
        type: 'toolResponse',
        id: 'tool',
        toolResult: { status: 'success', value: { isError: false } },
      },
    ],
  };
  const menu = (live: boolean) => (
    <TaskProgressMenu
      messages={live ? [user, request] : [user, request, result]}
      snapshot={{
        session: { id: 'demo' } as AcpChatSessionSnapshot['session'],
        chatState: live ? ChatState.Thinking : ChatState.Idle,
        activeToolCallIds: live ? ['tool'] : [],
      }}
    />
  );
  const { rerender } = render(menu(true), { wrapper: IntlTestWrapper });
  const trigger = screen.getByRole('button', { name: 'Task progress' });
  fireEvent.click(trigger);
  expect(screen.queryByText('demo.md')).toBeNull();
  fireEvent.click(screen.getByText('Review files'));
  fireEvent.click(screen.getByRole('button', { name: /demo.md/ }));
  expect(screen.getByText('tmp/demo.md')).toBeTruthy();
  rerender(menu(false));
  expect(screen.getByText('Succeeded')).toBeTruthy();
  expect(screen.getByText('tmp/demo.md')).toBeTruthy();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(trigger);
  expect(screen.getByText('tmp/demo.md')).toBeTruthy();
  const onOpen = vi.fn();
  window.addEventListener(OPEN_CONVERSATION_CHANGE, onOpen);
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Open file' }));
    expect(screen.getByText('tmp/demo.md')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /demo.md/ }));
    fireEvent.click(screen.getByRole('button', { name: /demo.md/ }));
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('dialog')).toBeTruthy();
  } finally {
    window.removeEventListener(OPEN_CONVERSATION_CHANGE, onOpen);
  }
});

it('follows a resumed execution even with the previous stop receipt in history', () => {
  const user = createUserMessage('continue');
  const messages: Message[] = [user, { ...user, role: 'assistant', content: [
    { type: 'toolRequest', id: 'read', toolCall: { name: 'read', arguments: {} } },
  ] }];
  messages.push(createCancelledToolTurnTerminalMessage('parent', 'old', messages)!);
  const panel = (chatState: ChatState, stopping = false) => (
    <WorkspaceProgress messages={messages} snapshot={{ chatState }} stopping={stopping} />
  );
  const { container, rerender } = render(panel(ChatState.Idle), { wrapper: IntlTestWrapper });
  expect(container.textContent).toContain('Stopped');
  rerender(panel(ChatState.Thinking));
  expect(container.textContent).not.toContain('Stopped');
  rerender(panel(ChatState.Idle, true));
  expect(container.textContent).toContain('Stopping');
});

it('shows native assistant activations once and drops a stale tool estimate', () => {
  const receipt = (id: string, phase: 'start' | 'end'): Message => ({
    role: 'assistant', created: 2, metadata: { userVisible: true, agentVisible: false },
    content: [{ type: 'systemNotification', notificationType: 'inlineMessage', msg: '', data: {
      type: 'subagent_lifecycle', schema_version: 1, event_id: id + phase, session_id: 'parent',
      child_session_id: id, activation_id: id, phase, label: id, created_at: 2,
    } }],
  });
  const messages = [createUserMessage('task'), receipt('reviewer','start'),
    receipt('author','start'), receipt('reviewer','end')];
  const menu = (childCount: number, endedAt = 1000) => <TaskProgressMenu messages={messages}
    assistants={currentAssistantActivity(messages, 'parent', [{ id: 'author', stale: false, endedAt }])} snapshot={{
    chatState: ChatState.Thinking,
    promptActivity: { execution: { estimatedPercent: 5, childCount } } as AcpChatSessionSnapshot['promptActivity'],
  }} />;
  const { rerender } = render(menu(1), { wrapper: IntlTestWrapper });
  fireEvent.click(screen.getByText('1 assistant'));
  expect(screen.getByText('1 turn · 2 actions')).toBeTruthy();
  expect(screen.getByText('Ended')).toBeTruthy();
  rerender(menu(1, 3000));
  expect(screen.getAllByText('Ended')).toHaveLength(2);
  expect(screen.queryByText('1 assistant')).toBeNull();
  rerender(menu(0, 3000));
  expect(screen.queryByText('5%')).toBeNull();
});

it('groups repeat visits per child, keeping namesakes separate and the latest visit live', () => {
  const visit = (child: string, activation: string, phase: 'start' | 'end'): Message => ({
    role: 'assistant', created: 2, metadata: { userVisible: true, agentVisible: false },
    content: [{ type: 'systemNotification', notificationType: 'inlineMessage', msg: '', data: {
      type: 'subagent_lifecycle', schema_version: 1, event_id: activation + phase, session_id: 'parent',
      child_session_id: child, activation_id: activation, phase, label: 'QA', created_at: 2,
    } }],
  });
  const messages = [createUserMessage('review'), visit('a', 'one', 'start'),
    visit('a', 'two', 'start'), visit('a', 'one', 'end'), visit('b', 'three', 'end')];
  const menu = (items: Message[]) => <TaskProgressMenu messages={items}
    assistants={currentAssistantActivity(items, 'parent')} snapshot={{ chatState: ChatState.Thinking }} />;
  const { rerender } = render(menu(messages), { wrapper: IntlTestWrapper });
  fireEvent.click(screen.getByText('1 assistant'));
  expect(screen.getByText('1 turn · 3 actions')).toBeTruthy();
  fireEvent.click(screen.getByText('Grouped'));
  expect(screen.getAllByText('QA')).toHaveLength(2);
  expect(screen.getByText(/2 runs/).getAttribute('data-state')).toBe('running');
  rerender(menu([...messages, visit('a', 'two', 'end')]));
  expect(screen.getByText('2 runs · Ended')).toBeTruthy();
});

it('interleaves visits with tools by event time, counting each visit only once in either view', () => {
  const user = { ...createUserMessage('review'), created: 100 };
  const event = (id: string, phase: 'start' | 'end', time: number): Message => ({
    ...user, role: 'assistant', created: 110, content: [{
      type: 'systemNotification', notificationType: 'inlineMessage', msg: '', data: {
        type: 'subagent_lifecycle', schema_version: 1, event_id: id + phase, session_id: 'parent',
        child_session_id: 'qa', activation_id: id, phase, label: 'QA', created_at: time,
      },
    }],
  });
  const read = (created: number): Message => ({
    ...user, role: 'assistant', created, content: [{
      type: 'toolRequest', id: String(created), toolCall: { name: 'read', arguments: {} },
    }],
  });
  const { container } = render(<WorkspaceProgress messages={[
    user, read(101), read(104), event('a', 'start', 102), event('a', 'end', 103),
    event('a', 'end', 103), event('b', 'start', 105), event('b', 'end', 106),
  ]} />, { wrapper: IntlTestWrapper });
  const rows = () => Array.from(container.querySelectorAll('.wp-line > .wp-row, .wp-line > .wp-stage'),
    row => row.querySelector(row.matches('.wp-stage') ? 'strong' : 'small')?.textContent);
  const ordered = ['Review files', 'Started', 'Ended', 'Review files', 'Started', 'Ended'];
  expect(rows()).toEqual(ordered);
  fireEvent.click(screen.getByText('Grouped'));
  expect(rows()).toEqual(['Review files', '2 runs · Ended']);
  expect(screen.getByText('1 turn · 4 actions')).toBeTruthy();
  fireEvent.click(screen.getByText('Timeline'));
  expect(rows()).toEqual(ordered);
});

it('deducts each paused interval once even for late stop receipts', () => {
  const first = { ...createUserMessage('task'), created: 100 };
  const resume = (created: number): Message => ({
    ...first, id: 'resume-' + created, created, metadata: { userVisible: false, agentVisible: true,
      presentation: { continuation: true, afterMessageId: 'prior' } },
  });
  const second = resume(130);
  const third = resume(200);
  const stop = (user: Message, end: number) => createCancelledToolTurnTerminalMessage(
    'parent', 'run-' + end, [user, { ...user, role: 'assistant', content: [
      { type: 'toolRequest', id: 'read', toolCall: { name: 'read', arguments: {} } },
    ] }], new Date(end * 1000).toISOString()
  )!;
  render(<WorkspaceProgress messages={[
    first, second, third, { ...first, role: 'assistant', created: 205, id: 'answer' },
    stop({ ...second, metadata: first.metadata }, 140), stop(first, 110),
  ]} />, { wrapper: IntlTestWrapper });
  expect(screen.getAllByText('25s')).toHaveLength(2);
  expect(screen.getByText('1m 20s')).toBeTruthy();
});

it('attributes late terminal receipts to the original requests and excludes replay time', () => {
  const first = { ...createUserMessage('first'), created: 100 };
  const second = { ...createUserMessage('second'), created: 140 };
  const stop = (user: Message, end: number) => createCancelledToolTurnTerminalMessage(
    'parent', 'run-' + end, [user, { ...user, role: 'assistant', content: [
      { type: 'toolRequest', id: 'read', toolCall: { name: 'read', arguments: {} } },
    ] }], new Date(end * 1000).toISOString()
  )!;
  render(<WorkspaceProgress messages={[
    first, second, { ...second, role: 'assistant', content: [], created: 2400 },
    stop(second, 152), stop(first, 131),
  ]} />, { wrapper: IntlTestWrapper });
  expect(screen.getByText('31s')).toBeTruthy();
  expect(screen.getByText('12s')).toBeTruthy();
  expect(screen.getByText('52s')).toBeTruthy();
});
