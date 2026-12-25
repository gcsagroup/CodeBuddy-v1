import { createRequire } from 'node:module';
import { inputQueueRequest } from '../acp/inputQueue';
import { acpChatSessionActions } from '../acp/chatSessionStore';
import { deliverMainConversationMessage } from '../pets/mainConversation';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IntlProvider } from 'react-intl';
import { IntlTestWrapper } from '../i18n/test-utils';
import { ChatState } from '../types/chatState';
import type { MessageSubmissionLifecycle } from '../hooks/useChatSessionTypes';
import type { Message, UserInput } from '../types/message';
import type { DraftRequest, DraftSnapshot } from '../drafts/types';
import ChatInput from './ChatInput';
import { InlineEditor } from './InlineEditor';
import { MessageQueue } from './MessageQueue';
import { updateDesktopOwnership } from '../desktopOwnership';
import { QueuedMessageStorage } from '../utils/queuedMessageStorage';
import { getSessionGoal, pauseSessionGoal } from '../acp/goals';
import { OPEN_GOAL_EDITOR } from '../workspace-panel/goalPanel';
import { getSessionExtensions, addSessionExtension } from '../acp/session-extensions';
import type { ToolboxItem } from '../types/toolbox';
import * as conversion from '../utils/conversionUtils';
import { ATTACH_WORKSPACE_IMAGE } from '../workspace-panel/workspaceFilePanel';
import { conversationMention } from './conversationMention';
import { clearNewTaskDraft, initializeNewTaskDrafts, loadSessionDraft, readNewTaskDraft, updateNewTaskDraft } from '../utils/newTaskDraft';

vi.mock('../acp/inputQueue', () => ({ inputQueueRequest: vi.fn(async () => ({ version: 1, revision: 0, paused: false, activeRunId: null, items: [], selection: null })) }));

it('keeps the committed IME caret when a reference editor is reattached during composition', () => {
  const token = '"D:/work/file.md"';
  const files = new Map([[token, false]]);
  const editor = (value: string, editorRef: { current: HTMLElement | null }) =>
    <InlineEditor tabIndex={0} editorRef={editorRef} value={value} files={files} onText={vi.fn()} />;
  const before = token + ' ';
  const view = render(editor(before, { current: null }));
  const input = screen.getByRole('textbox');
  input.focus();
  const tail = input.lastChild as Text;
  const selection = window.getSelection()!;
  selection.collapse(tail, 1);
  fireEvent.compositionStart(input);
  const ref = { current: null };
  view.rerender(editor(before, ref));
  tail.appendData('和');
  selection.collapse(tail, 2);
  fireEvent.compositionEnd(input, { data: '和' });
  view.rerender(editor(before + '和', ref));
  expect(selection.anchorNode).toBe(tail);
  expect(selection.anchorOffset).toBe(2);
});

it('keeps a live review interactive even if the ordinary chat draft cannot load', async () => {
  const original = window.electron.newTaskDraft;
  window.electron.newTaskDraft = vi.fn().mockRejectedValue(new Error('unreadable'));
  const props = { sessionId: 'failed-review-draft', handleSubmit: vi.fn(), onStop: vi.fn(),
    setView: vi.fn(), chatState: ChatState.Idle };
  try {
    const view = render(<ChatInput {...props} reviewSlot={<textarea aria-label="feedback" />} />,
      { wrapper: IntlTestWrapper });
    const feedback = screen.getByLabelText('feedback');
    await userEvent.type(feedback, 'Revise');
    expect(feedback).toHaveValue('Revise');
    view.rerender(<ChatInput {...props} />);
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeVisible();
  } finally {
    window.electron.newTaskDraft = original;
  }
});

it('restores per-session drafts and only clears accepted input, preserving edits during submission', async () => {
  window.electron.newTaskDraft = vi.fn(async request => request.action === 'read' && request.key
    ? { [request.key]: { text: request.key === 'session:queue-test' ? 'saved A' : 'saved B' } } : {});
  await initializeNewTaskDrafts();
  let lifecycle: MessageSubmissionLifecycle | undefined;
  const submit = vi.fn(async (_input: UserInput, next?: MessageSubmissionLifecycle) => { lifecycle = next; });
  const view = setup(submit);
  try {
    const input = await screen.findByDisplayValue('saved A');
    view.changeState(ChatState.Idle);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(lifecycle).toBeDefined());
    expect(readNewTaskDraft('session:queue-test').text).toBe('saved A');
    act(() => lifecycle!.onRejectedBeforeAcceptance());
    expect(input).toHaveValue('saved A');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.change(input, { target: { value: 'newer A' } });
    act(() => lifecycle!.onAccepted());
    expect(readNewTaskDraft('session:queue-test').text).toBe('newer A');
    view.changeSession('other-draft');
    await screen.findByDisplayValue('saved B');
    view.changeSession('queue-test');
    await screen.findByDisplayValue('newer A');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(3));
    act(() => lifecycle!.onAccepted());
    expect(readNewTaskDraft('session:queue-test').text).toBe('');
    expect(readNewTaskDraft('session:other-draft').text).toBe('saved B');
  } finally {
    view.unmount();
    delete (window.electron as Partial<typeof window.electron>).newTaskDraft;
  }
});
const followUpChoice = vi.hoisted(() => ({ mode: 'queue' as 'queue' | 'steer', ready: true, error: false, reload: vi.fn() }));
vi.mock('../hooks/useFollowUpMode', () => ({ useFollowUpMode: () => followUpChoice }));
afterEach(() => { followUpChoice.mode = 'queue'; followUpChoice.ready = true; });

const selection = vi.hoisted(() => ({ item: null as ToolboxItem | null }));
vi.mock('../acp/session-extensions', () => ({
  getSessionExtensions: vi.fn(),
  addSessionExtension: vi.fn(),
}));

vi.mock('../acp/goals', () => ({
  getSessionGoal: vi.fn(),
  pauseSessionGoal: vi.fn(),
  setSessionPlanMode: vi.fn(),
  changeSessionGoal: vi.fn(),
}));

vi.mock('./ModelAndProviderContext', () => ({
  useModelAndProvider: () => ({ getCurrentModelAndProvider: async () => ({}) }),
}));
vi.mock('./alerts', () => ({
  AlertType: { Error: 'error', Warning: 'warning', Info: 'info' },
  useAlerts: () => ({ alerts: [], addAlert: vi.fn(), clearAlerts: vi.fn() }),
}));
const inputRender = vi.hoisted(() => vi.fn(() => ({ isEnabled: false })));
vi.mock('../hooks/useAudioRecorder', () => ({ useAudioRecorder: inputRender }));
vi.mock('./bottom_menu/DirSwitcher', () => ({ DirSwitcher: () => null }));
const controls = vi.hoisted(() => ({ agent: vi.fn(() => null), model: vi.fn() }));
vi.mock('./custom-agents/AgentSelector', () => ({ AgentSelector: controls.agent }));
vi.mock('./settings/models/bottom_bar/ModelsBottomBar', () => ({
  default: () => { controls.model(); return <button>Model selector</button>; },
}));
vi.mock('./bottom_menu/BottomMenuExtensionSelection', () => ({
  BottomMenuExtensionSelection: () => null,
}));
vi.mock('./bottom_menu/CostTracker', () => ({ CostTracker: () => null }));
vi.mock('./bottom_menu/ContextWindowIndicator', () => ({ ContextWindowIndicator: () => null }));
vi.mock('./MentionPopover', () => ({
  default: ({
    isOpen,
    onSelect,
  }: {
    isOpen: boolean;
    onSelect: (text: string, item: unknown) => void;
  }) =>
    isOpen && selection.item ? (
      <button onClick={() => onSelect('/selected', { toolboxItem: selection.item })}>
        Select toolbox item
      </button>
    ) : null,
}));
vi.mock('./ui/Diagnostics', () => ({ DiagnosticsModal: () => null }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function expandQueueIfPresent() {
  const expand = screen.queryByRole('button', { name: 'Expand queue' });
  if (expand) fireEvent.click(expand);
}

function setup(
  handleSubmit: (input: UserInput, lifecycle?: MessageSubmissionLifecycle) => Promise<void> | void,
  onSteerQueuedMessage?: (input: UserInput) => Promise<boolean>,
  canSubmitQueuedMessageWhileLoading = false,
  pauseQueueOnStop = false,
  pendingProps: {
    submissionDisabled?: boolean;
    automaticSteeringAllowed?: boolean;
    initialValue?: string;
    messages?: Message[];
    onPendingMessageChange?: (sessionId: string, message: Message | undefined) => void;
    onSubmissionAccepted?: () => void;
  } = {}
) {
  const onStop = vi.fn();
  const props = {
    sessionId: 'queue-test',
    handleSubmit,
    onStop,
    onSteerQueuedMessage,
    canSubmitQueuedMessageWhileLoading,
    pauseQueueOnStop,
    setView: vi.fn(),
    ...pendingProps,
  };
  const view = render(<ChatInput {...props} chatState={ChatState.Thinking} />, {
    wrapper: IntlTestWrapper,
  });
  expandQueueIfPresent();
  let currentState = ChatState.Thinking;
  let queueProcessingBlocked = false;
  let currentSessionId = props.sessionId;
  let currentMessages = pendingProps.messages ?? [];
  const rerender = () => {
    view.rerender(
      <ChatInput
        {...props}
        sessionId={currentSessionId}
        chatState={currentState}
        queueProcessingBlocked={queueProcessingBlocked}
        messages={currentMessages}
      />
    );
    expandQueueIfPresent();
  };
  return {
    ...view,
    onStop,
    changeBlocked: (blocked: boolean) => {
      queueProcessingBlocked = blocked;
      rerender();
    },
    changeState: (state: ChatState) => {
      currentState = state;
      rerender();
    },
    changeSession: (sessionId: string) => {
      currentSessionId = sessionId;
      rerender();
    },
    changeMessages: (messages: Message[]) => {
      currentMessages = messages;
      rerender();
    },
  };
}


describe('large pasted drafts', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
    vi.mocked(getSessionExtensions).mockResolvedValue([]);
  });
  afterEach(() => vi.unstubAllGlobals());
  it('keeps selectors stable during typing and transcript updates but refreshes model changes', () => {
    const props = { sessionId: 'typing', handleSubmit: vi.fn(), onStop: vi.fn(), setView: vi.fn(), chatState: ChatState.Streaming };
    // Keep the locale catalog stable so each delta changes only the transcript and usage.
    const catalog = {};
    const view = render(<ChatInput {...props} />, {
      wrapper: ({ children }) => <IntlProvider locale="en" messages={catalog}>{children}</IntlProvider>,
    });
    controls.agent.mockClear();
    controls.model.mockClear();
    const input = screen.getByTestId('chat-input');
    for (let i = 1; i <= 20; i++) {
      fireEvent.change(input, { target: { value: 'draft ' + i } });
      const item: Message = {
        id: 'reply', role: 'assistant', created: 1,
        content: [{ type: 'text', text: 'x'.repeat(i) }],
        metadata: { userVisible: true, agentVisible: true },
      };
      inputRender.mockClear();
      view.rerender(<ChatInput {...props} messages={[item]} totalTokens={i} />);
      // The first message changes the empty-draft state. Later deltas only
      // update the usage strip, without running the input's voice hook.
      if (i > 1) expect(inputRender).not.toHaveBeenCalled();
    }
    expect(input).toHaveValue('draft 20');
    expect(controls.agent).not.toHaveBeenCalled();
    expect(controls.model).not.toHaveBeenCalled();
    view.rerender(<ChatInput {...props} sessionModel="another-model" />);
    expect(controls.model).toHaveBeenCalled();
  });

  it('blocks task continuation until a queued edit is saved or cancelled', async () => {
    const items = [{ id: 'queued', content: 'Saved request', timestamp: 1, desktopGeneration: '', images: [], state: 'pending' as const }];
    vi.mocked(inputQueueRequest).mockResolvedValue({ version: 1, revision: 1, paused: true, activeRunId: null, selection: null, items });
    const onContinue = vi.fn();
    const props = { sessionId: 'stopped', handleSubmit: vi.fn(), onStop: vi.fn(), setView: vi.fn() };
    render(<ChatInput {...props} chatState={ChatState.Idle} onContinue={onContinue} />, { wrapper: IntlTestWrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit message' }));
    const editor = await screen.findByRole('textbox', { name: 'Edit message' });
    fireEvent.change(editor, { target: { value: 'Unsaved draft' } });
    const resume = screen.getByRole('button', { name: 'Continue task' });
    fireEvent.click(resume);
    expect(onContinue).not.toHaveBeenCalled();
    expect(resume).toBeDisabled();
    expect(editor).toHaveValue('Unsaved draft');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(resume).toBeEnabled();
  });

  it('protects the other client’s edit after polling while retaining the local draft', async () => {
    const { InputQueue } = createRequire(import.meta.url)('../../../../runtime/input-queue.mjs');
    const session = {};
    const queue = new InputQueue({
      readSession: () => structuredClone(session),
      updateSession: (_: string, update: (value: object) => void) => update(session),
    }, { active: () => null, closing: () => true });
    await queue.request('shared', { action: 'import', commandId: 'seed', items: [{ id: 'queued', content: 'Original', images: [] }] });
    vi.mocked(inputQueueRequest).mockImplementation((id, command) => queue.request(id, command));
    const props = { sessionId: 'shared', handleSubmit: vi.fn(), onStop: vi.fn(), setView: vi.fn() };
    render(<ChatInput {...props} chatState={ChatState.Idle} />, { wrapper: IntlTestWrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit message' }));
    const editor = await screen.findByRole('textbox', { name: 'Edit message' });
    fireEvent.change(editor, { target: { value: 'Local draft' } });
    const other = await queue.request('shared', { action: 'begin-edit', commandId: 'other-open', revision: 2, id: 'queued' });
    await queue.request('shared', { action: 'edit', commandId: 'other-save', revision: other.revision, id: 'queued', content: 'Other edit' });
    await queue.request('shared', { action: 'enqueue', commandId: 'other-marker', items: [{ id: 'marker', content: 'Poll marker', images: [] }] });
    await screen.findByText('Poll marker', {}, { timeout: 2000 });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })); });
    expect(queue.snapshot('shared').items[0].content).toBe('Other edit');
    expect(editor).toHaveValue('Local draft');
    expect(screen.getByRole('alert')).toBeVisible();
  });

  it('offers only task continuation until its queue has resumed', async () => {
    const items = [{ id: 'queued', content: 'Saved request', timestamp: 1, desktopGeneration: '', images: [], state: 'pending' as const }];
    vi.mocked(inputQueueRequest).mockImplementation(async (_, command) => ({
      version: 1, revision: 1, paused: command.action !== 'resume', activeRunId: null, selection: null, items,
    }));
    let accept!: () => void;
    const onContinue = vi.fn((accepted?: () => void) => new Promise<void>(resolve => {
      accept = () => { accepted?.(); resolve(); };
    }));
    const props = { sessionId: 'stopped', handleSubmit: vi.fn(), onStop: vi.fn(), setView: vi.fn() };
    const view = render(<ChatInput {...props} chatState={ChatState.Idle} onContinue={onContinue} />, { wrapper: IntlTestWrapper });
    await screen.findByText('Saved request');
    expect(screen.queryByText('Queue paused')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resume queue' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continue task' }));
    view.rerender(<ChatInput {...props} chatState={ChatState.Streaming} />);
    expect(screen.queryByRole('button', { name: 'Resume queue' })).toBeNull();
    expect(screen.queryByText('Queue paused')).toBeNull();
    await act(async () => { accept(); });
    expect(inputQueueRequest).toHaveBeenCalledWith('stopped', expect.objectContaining({ action: 'resume' }));
  });
  it('uses the send button for continuation only when the stopped composer is empty', () => {
    const onContinue = vi.fn();
    const props = { sessionId: 'stopped', handleSubmit: vi.fn(), onStop: vi.fn(), setView: vi.fn(), chatState: ChatState.Idle, onContinue };
    const view = render(<ChatInput {...props} onContinue={undefined} />, { wrapper: IntlTestWrapper });
    expect(screen.queryByLabelText('按住说话')).toBeNull();
    const send = screen.getByRole('button', { name: 'Send' });
    expect(send).toBeDisabled();
    fireEvent.click(send);
    expect(props.handleSubmit).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: 'hello' } });
    expect(send).toBeEnabled();
    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: '' } });
    expect(send).toBeDisabled();
    view.rerender(<ChatInput {...props} stopping onContinue={undefined} />);
    expect(screen.queryByLabelText('按住说话')).toBeNull();
    expect(document.querySelector('button[aria-busy="true"]')).toBeDisabled();
    view.rerender(<ChatInput {...props} />);
    const button = screen.getByRole('button', { name: 'Continue task' });
    expect(screen.queryByLabelText('按住说话')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Send$/ })).toBeNull();
    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: 'new request' } });
    expect(screen.getByRole('button', { name: /^Send$/ })).toBe(button);
    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue task' }));
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(props.handleSubmit).not.toHaveBeenCalled();
  });
  it('appends a toolbox skill draft once without submitting or replacing existing text', () => {
    const handleSubmit = vi.fn();
    const props = { sessionId: 'skill-draft', handleSubmit, onStop: vi.fn(), setView: vi.fn(), chatState: ChatState.Idle };
    const view = render(<ChatInput {...props} />, { wrapper: IntlTestWrapper });
    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: 'existing draft' } });
    view.rerender(<ChatInput {...props} draftDelivery={{ id: 'route-1', text: 'Use sync-skill:' }} />);
    expect(screen.getByTestId('chat-input')).toHaveValue('existing draft\nUse sync-skill:');
    view.rerender(<ChatInput {...props} draftDelivery={{ id: 'route-1', text: 'Use sync-skill:' }} />);
    expect(screen.getByTestId('chat-input')).toHaveValue('existing draft\nUse sync-skill:');
    expect(handleSubmit).not.toHaveBeenCalled();
    expect(localStorage.getItem('queued-messages-skill-draft')).toBeNull();
    view.rerender(<ChatInput {...props} draftDelivery={{ id: 'route-2', text: 'Use sync-skill:' }} />);
    expect(screen.getByTestId('chat-input')).toHaveValue('existing draft\nUse sync-skill:\nUse sync-skill:');
  });
  it('seeds creation guidance only into an empty composer and permits a new seed after clearing', () => {
    const handleSubmit = vi.fn();
    const props = { sessionId: 'creation-seed', handleSubmit, onStop: vi.fn(), setView: vi.fn(), chatState: ChatState.Idle };
    const delivery = { text: 'Continue editing this configuration', mode: 'seed-if-empty' as const };
    const view = render(<ChatInput {...props} draftDelivery={{ ...delivery, id: 'first-entry' }} />, { wrapper: IntlTestWrapper });
    expect(screen.getByTestId('chat-input')).toHaveValue(delivery.text);
    view.rerender(<ChatInput {...props} draftDelivery={{ ...delivery, id: 'second-entry' }} />);
    expect(screen.getByTestId('chat-input')).toHaveValue(delivery.text);
    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: '' } });
    view.rerender(<ChatInput {...props} draftDelivery={{ ...delivery, id: 'third-entry' }} />);
    expect(screen.getByTestId('chat-input')).toHaveValue(delivery.text);
    expect(handleSubmit).not.toHaveBeenCalled();
  });
  it('replaces an untouched creation seed but keeps an edited composer', () => {
    const props = { sessionId: 'template-seed', handleSubmit: vi.fn(), onStop: vi.fn(), setView: vi.fn(), chatState: ChatState.Idle };
    const seed = 'Create an agent: ';
    const text = seed + 'Artist';
    const view = render(<ChatInput {...props} draftDelivery={{ id: 'a', text: seed, mode: 'seed-if-empty' }} />, { wrapper: IntlTestWrapper });
    view.rerender(<ChatInput {...props} draftDelivery={{ id: 'b', text, seed }} />);
    expect(screen.getByTestId('chat-input')).toHaveValue(text);
    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: 'My own notes' } });
    view.rerender(<ChatInput {...props} draftDelivery={{ id: 'c', text, seed }} />);
    expect(screen.getByTestId('chat-input')).toHaveValue('My own notes\n' + text);
  });
  it('preserves restored user text and attachments when creation guidance is offered again', () => {
    const key = 'session:creation-restored' as const;
    const images = [{ id: 'creation-image', dataUrl: 'data:image/png;base64,YQ==', isLoading: false }];
    const files = [{ id: 'creation-file', path: 'D:\\drafts\\notes.txt', name: 'notes.txt', type: 'text/plain', isImage: false, isVideo: false }];
    updateNewTaskDraft(key, { text: 'My unsent request', images, files });
    const props = { sessionId: 'creation-restored', newTaskDraftKey: key, handleSubmit: vi.fn(), onStop: vi.fn(), setView: vi.fn(), chatState: ChatState.Idle };
    const delivery = { text: 'Continue editing this configuration', mode: 'seed-if-empty' as const };
    const first = render(<ChatInput {...props} draftDelivery={{ ...delivery, id: 'old-entry' }} />, { wrapper: IntlTestWrapper });
    expect(screen.getByTestId('chat-input')).toHaveValue('My unsent request');
    first.unmount();
    const reopened = render(<ChatInput {...props} draftDelivery={{ ...delivery, id: 'new-entry' }} />, { wrapper: IntlTestWrapper });
    expect(screen.getByTestId('chat-input')).toHaveValue('My unsent request');
    expect(screen.getByRole('img')).toHaveAttribute('src', images[0].dataUrl);
    expect(screen.getByText('notes.txt')).toBeVisible();
    expect(props.handleSubmit).not.toHaveBeenCalled();
    reopened.unmount();
    clearNewTaskDraft(key);
  });
  it('deduplicates a picked skill across separate visits without changing the outgoing draft', async () => {
    const key = 'session:skill-roundtrip' as const;
    const skill = { name: 'media-quality', label: '媒体与动画质检', token: '使用 media-quality 技能：' };
    updateNewTaskDraft(key, { text: '核对这张图' });
    const handleSubmit = vi.fn();
    const visit = (id: string) => render(<ChatInput sessionId="skill-roundtrip" newTaskDraftKey={key}
      handleSubmit={handleSubmit} onStop={vi.fn()} setView={vi.fn()} chatState={ChatState.Idle}
      draftDelivery={{ id, text: skill.token, skill }} />, { wrapper: IntlTestWrapper });
    visit('first').unmount();
    const view = visit('again');
    const input = screen.getByTestId('chat-input');
    expect(input.querySelectorAll('[data-mention]')).toHaveLength(1);
    expect(input).toHaveTextContent('核对这张图 媒体与动画质检');
    expect(handleSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    await waitFor(() => expect(handleSubmit).toHaveBeenCalledOnce());
    expect(handleSubmit.mock.calls[0][0].msg).toBe('核对这张图\n' + skill.token);
    view.unmount();
    clearNewTaskDraft(key);
  });

  it('leaves a reference-only composer intact when creation guidance is offered', () => {
    const key = 'session:creation-reference' as const;
    const reference = conversationMention('linked-chat', 'Existing context').trim();
    updateNewTaskDraft(key, { text: reference });
    const props = { sessionId: 'creation-reference', newTaskDraftKey: key, handleSubmit: vi.fn(), onStop: vi.fn(), setView: vi.fn(), chatState: ChatState.Idle };
    const view = render(<ChatInput {...props} draftDelivery={{ id: 'reference-entry', text: 'Create an agent', mode: 'seed-if-empty' }} />, { wrapper: IntlTestWrapper });
    expect(screen.getByTestId('chat-input')).toHaveTextContent('Existing context');
    expect(readNewTaskDraft(key).text).toBe(reference);
    expect(props.handleSubmit).not.toHaveBeenCalled();
    view.unmount();
    clearNewTaskDraft(key);
  });
  it('consumes a skipped seed after disk restoration without requiring another text write', async () => {
    const key = 'session:creation-disk-restore' as const;
    const originalStorage = window.electron.newTaskDraft;
    const storage = vi.fn(async (request: DraftRequest) => request.action === 'read' ? { [key]: { text: 'Restored user request' } } : {});
    window.electron.newTaskDraft = storage;
    await loadSessionDraft(key);
    const onDraftDelivered = vi.fn();
    const view = render(<ChatInput sessionId="creation-disk-restore" newTaskDraftKey={key} handleSubmit={vi.fn()} onStop={vi.fn()} setView={vi.fn()} chatState={ChatState.Idle}
      draftDelivery={{ id: 'disk-entry', text: 'Create an agent', mode: 'seed-if-empty' }} onDraftDelivered={onDraftDelivered} />, { wrapper: IntlTestWrapper });
    try {
      expect(screen.getByTestId('chat-input')).toHaveValue('Restored user request');
      await waitFor(() => expect(onDraftDelivered).toHaveBeenCalledWith('disk-entry'));
      expect(storage.mock.calls.some(([request]) => request.action === 'update' && Object.prototype.hasOwnProperty.call(request.patch, 'text'))).toBe(false);
    } finally {
      view.unmount();
      window.electron.newTaskDraft = originalStorage;
      clearNewTaskDraft(key);
    }
  });
  it.each([true, false])('acknowledges an inserted creation seed only after successful text persistence (success=%s)', async success => {
    const key = `session:creation-write-${success}` as const;
    const originalStorage = window.electron.newTaskDraft;
    let resolve!: (value: DraftSnapshot) => void, reject!: (error: Error) => void;
    const writing = new Promise<DraftSnapshot>((ok, fail) => { resolve = ok; reject = fail; });
    window.electron.newTaskDraft = vi.fn(async request => request.action === 'update' && request.patch.text === 'Create an agent' ? writing : {});
    const onDraftDelivered = vi.fn();
    const view = render(<ChatInput sessionId={`creation-write-${success}`} newTaskDraftKey={key} handleSubmit={vi.fn()} onStop={vi.fn()} setView={vi.fn()} chatState={ChatState.Idle}
      draftDelivery={{ id: 'write-entry', text: 'Create an agent', mode: 'seed-if-empty' }} onDraftDelivered={onDraftDelivered} />, { wrapper: IntlTestWrapper });
    try {
      expect(screen.getByTestId('chat-input')).toHaveValue('Create an agent');
      expect(onDraftDelivered).not.toHaveBeenCalled();
      await act(async () => { if (success) resolve({}); else reject(Error('Disk unavailable')); });
      if (success) await waitFor(() => expect(onDraftDelivered).toHaveBeenCalledWith('write-entry'));
      else expect(onDraftDelivered).not.toHaveBeenCalled();
      expect(screen.getByTestId('chat-input')).toHaveValue('Create an agent');
    } finally {
      view.unmount();
      window.electron.newTaskDraft = originalStorage;
      clearNewTaskDraft(key);
    }
  });
  it.each(['cold', 'warm'] as const)('keeps an incoming %s resumed draft from replacing text or attachments through its initial-value channel', mode => {
    const key = `session:example-${mode}` as const;
    const images = [{ id: 'example-image', dataUrl: 'data:image/png;base64,YQ==', isLoading: false }];
    const files = [{ id: 'example-file', path: 'D:\\drafts\\notes.txt', name: 'notes.txt', type: 'text/plain', isImage: false, isVideo: false }];
    updateNewTaskDraft(key, { text: '原有草稿', images, files });
    const handleSubmit = vi.fn();
    const props = { sessionId: `example-${mode}`, newTaskDraftKey: key, handleSubmit, onStop: vi.fn(), setView: vi.fn(), chatState: ChatState.Idle };
    const incoming = { initialValue: '团队示例', initialPrompt: '团队示例', recipeAccepted: true,
      draftDelivery: { id: 'example-route', text: '团队示例' } };
    const view = render(<ChatInput {...props} {...(mode === 'cold' ? incoming : {})} />, { wrapper: IntlTestWrapper });
    try {
      if (mode === 'warm') view.rerender(<ChatInput {...props} {...incoming} />);
      expect(screen.getByTestId('chat-input')).toHaveValue('原有草稿\n团队示例');
      expect(screen.getByRole('img')).toHaveAttribute('src', images[0].dataUrl);
      expect(screen.getByText('notes.txt')).toBeVisible();
      view.rerender(<ChatInput {...props} {...incoming} />);
      expect(screen.getByTestId('chat-input')).toHaveValue('原有草稿\n团队示例');
      const recipeSeed = { initialValue: '原有配方提示', initialPrompt: '原有配方提示', recipeAccepted: true };
      view.rerender(<ChatInput {...props} {...recipeSeed} />);
      expect(screen.getByTestId('chat-input')).toHaveValue('原有草稿\n团队示例');
      expect(screen.getByRole('img')).toHaveAttribute('src', images[0].dataUrl);
      view.unmount();
      const restored = render(<ChatInput {...props} {...recipeSeed} />, { wrapper: IntlTestWrapper });
      expect(screen.getByTestId('chat-input')).toHaveValue('原有草稿\n团队示例');
      expect(screen.getByRole('img')).toHaveAttribute('src', images[0].dataUrl);
      expect(screen.getByText('notes.txt')).toBeVisible();
      restored.unmount();
      expect(handleSubmit).not.toHaveBeenCalled();
      expect(readNewTaskDraft(key)).toMatchObject({ text: '原有草稿\n团队示例', images, files });
    } finally { view.unmount(); clearNewTaskDraft(key); }
  });
  it.each([undefined, ''] as const)('seeds a recipe only when no saved session text exists (%s)', stored => {
    const key = `session:recipe-seed-${stored === undefined ? 'new' : 'cleared'}` as const;
    clearNewTaskDraft(key);
    if (stored !== undefined) updateNewTaskDraft(key, { text: stored });
    const handleSubmit = vi.fn();
    const view = render(<ChatInput sessionId="recipe-seed" newTaskDraftKey={key} handleSubmit={handleSubmit} setView={vi.fn()}
      chatState={ChatState.Idle} initialValue="配方默认提示" initialPrompt="配方默认提示" recipeAccepted />, { wrapper: IntlTestWrapper });
    try {
      expect(screen.getByTestId('chat-input')).toHaveValue(stored ?? '配方默认提示');
      expect(handleSubmit).not.toHaveBeenCalled();
    } finally { view.unmount(); clearNewTaskDraft(key); }
  });
  it('adds every selected file as a separate attachment without replacing typed text', async () => {
    const submit = vi.fn((_input: UserInput, lifecycle?: MessageSubmissionLifecycle) => lifecycle?.onAccepted());
    const view = setup(submit);
    view.changeState(ChatState.Idle);
    const picker = view.container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(picker.multiple).toBe(true);
    const originalPathForFile = window.electron.getPathForFile;
    window.electron.getPathForFile = file => `C:/picker-fixture/${file.name}`;
    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: 'keep this draft' } });
    fireEvent.change(picker, { target: { files: [new File(['first'], 'first.txt'), new File(['second'], 'second.pdf')] } });
    await screen.findByText('first.txt');
    await screen.findByText('second.pdf');
    expect(screen.getByTestId('chat-input')).toHaveValue('keep this draft');
    fireEvent.keyDown(screen.getByTestId('chat-input'), { key: 'Enter' });
    await waitFor(() => expect(submit).toHaveBeenCalledWith(expect.objectContaining({ msg: 'keep this draft C:/picker-fixture/first.txt C:/picker-fixture/second.pdf' }), expect.anything()));
    window.electron.getPathForFile = originalPathForFile;
  });
  it('accepts an external image dropped over the editor once without replacing or sending the draft', async () => {
    const submit = vi.fn();
    const view = setup(submit);
    view.changeState(ChatState.Idle);
    const input = screen.getByTestId('chat-input');
    const original = window.electron.getPathForFile;
    const normalize = vi.spyOn(conversion, 'compressImageDataUrl').mockResolvedValue('data:image/png;base64,aGVsbG8=');
    try {
      window.electron.getPathForFile = () => 'C:/fixture/photo.png';
      fireEvent.change(input, { target: { value: 'keep this draft' } });
      const file = new File(['hello'], 'photo.png', { type: 'image/png' });
      expect(fireEvent.drop(input, { dataTransfer: { files: [file] } })).toBe(false);
      await screen.findByAltText('photo.png');
      expect(normalize).toHaveBeenCalledTimes(1);
      expect(input).toHaveValue('keep this draft');
      expect(submit).not.toHaveBeenCalled();
    } finally {
      normalize.mockRestore();
      window.electron.getPathForFile = original;
    }
  });

  it('rejects an overflowing picker batch without silently retaining a subset or submitting the draft', async () => {
    const submit = vi.fn();
    const view = setup(submit);
    view.changeState(ChatState.Idle);
    const input = screen.getByTestId('chat-input');
    fireEvent.change(input, { target: { value: 'keep this draft' } });
    const picker = view.container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(picker, { target: { files: Array.from({ length: 9 }, (_, i) => new File(['image'], `${i}.png`, { type: 'image/png' })) } });
    expect(await screen.findByText(/already has 0 images; you are adding 9, but the limit is 8/)).toBeVisible();
    expect(screen.getByText(/This batch was not added or sent/)).toBeVisible();
    expect(input).toHaveValue('keep this draft');
    expect(screen.queryByRole('button', { name: 'Remove file' })).toBeNull();
    expect(submit).not.toHaveBeenCalled();
  });
  it('keeps selected insertion and later edits exact without putting the payload in the textarea', async () => {
    const submit = vi.fn((_input: UserInput, lifecycle?: MessageSubmissionLifecycle) => lifecycle?.onAccepted());
    const view = setup(submit);
    view.changeState(ChatState.Idle);
    const input = screen.getByTestId('chat-input') as HTMLTextAreaElement;
    const payload = '中文🙂 {"line":"value"}\r\n'.repeat(18000);
    fireEvent.change(input, { target: { value: 'before REPLACE after' } });
    input.setSelectionRange(7, 14);
    const paste = (text: string) => fireEvent.paste(input, { clipboardData: { files: [], getData: (type: string) => type === 'text/plain' ? text : '<b>do not parse large HTML</b>' } });
    paste(payload);
    expect(input.value).toBe('');
    expect(screen.getByRole('button', { name: 'Remove pasted text' })).toBeVisible();
    fireEvent.change(input, { target: { value: '\nfollow up' } });
    input.setSelectionRange(1, 7);
    const second = 'second'.repeat(1200);
    paste(second);
    fireEvent.change(input, { target: { value: '\nlast question' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit.mock.calls[0][0].msg).toBe('before ' + payload + ' after\n' + second + ' up\nlast question');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove pasted text' })).toBeNull());
    expect(input.value).toBe('');
  });

  it('retains the complete collapsed draft after rejection and allows removing only its text block', async () => {
    const submit = vi.fn((_input: UserInput, lifecycle?: MessageSubmissionLifecycle) => lifecycle?.onRejectedBeforeAcceptance());
    const view = setup(submit);
    view.changeState(ChatState.Idle);
    const input = screen.getByTestId('chat-input') as HTMLTextAreaElement;
    const payload = '[Pasted Content 1000 chars]\n'.repeat(200);
    fireEvent.paste(input, { clipboardData: { files: [], getData: () => payload } });
    fireEvent.change(input, { target: { value: 'keep this' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit.mock.calls[0][0].msg).toBe(payload + 'keep this');
    expect(input.value).toBe('keep this');
    fireEvent.click(screen.getByRole('button', { name: 'Remove pasted text' }));
    expect(input.value).toBe('keep this');
    expect(screen.queryByRole('button', { name: 'Remove pasted text' })).toBeNull();
  });
});

describe('workspace images added to the composer', () => {
  it('sends sampled video images with their inspection scope through the composer', async () => {
    const submit = vi.fn();
    render(<ChatInput sessionId="video-evidence" chatState={ChatState.Idle}
      handleSubmit={submit} onStop={vi.fn()} setView={vi.fn()} droppedFiles={[{
        id: 'video', name: 'sample.mp4', path: '/sample.mp4', type: 'video/mp4',
        isImage: false, isVideo: true,
        frameDataUrls: ['data:image/jpeg;base64,YQ==', 'data:image/jpeg;base64,Yg=='],
        videoSample: { durationSeconds: 10, timestampsSeconds: [0.25, 9.75] },
      }]} />, { wrapper: IntlTestWrapper });
    expect(screen.getByText('2 sampled frames · audio not analyzed')).toBeVisible();
    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: 'Describe the clip' } });
    fireEvent.keyDown(screen.getByTestId('chat-input'), { key: 'Enter' });
    await waitFor(() => expect(submit).toHaveBeenCalled());
    const sent = submit.mock.calls[0][0];
    expect(sent.msg).toContain('[Video inspection scope]');
    expect(sent.msg).toContain('0:09.750');
    expect(sent.msg).toContain('"audioAnalyzed":false');
    expect(sent.images.map((image: { data: string }) => image.data)).toEqual(['YQ==', 'Yg==']);
  });

  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      }
    );
    vi.mocked(getSessionExtensions).mockResolvedValue([]);
  });
  afterEach(() => vi.unstubAllGlobals());
  it('reserves stats during history loading and enables stop only when the turn is active', () => {
    const props = { sessionId: 'history-switch', handleSubmit: vi.fn(), setView: vi.fn(), onStop: vi.fn() };
    const view = render(<ChatInput {...props} chatState={ChatState.LoadingConversation} />, { wrapper: IntlTestWrapper });
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    expect(screen.getByTestId('composer-stats')).not.toBeVisible();
    view.rerender(<ChatInput {...props} chatState={ChatState.Thinking} />);
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(props.onStop).toHaveBeenCalledOnce();
  });

  it('waits for the loaded main composer before acknowledging a pet draft', async () => {
    const submit = vi.fn(), received = vi.fn();
    const delivery = deliverMainConversationMessage('cold-main', { msg: 'cold draft', images: [], composerAction: 'add' }).then(received);
    const props = { sessionId: 'cold-main', handleSubmit: submit, setView: vi.fn(), initialValue: '' };
    const view = render(<ChatInput {...props} sessionLoaded={false} chatState={ChatState.LoadingConversation} />, { wrapper: IntlTestWrapper });
    await act(async () => {});
    expect(received).not.toHaveBeenCalled();
    view.rerender(<ChatInput {...props} sessionLoaded chatState={ChatState.Idle} />);
    await act(async () => { await delivery; });
    expect(screen.getByTestId('chat-input')).toHaveValue('cold draft');
    expect(received).toHaveBeenCalledTimes(1);
    expect(submit).not.toHaveBeenCalled();
  });

  it('inserts Alt+Enter at the caret or selection inside a multiline creation template', () => {
    const submit = vi.fn();
    const before = '帮我创建一个智能体。\n\n擅长领域：写小说';
    const after = '主要任务：开发';
    setup(submit, undefined, false, false, { initialValue: before + after });
    const input = screen.getByTestId('chat-input') as HTMLTextAreaElement;
    input.setSelectionRange(before.length, before.length);
    fireEvent.keyDown(input, { key: 'Enter', altKey: true });
    expect(input.value).toBe(before + '\n' + after);
    expect(input.selectionStart).toBe(before.length + 1);
    input.setSelectionRange(before.length + 1, before.length + 6);
    fireEvent.keyDown(input, { key: 'Enter', altKey: true });
    expect(input.value).toBe(before + '\n\n开发');
    expect(submit).not.toHaveBeenCalled();
  });

  it('accepts an early pet picker draft after initialization without queueing or sending', async () => {
    const submit = vi.fn();
    const delivery = deliverMainConversationMessage('queue-test', { msg: 'pet draft', images: [], composerAction: 'add' });
    const view = setup(submit, undefined, false, false, { initialValue: 'existing draft' });
    await act(async () => { await delivery; });
    expect(screen.getByTestId('chat-input')).toHaveValue('existing draft\npet draft');
    await act(async () => { await deliverMainConversationMessage('queue-test', { msg: '', images: [], composerAction: 'plan' }); });

    view.changeState(ChatState.Idle);
    expect(submit).not.toHaveBeenCalled();
    expect(new QueuedMessageStorage(localStorage, 'queue-test').read()).toEqual([]);
  });

  it('keeps the image as a draft until Send and never transfers it into another session', async () => {
    const normalize = vi
      .spyOn(conversion, 'compressImageDataUrl')
      .mockResolvedValue('data:image/png;base64,aGVsbG8=');
    const submit = vi.fn();
    const view = setup(submit);
    view.changeState(ChatState.Idle);
    try {
      await act(async () => {
        window.dispatchEvent(
          new CustomEvent(ATTACH_WORKSPACE_IMAGE, {
            detail: {
              sessionId: 'foreign',
              name: 'sun.png',
              dataUrl: 'data:image/png;base64,aGVsbG8=',
            },
          })
        );
      });
      expect(normalize).not.toHaveBeenCalled();
      await act(async () => {
        window.dispatchEvent(
          new CustomEvent(ATTACH_WORKSPACE_IMAGE, {
            detail: {
              sessionId: 'queue-test',
              name: 'sun.png',
              dataUrl: 'data:image/png;base64,aGVsbG8=',
            },
          })
        );
      });
      expect(screen.getByRole('button', { name: 'Remove image' })).toBeVisible();
      expect(submit).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('img').closest('button')!);
      expect(screen.getByRole('dialog')).toBeVisible();
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('button', { name: 'Remove image' })).toBeVisible();
      expect(submit).not.toHaveBeenCalled();
      view.changeSession('new-session');
      expect(screen.queryByRole('button', { name: 'Remove image' })).toBeNull();
      expect(submit).not.toHaveBeenCalled();
    } finally {
      normalize.mockRestore();
    }
  });
  it('enforces the existing image limit even when menu actions arrive before a render', async () => {
    const normalize = vi
      .spyOn(conversion, 'compressImageDataUrl')
      .mockResolvedValue('data:image/png;base64,aGVsbG8=');
    const submit = vi.fn();
    setup(submit);
    try {
      await act(async () => {
        for (let i = 0; i < 11; i++)
          window.dispatchEvent(
            new CustomEvent(ATTACH_WORKSPACE_IMAGE, {
              detail: {
                sessionId: 'queue-test',
                name: 'sun.png',
                dataUrl: 'data:image/png;base64,aGVsbG8=',
              },
            })
          );
      });
      expect(screen.getAllByRole('button', { name: 'Remove image' })).toHaveLength(8);
      expect(screen.getByText(/already has 8 images; you are adding 1, but the limit is 8/)).toBeVisible();
      vi.useFakeTimers();
      try {
        // Repeated attempts restart the short notice without leaving a sticky banner.
        act(() => window.dispatchEvent(new CustomEvent(ATTACH_WORKSPACE_IMAGE, { detail: { sessionId: 'queue-test', name: 'extra.png', dataUrl: 'data:image/png;base64,aGVsbG8=' } })));
        act(() => vi.advanceTimersByTime(12000));
        expect(screen.queryByText(/already has 8 images; you are adding 1, but the limit is 8/)).toBeNull();
      } finally { vi.useRealTimers(); }
      expect(submit).not.toHaveBeenCalled();
    } finally {
      normalize.mockRestore();
    }
  });
});

describe('compact queue presentation', () => {
 const item={id:'first',content:'First queued request',timestamp:1,images:[]};
 const props={onRemoveMessage:vi.fn(),onSteerMessage:vi.fn(),onEditMessage:vi.fn()};
 it('keeps ten original rows in one scrollable card with only three actions per row', () => {
  const messages=Array.from({length:10},(_,index)=>({...item,id:String(index),content:'Message '+index}));
  const view=render(<MessageQueue {...props} queuedMessages={messages}/>,{wrapper:IntlTestWrapper});
  expect(screen.getAllByRole('button')).toHaveLength(30);
  expect(screen.getAllByRole('button',{name:'Send sooner'})).toHaveLength(10);
  expect(view.container.querySelectorAll('[data-queue-row]')).toHaveLength(10);
  expect(screen.queryByRole('button',{name:/Expand|Collapse|More|Clear/})).toBeNull();
  expect(screen.queryByText(/step|automatically/i)).toBeNull();
  expect(screen.getByText('Message 9')).toBeVisible();
 });
 it('keeps a large payload compact and preserves its full text when edited', () => {
  const content='中文🙂\n'.repeat(24000),edit=vi.fn();
  const view=render(<MessageQueue {...props} onEditMessage={edit} queuedMessages={[{...item,content}]}/>,{wrapper:IntlTestWrapper});
  expect(view.container.textContent.length).toBeLessThan(1000);
  fireEvent.click(screen.getByRole('button',{name:'Edit message'}));
  const editor=screen.getByRole('textbox'); expect(editor).toHaveValue('');
  fireEvent.change(editor,{target:{value:'\nextra instruction'}});fireEvent.click(screen.getByRole('button',{name:'Save'}));
  expect(edit).toHaveBeenCalledWith('first',content+'\nextra instruction');
 });
 it('leaves editing when its row is removed and keeps the remaining row usable', async () => {
  const editing=vi.fn(),second={...item,id:'second',content:'Remaining message'};
  const view=render(<MessageQueue {...props} onEditingChange={editing} queuedMessages={[item,second]}/>,{wrapper:IntlTestWrapper});
  fireEvent.click(screen.getAllByRole('button',{name:'Edit message'})[0]);
  expect(editing).toHaveBeenLastCalledWith(item);
  view.rerender(<MessageQueue {...props} onEditingChange={editing} queuedMessages={[second]}/>);
  await waitFor(()=>expect(editing).toHaveBeenLastCalledWith(null));
  expect(screen.queryByRole('textbox')).toBeNull();expect(screen.getByRole('button',{name:'Send sooner'})).toBeEnabled();
 });
 it('keeps an unsent row removable during a pending cancellation', () => {
  const remove=vi.fn();render(<MessageQueue {...props} onRemoveMessage={remove} queuedMessages={[item]} waitingMessageId="first" blockedReason="Waiting for cancellation"/>,{wrapper:IntlTestWrapper});
  expect(screen.getByText('Waiting for cancellation')).toBeVisible();
  expect(screen.getByRole('button',{name:'Send sooner'})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Remove this message from queue'}));expect(remove).toHaveBeenCalledWith('first');
 });
 it.each([false,true])('keeps uncertain delivery protected with activeRun=%s', active => {
  const confirm=vi.fn();render(<MessageQueue {...props} onConfirmNotSent={confirm} hasActiveRun={active} queuedMessages={[{...item,delivery:'submitting'}]}/>,{wrapper:IntlTestWrapper});
  expect(screen.getAllByRole('button')).toHaveLength(1);
  const retry=screen.getByRole('button',{name:'Check sending status and requeue'});
  expect(retry).toHaveProperty('disabled',active);
  expect(screen.queryByRole('button',{name:'Edit message'})).toBeNull();
  expect(screen.queryByRole('button',{name:'Remove this message from queue'})).toBeNull();
  if(!active){fireEvent.click(retry);expect(confirm).toHaveBeenCalledExactlyOnceWith('first');}
 });
});

describe('ChatInput queue delivery', () => {
  it('restores same-name file chips without changing literal paths, command text or the session URI', async () => {
    const key = 'session:picker-roundtrip' as const;
    const a = '"D:/work/east/report.txt"';
    const b = '"D:/work/west/report.txt"';
    const chat = conversationMention('notes', 'Budget').trim();
    const body = '比较 ' + a + ' 和 ' + b + '，保留 "D:/work/manual.txt"';
    updateNewTaskDraft(key, { text: body + '\n' + chat, inlineFiles: [a, b].map(token => ({ token, directory: false })) });
    const handleSubmit = vi.fn();
    const view = render(<ChatInput sessionId="picker-roundtrip" newTaskDraftKey={key}
      handleSubmit={handleSubmit} onStop={vi.fn()} setView={vi.fn()} chatState={ChatState.Idle} />, { wrapper: IntlTestWrapper });
    const input = screen.getByTestId('chat-input');
    expect(input.querySelectorAll('[data-mention]')).toHaveLength(3);
    expect(input).toHaveTextContent('比较 east/report.txt 和 west/report.txt，保留 "D:/work/manual.txt" Budget');
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    await waitFor(() => expect(handleSubmit).toHaveBeenCalledOnce());
    expect(handleSubmit.mock.calls[0][0].msg).toBe(body + '\n' + chat);
    expect(handleSubmit.mock.calls[0][0].presentation.inlineFiles).toEqual([
      { token: a, directory: false }, { token: b, directory: false },
    ]);
    view.unmount();
    clearNewTaskDraft(key);
  });

  it('keeps referenced conversations as chips across rejection and submits their canonical URI on retry', async () => {
    const reference = conversationMention('native-source', 'Previous task').trim();
    const submit = vi.fn(async (_input: UserInput, lifecycle?: MessageSubmissionLifecycle) =>
      lifecycle?.onRejectedBeforeAcceptance()
    );
    const view = setup(submit, undefined, false, false, { initialValue: `Continue work\n${reference}` });
    view.changeState(ChatState.Idle);
    const input = screen.getByTestId('chat-input');
    expect(input).toHaveTextContent('Continue work Previous task');
    expect(input.querySelector('[data-mention]')).toHaveAttribute('contenteditable', 'false');
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    await waitFor(() => expect(submit).toHaveBeenCalledOnce());
    expect(submit.mock.calls[0][0].msg).toBe(`Continue work\n${reference}`);
    expect(input).toHaveTextContent('Continue work Previous task');
    expect(input.querySelector('[data-mention]')).toHaveAttribute('contenteditable', 'false');
    submit.mockImplementation(async (_input, lifecycle) => lifecycle?.onAccepted());
    input.firstChild!.textContent = 'Continue with the new requirement\n';
    fireEvent.input(input);
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    expect(submit.mock.calls[1][0].msg).toBe(`Continue with the new requirement\n${reference}`);
    expect(screen.getByTestId('chat-input')).toHaveValue('');
    expect(screen.queryByText('Previous task')).toBeNull();
  });

  it.each(['accepted', 'rejected', 'uncertain', 'switched'] as const)(
    'resumes reading only for an accepted explicit send in the same view: %s',
    async (outcome) => {
      const pending = deferred<void>();
      let receipt!: MessageSubmissionLifecycle;
      const submit = vi.fn((_input: UserInput, lifecycle?: MessageSubmissionLifecycle) => {
        receipt = lifecycle!;
        return pending.promise;
      });
      const follow = vi.fn();
      const view = setup(submit, undefined, false, false, { onSubmissionAccepted: follow });
      view.changeState(ChatState.Idle);
      const input = screen.getByTestId('chat-input');
      fireEvent.change(input, { target: { value: 'explicit new message' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      await waitFor(() => expect(submit).toHaveBeenCalledOnce());
      expect(follow).not.toHaveBeenCalled();
      if (outcome === 'switched') view.changeSession('another-session');
      act(() => {
        if (outcome === 'rejected') receipt.onRejectedBeforeAcceptance();
        else if (outcome === 'uncertain') receipt.onDeliveryUncertain?.();
        else {
          receipt.onAccepted();
          receipt.onAccepted();
        }
      });
      expect(follow).toHaveBeenCalledTimes(outcome === 'accepted' ? 1 : 0);
      await act(async () => pending.resolve());
    }
  );

  it('clears the received draft before the turn finishes and leaves later input intact', async () => {
    const pending = deferred<void>();
    let lifecycle!: MessageSubmissionLifecycle;
    const view = setup((_input, callbacks) => {
      lifecycle = callbacks!;
      return pending.promise;
    });
    view.changeState(ChatState.Idle);
    const input = screen.getByTestId('chat-input');
    fireEvent.change(input, { target: { value: 'received message' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    expect(input).toHaveValue('received message');
    await waitFor(() => expect(lifecycle).toBeDefined());
    act(() => lifecycle.onAccepted());
    expect(input).toHaveValue('');
    fireEvent.change(input, { target: { value: 'next draft' } });
    await act(async () => pending.resolve());
    expect(input).toHaveValue('next draft');
  });

  it('keeps the draft when a submission is rejected before any receipt', async () => {
    const view = setup(async (_input, callbacks) => callbacks?.onRejectedBeforeAcceptance());
    view.changeState(ChatState.Idle);
    const input = screen.getByTestId('chat-input');
    fireEvent.change(input, { target: { value: 'unsent message' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    await waitFor(() => expect(input).toHaveValue('unsent message'));
  });

  it('does not offer the submitted draft again while acceptance is pending, but keeps a newer interjection usable', async () => {
    const pending = deferred<void>();
    let lifecycle!: MessageSubmissionLifecycle;
    const submit = vi.fn((_input: UserInput, callbacks?: MessageSubmissionLifecycle) => {
      lifecycle = callbacks!;
      return pending.promise;
    });
    const view = setup(submit);
    view.changeState(ChatState.Idle);
    const input = screen.getByTestId('chat-input');
    fireEvent.change(input, { target: { value: 'submit once' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    await waitFor(() => expect(submit).toHaveBeenCalledOnce());
    view.changeState(ChatState.Thinking);
    expect(input).toHaveValue('submit once');
    expect(screen.getByRole('button', { name: /^Stop$/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Send$/ })).toBeNull();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(new QueuedMessageStorage(localStorage, 'queue-test').read()).toEqual([]);
    expect(submit).toHaveBeenCalledOnce();
    fireEvent.change(input, { target: { value: 'new interjection' } });
    expect(screen.getByRole('button', { name: /^Send$/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Stop$/ })).toBeNull();
    act(() => lifecycle.onAccepted());
    expect(input).toHaveValue('new interjection');
    await act(async () => pending.resolve());
  });

  it('opens goal editing in the side panel without replacing the message draft', async () => {
    const goal = {
      id: 'saved',
      revision: 4,
      phase: 'paused' as const,
      activation: 'disarmed' as const,
      objective: 'Original goal',
      roundsStarted: 1,
      maxGoalRounds: 256,
    };
    vi.mocked(getSessionGoal).mockResolvedValue(goal);
    const opened = vi.fn();
    window.addEventListener(OPEN_GOAL_EDITOR, opened);
    const view = setup(vi.fn());
    view.changeState(ChatState.Idle);
    const textarea = screen.getByTestId('chat-input');
    fireEvent.change(textarea, { target: { value: 'Keep my message' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit goal' }));
    expect(opened).toHaveBeenCalledOnce();
    expect((opened.mock.calls[0][0] as CustomEvent).detail).toEqual({ sessionId: 'queue-test' });
    expect(textarea).toHaveValue('Keep my message');
    expect(screen.queryByRole('button', { name: 'Cancel command input' })).not.toBeInTheDocument();
    window.removeEventListener(OPEN_GOAL_EDITOR, opened);
  });
  it('preserves an unrelated draft when pausing from the compact goal bar', async () => {
    const goal = {
      id: 'saved',
      revision: 4,
      phase: 'active' as const,
      activation: 'armed' as const,
      objective: 'Ship',
      roundsStarted: 1,
      maxGoalRounds: 256,
    };
    vi.mocked(getSessionGoal).mockResolvedValue(goal);
    vi.mocked(pauseSessionGoal).mockResolvedValue({
      ...goal,
      phase: 'paused',
      activation: 'disarmed',
    });
    setup(vi.fn());
    const textarea = screen.getByTestId('chat-input');
    fireEvent.change(textarea, { target: { value: 'Keep this draft' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Pause goal' }));
    await screen.findByText('Goal paused. Use /goal resume to continue.');
    expect(textarea).toHaveValue('Keep this draft');
  });
  it('can pause a resumed goal before its model prompt settles and never queues the command', async () => {
    const goal = {
      id: 'saved',
      revision: 4,
      phase: 'paused' as const,
      activation: 'disarmed' as const,
      objective: 'Ship',
      roundsStarted: 1,
      maxGoalRounds: 20,
    };
    vi.mocked(getSessionGoal).mockResolvedValue(goal);
    vi.mocked(pauseSessionGoal).mockResolvedValue(goal);
    const pending = deferred<void>();
    const submit = vi.fn((_input: UserInput, lifecycle?: MessageSubmissionLifecycle) => {
      lifecycle?.onAccepted();
      return pending.promise;
    });
    const view = setup(submit);
    view.changeState(ChatState.Idle);
    const textarea = screen.getByTestId('chat-input');
    fireEvent.change(textarea, { target: { value: '/goal resume' } });
    fireEvent.keyDown(textarea, { key: 'Enter' });
    await waitFor(() => expect(submit).toHaveBeenCalledOnce());
    expect(textarea).toHaveValue('');
    view.changeState(ChatState.Thinking);
    fireEvent.change(textarea, { target: { value: '/goal pause' } });
    fireEvent.keyDown(textarea, { key: 'Enter' });
    await waitFor(() => expect(pauseSessionGoal).toHaveBeenCalledWith('queue-test', goal));
    expect(screen.queryByText('Message Queue')).toBeNull();
    await act(async () => pending.resolve());
  });

  it('preserves a failed control command and ignores Enter while composing Chinese text', async () => {
    vi.mocked(getSessionGoal).mockRejectedValue(new Error('offline'));
    const submit = vi.fn();
    setup(submit);
    const textarea = screen.getByTestId('chat-input');
    fireEvent.change(textarea, { target: { value: '/goal pause' } });
    fireEvent.keyDown(textarea, { key: 'Enter', isComposing: true });
    expect(submit).not.toHaveBeenCalled();
    fireEvent.keyDown(textarea, { key: 'Enter' });
    await screen.findByText(/The command did not complete/);
    expect(textarea).toHaveValue('/goal pause');
  });

  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => {
    updateDesktopOwnership({ paused: false, revision: null, generation: '', owner: null, queue: [] });
    selection.item = null;
    vi.mocked(getSessionExtensions).mockReset().mockResolvedValue([]);
    vi.mocked(addSessionExtension).mockReset().mockResolvedValue(undefined);
    vi.mocked(getSessionGoal).mockResolvedValue(null);
    window.localStorage.clear();
    window.sessionStorage.clear();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      }
    );
  });

  it.each(['skill', 'external', 'builtin'] as const)(
    'uses a slash %s in the composer without navigating or sending',
    async (kind) => {
      selection.item = {
        id: kind + ':test',
        kind,
        source: kind === 'skill' ? 'source' : 'extension',
        name: 'test-tool',
        description: '',
        status: 'ready',
        actions: ['inspect'],
        ...(kind === 'skill'
          ? {}
          : {
              extensionSource: {
                type: 'builtin',
                name: 'test-tool',
                description: '',
                enabled: false,
              } as const,
            }),
      };
      const setView = vi.fn();
      const submit = vi.fn();
      render(
        <ChatInput
          sessionId="slash-test"
          handleSubmit={submit}
          setView={setView}
          chatState={ChatState.Idle}
        />,
        { wrapper: IntlTestWrapper }
      );
      const input = screen.getByRole('textbox');
      await userEvent.type(input, '/');
      await userEvent.click(await screen.findByText('Select toolbox item'));
      if (kind === 'skill') {
        const chip = await screen.findByText('test-tool');
        expect(chip.closest('[data-mention]')).toHaveAttribute('data-mention', 'Use the test-tool skill to:');
      } else await waitFor(() => expect(input).toHaveValue('Use test-tool to: '));
      expect(setView).not.toHaveBeenCalled();
      expect(submit).not.toHaveBeenCalled();
      expect(addSessionExtension).toHaveBeenCalledTimes(kind === 'skill' ? 0 : 1);
    }
  );

  it('preserves the slash draft when the selected MCP fails to connect', async () => {
    selection.item = {
      id: 'external:test',
      kind: 'external',
      source: 'extension',
      name: 'test-tool',
      description: '',
      status: 'configured',
      actions: ['configure'],
      extensionSource: { type: 'builtin', name: 'test-tool', description: '', enabled: true },
    };
    vi.mocked(addSessionExtension).mockRejectedValue(new Error('connection failed'));
    const setView = vi.fn();
    render(
      <ChatInput
        sessionId="slash-failure"
        handleSubmit={vi.fn()}
        setView={setView}
        chatState={ChatState.Idle}
      />,
      { wrapper: IntlTestWrapper }
    );
    const input = screen.getByRole('textbox');
    await userEvent.type(input, '/');
    await userEvent.click(await screen.findByText('Select toolbox item'));
    await screen.findByText(
      'The tool could not be loaded. Your draft is preserved; check its configuration and try again.'
    );
    expect(input).toHaveValue('/');
    expect(setView).not.toHaveBeenCalled();
  });

  it('keeps file attachment reachable when the workspace panel narrows the composer', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private callback: (entries: { contentRect: { width: number } }[]) => void) {}
        observe() {
          this.callback([{ contentRect: { width: 360 } }]);
        }
        disconnect() {}
        unobserve() {}
      }
    );
    render(
      <ChatInput
        sessionId="narrow-composer"
        handleSubmit={vi.fn()}
        onStop={vi.fn()}
        setView={vi.fn()}
        chatState={ChatState.Thinking}
        modelToolbarSlot={<button>Approval mode</button>}
      />,
      { wrapper: IntlTestWrapper }
    );
    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: 'unsent draft' } });
    expect(screen.getByRole('button', { name: 'Add attachments or features' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Approval mode' })).toBeVisible();
    expect(screen.getByRole('button', { name: /^Send$/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Stop$/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Model selector' })).toBeVisible();
  });
});

describe('server owned queue controls', () => {
  it('keeps the queue editor open when the server refuses the edit', async () => {
    const edit = vi.fn(async () => false);
    render(<MessageQueue queuedMessages={[{id:'a',content:'original',images:[],timestamp:1}]} onRemoveMessage={vi.fn()} onClearQueue={vi.fn()} onEditMessage={edit} />, {wrapper:IntlTestWrapper});
    fireEvent.click(screen.getByRole('button',{name:'Edit message'}));
    fireEvent.change(screen.getByRole('textbox'),{target:{value:'revised'}});
    fireEvent.click(screen.getByRole('button',{name:'Save'}));
    await waitFor(()=>expect(edit).toHaveBeenCalledWith('a','revised'));
    expect(screen.getByRole('textbox')).toHaveValue('revised');
  });
  it('blocks edit delete clear and duplicate switching while a selected batch is in flight', () => {
    render(<MessageQueue hasActiveRun queuedMessages={[{id:'a',content:'original',images:[],timestamp:1}]} sendingMessageIds={new Set(['a'])} onRemoveMessage={vi.fn()} onClearQueue={vi.fn()} onSendNow={vi.fn()} onSteerMessage={vi.fn()} onEditMessage={vi.fn()} />, {wrapper:IntlTestWrapper});
    expect(screen.queryByRole('button',{name:'Clear All'})).toBeNull();
    expect(screen.queryByRole('button',{name:'Remove this message from queue'})).toBeNull();
    expect(screen.queryByRole('button',{name:'Edit message'})).toBeNull();
    expect(screen.queryByRole('button',{name:'Send sooner'})).toBeNull();
  });
});


it('accepts a new draft while the consumed queue snapshot is still catching up', async () => {
  localStorage.clear();
  const snapshot = {version:1 as const,revision:1,paused:false,activeRunId:null,selection:null,items:[{id:'old',content:'previous',images:[],timestamp:1,desktopGeneration:'',state:'dispatching' as const}]};
  vi.mocked(inputQueueRequest).mockResolvedValue(snapshot);
  const submit=vi.fn();const view=setup(submit);
  await screen.findByText('previous');view.changeState(ChatState.Idle);
  const input=screen.getByTestId('chat-input');fireEvent.change(input,{target:{value:'next instruction'}});fireEvent.keyDown(input,{key:'Enter'});
  await waitFor(()=>expect(inputQueueRequest).toHaveBeenCalledWith('queue-test',expect.objectContaining({action:'enqueue',items:[expect.objectContaining({content:'next instruction'})]})));
  await waitFor(()=>expect(input).toHaveValue(''));expect(submit).not.toHaveBeenCalled();
});

it.each(['queue', 'steer'] as const)('preserves ten Enter boundaries in %s mode before the first acknowledgement', async mode => {
 localStorage.clear(); followUpChoice.mode = mode;
 const snap = {version:1 as const,revision:0,paused:false,activeRunId:'old',steering:true,selection:null,items:[]};
 const first = deferred<typeof snap>(); let writes = 0;
 vi.mocked(inputQueueRequest).mockClear().mockImplementation(async (_id, command) => command.action === 'get' ? snap : ++writes === 1 ? first.promise : {...snap, revision:writes});
 const submit = vi.fn(); setup(submit);
 await waitFor(() => expect(inputQueueRequest).toHaveBeenCalled());
 await act(async () => {});
 const input = screen.getByTestId('chat-input');
 for (let index = 0; index < 10; index++) {
   fireEvent.change(input, {target:{value:'1'}}); fireEvent.keyDown(input, {key:'Enter'});
   expect(input).toHaveValue('');
 }
 expect(writes).toBe(1);
 if (mode === 'queue') expect(document.querySelectorAll('[data-queue-row]')).toHaveLength(10);
 else expect(document.querySelectorAll('[data-queue-row]')).toHaveLength(0);
 await act(async () => { first.resolve({...snap, revision:1}); });
 await waitFor(() => expect(vi.mocked(inputQueueRequest).mock.calls.filter(([, command]) => command.action === 'enqueue')).toHaveLength(10));
 const sent = vi.mocked(inputQueueRequest).mock.calls.filter(([, command]) => command.action === 'enqueue');
 expect(sent.map(([, command]) => (command.items as {content:string}[])[0].content)).toEqual(Array(10).fill('1'));
 expect(new Set(sent.map(([, command]) => (command.items as {id:string}[])[0].id)).size).toBe(10);
 expect(submit).not.toHaveBeenCalled();
});

it('shows the content and count of recovered local inputs without submitting them', async () => {
 localStorage.clear(); sessionStorage.setItem('codebuddy-queue-window','recovery-ui');
 localStorage.setItem('codebuddy-queue-command:v2:recovery-ui:queue-test', JSON.stringify({version:2,commands:[
   {action:'enqueue',commandId:'restore-a',revision:0,items:[{id:'a',content:'first local correction',images:[]}]},
   {action:'enqueue',commandId:'restore-b',revision:0,items:[{id:'b',content:'second local correction',images:[{data:'aGVsbG8=',mimeType:'image/png'}]}]},
 ]}));
 vi.mocked(inputQueueRequest).mockClear().mockResolvedValue({version:1,revision:0,paused:false,activeRunId:null,selection:null,items:[]});
 setup(vi.fn());
 await screen.findByText('first local correction');
 expect(screen.getByText('first local correction')).toBeVisible();
 expect(screen.getByText('second local correction')).toBeVisible();
 expect(screen.getByText('· Attachments: 1')).toBeVisible();
 expect(vi.mocked(inputQueueRequest).mock.calls.every(([, command]) => command.action==='get')).toBe(true);
});

it('keeps a queued tail visible behind an unacknowledged guide', async () => {
 localStorage.clear(); followUpChoice.mode='steer';
 const snap={version:1 as const,revision:0,paused:false,activeRunId:'old',steering:true,selection:null,items:[]};
 const first=deferred<typeof snap>();
 vi.mocked(inputQueueRequest).mockClear().mockImplementation(async (_id, command) => command.action==='get' ? snap : first.promise);
 setup(vi.fn()); await waitFor(() => expect(inputQueueRequest).toHaveBeenCalled()); await act(async () => {});
 const input=screen.getByTestId('chat-input');
 fireEvent.change(input,{target:{value:'guide first'}}); fireEvent.keyDown(input,{key:'Enter'});
 expect(document.querySelectorAll('[data-queue-row]')).toHaveLength(0);
 fireEvent.change(input,{target:{value:'queued correction'}}); fireEvent.keyDown(input,{key:'Enter',ctrlKey:true});
 expect(document.querySelectorAll('[data-queue-row]')).toHaveLength(1);
 expect(screen.getByText('queued correction')).toBeVisible(); expect(input).toHaveValue('');
 await act(async () => { first.resolve({...snap,revision:1}); });
});

it('clears staged queued input immediately and never clears newer text on delayed acknowledgement', async()=>{
 localStorage.clear();
 vi.mocked(inputQueueRequest).mockClear();
 const snap={version:1 as const,revision:0,paused:false,activeRunId:'old',selection:null,items:[]};
 let release!:(value:typeof snap)=>void;
 vi.mocked(inputQueueRequest).mockImplementation(async(_id,c)=>c.action==='get'?snap:new Promise(resolve=>{release=resolve;}));
 const view=setup(vi.fn());view.changeState(ChatState.Streaming);
 const input=screen.getByTestId('chat-input');
 await waitFor(()=>expect(inputQueueRequest).toHaveBeenCalled());
 await act(async()=>{});
 fireEvent.change(input,{target:{value:'first queued'}});fireEvent.keyDown(input,{key:'Enter'});
 await waitFor(()=>expect(release).toBeDefined());
 expect(input).toHaveValue('');
 fireEvent.change(input,{target:{value:'next draft'}});
 expect(vi.mocked(inputQueueRequest).mock.calls.filter(([,c])=>c.action==='enqueue')).toHaveLength(1);
 expect(input).toHaveValue('next draft');
 await act(async()=>{release({...snap,revision:1});});
 expect(input).toHaveValue('next draft');
});

it('keeps the list expanded across async edit admission and focuses only the queue editor',async()=>{
 const items=Array.from({length:6},(_,i)=>({id:`layout-${i}`,content:`layout text ${i}`,images:[],timestamp:i}));
 let resolve!:(ok:boolean)=>void;
 const begin=vi.fn(()=>new Promise<boolean>(r=>{resolve=r;}));
 const props={queuedMessages:items,onRemoveMessage:vi.fn(),onClearQueue:vi.fn(),onEditMessage:vi.fn(async()=>true),onBeginEdit:begin};
 const view=render(<MessageQueue {...props}/>,{wrapper:IntlTestWrapper});
 fireEvent.click(screen.getAllByRole('button',{name:'Edit message'})[5]);
 view.rerender(<MessageQueue {...props} isPaused/>);
 expect(screen.getByText('layout text 0')).toBeVisible();
 await act(async()=>{resolve(true);});
 const editor=screen.getByRole('textbox',{name:'Edit message'});
 expect(editor).toHaveFocus();expect(editor).toHaveValue('layout text 5');
 expect(editor.closest('[data-queue-row]')?.querySelector('[aria-label="Remove this message from queue"]')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Cancel'}));
 expect(screen.getAllByRole('button',{name:'Edit message'})[5]).toHaveFocus();
 expect(props.onEditMessage).not.toHaveBeenCalled();
});


it('shows an explicit recovery action for a paused queue and locks it while editing', async () => {
 const resume=vi.fn();
 render(<MessageQueue isPaused onResume={resume} onRemoveMessage={vi.fn()} onEditMessage={vi.fn()}
   queuedMessages={[{id:'paused',content:'Saved request',images:[],timestamp:1}]} />, {wrapper:IntlTestWrapper});
 expect(screen.getByRole('status')).toHaveTextContent('Queue paused');
 fireEvent.click(screen.getByRole('button',{name:'Edit message'}));
 expect(screen.getByRole('button',{name:'Resume queue'})).toBeDisabled();
 fireEvent.click(screen.getByRole('button',{name:'Cancel'}));
 fireEvent.click(screen.getByRole('button',{name:'Resume queue'}));
 expect(resume).toHaveBeenCalledOnce();
});

it('resumes a paused durable queue without reordering or interrupting its active task', async () => {
 const items=[{id:'paused',content:'Paused request',timestamp:1,desktopGeneration:'',images:[],state:'pending' as const}];
 vi.mocked(inputQueueRequest).mockClear().mockImplementation(async()=>({version:1,revision:1,paused:true,activeRunId:'active',selection:null,items}));
 const view=setup(vi.fn());
 fireEvent.click(await screen.findByRole('button',{name:'Resume queue'}));
 await waitFor(()=>expect(vi.mocked(inputQueueRequest).mock.calls.filter(([,command])=>command.action==='resume')).toHaveLength(1));
 expect(vi.mocked(inputQueueRequest).mock.calls.filter(([,command])=>command.action!=='get').map(([,command])=>command.action)).toEqual(['resume']);
 expect(view.onStop).not.toHaveBeenCalled();
});

it.each([false,true])('keeps priority actions per message with activeRun=%s', active => {
 const send=vi.fn(),all=vi.fn();
 const messages=[{id:'a',content:'First request',images:[],timestamp:1},{id:'b',content:'Second request',images:[],timestamp:2}];
 render(<MessageQueue queuedMessages={messages} hasActiveRun={active} onRemoveMessage={vi.fn()} onSteerMessage={send} onSendNow={all}/>,{wrapper:IntlTestWrapper});
 fireEvent.click(screen.getAllByRole('button',{name:'Send sooner'})[1]);
 expect(send).toHaveBeenCalledExactlyOnceWith('b');expect(all).not.toHaveBeenCalled();
});

it('prioritizes the selected idle row while preserving the other queued order', async () => {
 localStorage.clear();
 const items=['a','b','c'].map(id=>({id,content:'Queued '+id,timestamp:1,desktopGeneration:'',images:[],state:'pending' as const}));
 let revision=0;
 vi.mocked(inputQueueRequest).mockClear().mockImplementation(async (_id,command)=>({version:1,revision:command.action==='get'?revision:++revision,paused:true,activeRunId:null,selection:null,items}));
 const view=setup(vi.fn());view.changeState(ChatState.Idle);
 await screen.findByText('Queued b');
 fireEvent.click(screen.getAllByRole('button',{name:'Send sooner'})[1]);
 await waitFor(()=>expect(vi.mocked(inputQueueRequest).mock.calls.filter(([,command])=>command.action==='resume')).toHaveLength(1));
 const operations=vi.mocked(inputQueueRequest).mock.calls.filter(([,command])=>command.action!=='get').map(([,command])=>command);
 expect(operations.map(command=>command.action)).toEqual(['reorder','resume']);
 expect(operations[0].ids).toEqual(['b','a','c']);expect(view.onStop).not.toHaveBeenCalled();
});

it('can resume an idle pending row while another message is already owned by native inbox', async () => {
 localStorage.clear();
 const items=[
   {id:'owned',content:'Native owned',timestamp:1,desktopGeneration:'',images:[],state:'admitted' as const,deliveryTarget:'next-step' as const,targetRunId:'old'},
   {id:'pending',content:'Pending request',timestamp:2,desktopGeneration:'',images:[],state:'pending' as const},
 ];
 vi.mocked(inputQueueRequest).mockClear().mockResolvedValue({version:1,revision:1,paused:true,activeRunId:null,selection:null,items});
 const view=setup(vi.fn());view.changeState(ChatState.Idle);await screen.findByText('Pending request');
 const buttons=screen.getAllByRole('button',{name:'Send sooner'});
 expect(buttons).toHaveLength(1);expect(buttons[0]).toBeEnabled();fireEvent.click(buttons[0]);
 await waitFor(()=>expect(inputQueueRequest).toHaveBeenCalledWith('queue-test',expect.objectContaining({action:'resume'})));
 expect(view.onStop).not.toHaveBeenCalled();
});

describe('follow-up mode routing', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
    vi.mocked(inputQueueRequest).mockReset().mockResolvedValue({ version: 1, revision: 0, paused: false,
      activeRunId: 'running', steering: true, selection: null, items: [] });
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each(['queue', 'steer'] as const)('retains a loading image when Enter is pressed in %s mode', async mode => {
    followUpChoice.mode = mode;
    const compressed = deferred<string>();
    const normalize = vi.spyOn(conversion, 'compressImageDataUrl').mockReturnValue(compressed.promise);
    setup(vi.fn());
    try {
      await waitFor(() => expect(inputQueueRequest).toHaveBeenCalledWith('queue-test', expect.objectContaining({ action: 'get' })));
      act(() => window.dispatchEvent(new CustomEvent(ATTACH_WORKSPACE_IMAGE, { detail: {
        sessionId: 'queue-test', name: 'sample.png', dataUrl: 'data:image/png;base64,aGVsbG8=',
      } })));
      await waitFor(() => expect(normalize).toHaveBeenCalled());
      const input = screen.getByTestId('chat-input');
      fireEvent.change(input, { target: { value: '看看这张图片' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      await act(async () => {});
      expect(vi.mocked(inputQueueRequest).mock.calls.filter(([, command]) => command.action === 'enqueue')).toHaveLength(0);
      expect(input).toHaveValue('看看这张图片');
      await act(async () => compressed.resolve('data:image/png;base64,aGVsbG8='));
      fireEvent.keyDown(input, { key: 'Enter' });
      await waitFor(() => expect(vi.mocked(inputQueueRequest).mock.calls.filter(([, command]) => command.action === 'enqueue')).toHaveLength(1));
      const command = vi.mocked(inputQueueRequest).mock.calls.find(([, command]) => command.action === 'enqueue')![1];
      expect(command.items).toEqual([expect.objectContaining({ content: '看看这张图片', images: [{ data: 'aGVsbG8=', mimeType: 'image/png' }] })]);
    } finally { compressed.resolve('data:image/png;base64,aGVsbG8='); normalize.mockRestore(); }
  });

  it('retains a loading file until it can be included in the queued input', async () => {
    const file = { id: 'loading-doc', name: 'notes.txt', path: 'C:/fixture/notes.txt', type: 'text/plain', isImage: false, isVideo: false };
    const props = { sessionId: 'loading-file', chatState: ChatState.Thinking, handleSubmit: vi.fn(), setView: vi.fn() };
    const view = render(<ChatInput {...props} droppedFiles={[{ ...file, isLoading: true }]} />, { wrapper: IntlTestWrapper });
    await waitFor(() => expect(inputQueueRequest).toHaveBeenCalledWith('loading-file', expect.objectContaining({ action: 'get' })));
    const input = screen.getByTestId('chat-input');
    fireEvent.change(input, { target: { value: '看看这个文件' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await act(async () => {});
    expect(vi.mocked(inputQueueRequest).mock.calls.filter(([, command]) => command.action === 'enqueue')).toHaveLength(0);
    expect(input).toHaveValue('看看这个文件');
    view.rerender(<ChatInput {...props} droppedFiles={[file]} />);
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(vi.mocked(inputQueueRequest).mock.calls.filter(([, command]) => command.action === 'enqueue')).toHaveLength(1));
    const command = vi.mocked(inputQueueRequest).mock.calls.find(([, command]) => command.action === 'enqueue')![1];
    expect(command.items).toEqual([expect.objectContaining({ content: '看看这个文件 C:/fixture/notes.txt' })]);
  });

  it.each(['queue','steer'] as const)('keeps image and file attachments with the original %s input', async mode => {
    followUpChoice.mode=mode;
    const normalize=vi.spyOn(conversion,'compressImageDataUrl').mockResolvedValue('data:image/png;base64,aGVsbG8=');
    const submit=vi.fn();
    const view=render(<ChatInput sessionId="attachment-route" chatState={ChatState.Thinking} handleSubmit={submit} setView={vi.fn()}
      droppedFiles={[{id:'doc',name:'notes.txt',path:'C:/fixture/notes.txt',type:'text/plain',isImage:false,isVideo:false}]} />,{wrapper:IntlTestWrapper});
    try {
      await waitFor(()=>expect(inputQueueRequest).toHaveBeenCalledWith('attachment-route',expect.objectContaining({action:'get'})));
      act(()=>window.dispatchEvent(new CustomEvent(ATTACH_WORKSPACE_IMAGE,{detail:{sessionId:'attachment-route',name:'sample.png',dataUrl:'data:image/png;base64,aGVsbG8='}})));
      await waitFor(()=>expect(normalize).toHaveBeenCalled()); await act(async()=>{});
      const input=screen.getByTestId('chat-input');fireEvent.change(input,{target:{value:'看看这两个附件'}});fireEvent.keyDown(input,{key:'Enter'});
      await waitFor(()=>expect(vi.mocked(inputQueueRequest).mock.calls.some(([id,command])=>id==='attachment-route'&&command.action==='enqueue')).toBe(true));
      const command=vi.mocked(inputQueueRequest).mock.calls.find(([id,command])=>id==='attachment-route'&&command.action==='enqueue')![1];
      const row=(command.items as Array<{content:string;images:unknown[];mode?:string}>)[0];
      expect(row.content).toBe('看看这两个附件 C:/fixture/notes.txt');
      expect(row.images).toEqual([{data:'aGVsbG8=',mimeType:'image/png'}]);expect(row.mode==='steer').toBe(mode==='steer');
      expect(submit).not.toHaveBeenCalled();
    } finally {view.unmount();normalize.mockRestore();}
  });

  it('prioritizes an attached message by its original ID and projects the same image into its bubble', async () => {
    const image={data:'aGVsbG8=',mimeType:'image/png'};
    vi.mocked(inputQueueRequest).mockResolvedValue({version:1,revision:1,paused:false,activeRunId:'running',steering:true,selection:null,
      items:[{id:'attached-original',content:'Check this C:/fixture/notes.txt',images:[image],timestamp:1,desktopGeneration:'',state:'pending'}]});
    const bubble=vi.spyOn(acpChatSessionActions,'addPendingLocalSteerMessage');
    const view=setup(vi.fn());
    try {
      fireEvent.click(await screen.findByRole('button',{name:'Send sooner'}));
      await waitFor(()=>expect(inputQueueRequest).toHaveBeenCalledWith('queue-test',expect.objectContaining({action:'next-step',ids:['attached-original']})));
      expect(bubble).toHaveBeenCalledWith('queue-test',expect.objectContaining({id:'attached-original',content:[
        {type:'text',text:'Check this C:/fixture/notes.txt'},{type:'image',...image},
      ]}));expect(view.onStop).not.toHaveBeenCalled();
    } finally {view.unmount();bubble.mockRestore();acpChatSessionActions.deleteSnapshot('queue-test');}
  });

  it('moves an ordinary queued identity to native next step without invoking Stop or changing guide mode', async () => {
    const snapshot = { version: 1 as const, revision: 1, paused: false, activeRunId: 'running', steering: true,
      selection: null, items: [{ id: 'native-queued', content: '1', timestamp: 1, desktopGeneration: '', images: [], state: 'pending' as const }] };
    vi.mocked(inputQueueRequest).mockResolvedValue(snapshot);
    const view = setup(vi.fn());
    fireEvent.click(await screen.findByRole('button', { name: 'Send sooner' }));
    await waitFor(() => expect(inputQueueRequest).toHaveBeenCalledWith('queue-test', expect.objectContaining({
      action: 'next-step', ids: ['native-queued'], expectedRunId: 'running',
    })));
    expect(view.onStop).not.toHaveBeenCalled();
    expect(vi.mocked(inputQueueRequest).mock.calls.some(([, command]) => command.action === 'send')).toBe(false);
    acpChatSessionActions.deleteSnapshot('queue-test');
  });

  it('does not offer a false resume or an uncertain-delivery recovery for native-owned waiting input', () => {
    render(<MessageQueue hasActiveRun={false} queuedMessages={[{ id: 'native-owned', content: '1', timestamp: 1, images: [],
      delivery: 'submitting', deliveryState: 'admitted', deliveryTarget: 'next-step', admitted: true }]}
      onRemoveMessage={vi.fn()} onClearQueue={vi.fn()} onSendNow={vi.fn()} isPaused />, { wrapper: IntlTestWrapper });
    expect(screen.getByText('Already received by the task; send a new message to continue processing.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Resume queue' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirmed not sent: queue again' })).toBeNull();
  });

  it.each(['pending', 'dispatching', 'admitted'] as const)('keeps an active %s steering receipt out of the queue while retaining ordinary queued messages', async state => {
    vi.mocked(inputQueueRequest).mockResolvedValue({ version: 1, revision: 1, paused: false,
      activeRunId: 'running', steering: true, selection: null, items: [
        { id: 'steer', content: 'Active correction', timestamp: 1, desktopGeneration: '', images: [], mode: 'steer', targetRunId: 'running', state },
        { id: 'queue', content: 'Next turn request', timestamp: 2, desktopGeneration: '', images: [], state: 'pending' },
      ] });
    setup(vi.fn());
    expect(await screen.findByText('Next turn request')).toBeVisible();
    expect(screen.queryByText('Active correction')).toBeNull();
    expect(screen.getByRole('button', { name: 'Send sooner' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Edit message' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Remove this message from queue' })).toBeEnabled();
  });

  it.each([
    ['uncertain', 'running', 'running'],
    ['pending', null, 'running'],
    ['pending', 'replacement', 'running'],
  ] as const)('never renders a guide as an ordinary queue row with state=%s and activeRun=%s', async (state, activeRunId, targetRunId) => {
    vi.mocked(inputQueueRequest).mockResolvedValue({ version: 1, revision: 1, paused: true,
      activeRunId, steering: true, selection: null, items: [
        { id: 'recover', content: 'Recover this correction', timestamp: 1, desktopGeneration: '', images: [], mode: 'steer', targetRunId, state },
      ] });
    setup(vi.fn());
    await waitFor(() => expect(inputQueueRequest).toHaveBeenCalled());
    expect(document.querySelector('[data-queue-row]')).toBeNull();
    expect(screen.queryByText('Recover this correction')).toBeNull();
  });

  it('locks pending queue actions during a conversation edit without hiding the queue', async () => {
    vi.mocked(inputQueueRequest).mockResolvedValue({ version: 1, revision: 1, paused: true,
      activeRunId: null, selection: null, items: [
        { id: 'later', content: 'Next question', timestamp: 1, desktopGeneration: '', images: [], state: 'pending' },
      ] });
    const view = setup(vi.fn(), undefined, false, false, { submissionDisabled: true });
    view.changeState(ChatState.Idle);
    expect(await screen.findByText('Next question')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Edit message' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Resume queue' })).toBeDisabled();
  });

  it('only offers guide recovery after the run ends, without displaying a queue', async () => {
    vi.mocked(inputQueueRequest).mockResolvedValue({ version: 1, revision: 1, paused: true,
      activeRunId: null, steering: true, selection: null, items: [
        { id: 'unknown', content: 'Unknown correction', timestamp: 1, desktopGeneration: '', images: [], mode: 'steer', targetRunId: 'running', state: 'uncertain' },
        { id: 'waiting', content: 'Blocked correction', timestamp: 2, desktopGeneration: '', images: [], mode: 'steer', targetRunId: 'running', state: 'pending' },
      ] });
    setup(vi.fn());
    expect(await screen.findByText('Unknown correction')).toBeVisible();
    expect(document.querySelector('[data-queue-row]')).toBeNull();
    expect(screen.queryByText('Blocked correction')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Check sending status and requeue/ }));
    await waitFor(() => expect(inputQueueRequest).toHaveBeenCalledWith('queue-test', expect.objectContaining({action: 'resolve', id: 'unknown'})));
  });

  it('does not flash the queue saving notice while a steering command is durably staged', async () => {
    followUpChoice.mode = 'steer';
    const ack = deferred<Awaited<ReturnType<typeof inputQueueRequest>>>();
    const snapshot = { version: 1 as const, revision: 1, paused: false, activeRunId: 'running', steering: true, selection: null, items: [] };
    vi.mocked(inputQueueRequest).mockImplementation(async (_id, command) => command.action === 'get' ? snapshot : ack.promise);
    const bubble = vi.spyOn(acpChatSessionActions, 'addPendingLocalSteerMessage');
    const accepted = vi.fn();
    setup(vi.fn(), undefined, false, false, { onSubmissionAccepted: accepted });
    await waitFor(() => expect(inputQueueRequest).toHaveBeenCalled());
    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: 'A new correction' } });
    fireEvent.keyDown(screen.getByTestId('chat-input'), { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('chat-input')).toHaveValue(''));
    expect(screen.queryByText('Saving queued message…')).toBeNull();
    const sent = vi.mocked(inputQueueRequest).mock.calls.find(([, command]) => command.action === 'enqueue')![1];
    const item = (sent.items as Array<{ id: string }>)[0];
    expect(bubble).toHaveBeenCalledWith('queue-test', expect.objectContaining({ id: item.id,
      content: [{ type: 'text', text: 'A new correction' }],
      metadata: expect.objectContaining({ steer: true, pendingDelivery: 'unconfirmed', agentVisible: false }),
    }));
    expect(accepted).toHaveBeenCalledOnce();
    await act(async () => ack.resolve(snapshot));
    bubble.mockRestore();
  });

  it('returns a definitely rejected guide to the composer without a queue or confirmation panel', async () => {
    followUpChoice.mode = 'steer';
    const snapshot = { version: 1 as const, revision: 1, paused: false, activeRunId: 'running', steering: true, selection: null, items: [] };
    vi.mocked(inputQueueRequest).mockImplementation(async (_id, command) => {
      if (command.action === 'enqueue') throw Object.assign(new Error('Run changed'), { code: -32602 });
      if (command.action === 'import') return { ...snapshot, paused: true, activeRunId: null,
        items: (command.items as { id: string; content: string }[]).map(item => ({
          ...item, state: 'pending' as const, desktopGeneration: '', timestamp: 1, images: [],
        })) };
      return snapshot;
    });
    const view = setup(vi.fn());
    await waitFor(() => expect(inputQueueRequest).toHaveBeenCalled());
    const input = screen.getByTestId('chat-input');
    fireEvent.change(input, { target: { value: 'A rejected correction' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(inputQueueRequest).toHaveBeenCalledWith('queue-test', expect.objectContaining({action:'enqueue'})));
    view.changeState(ChatState.Idle);
    await waitFor(() => expect(input).toHaveValue('A rejected correction'));
    expect(screen.queryByText('Run changed')).toBeNull();
    expect(document.querySelector('[data-queue-row]')).toBeNull();
    expect(vi.mocked(inputQueueRequest).mock.calls.map(([, c]) => c.action).filter(a => a !== 'get')).toEqual(['enqueue']);
  });

  it('never queues a guide if the run disappears before the first poll', async () => {
    followUpChoice.mode = 'steer';
    vi.mocked(inputQueueRequest).mockResolvedValue({ version: 1, revision: 0, activeRunId: null,
      steering: true, paused: false, selection: null, items: [] });
    setup(vi.fn());
    await waitFor(() => expect(inputQueueRequest).toHaveBeenCalled());
    const input = screen.getByTestId('chat-input');
    fireEvent.change(input, { target: { value: 'Do not queue' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(vi.mocked(inputQueueRequest).mock.calls.length).toBeGreaterThan(1));
    expect(vi.mocked(inputQueueRequest).mock.calls.every(([, c]) => c.action === 'get')).toBe(true);
    expect(input).toHaveValue('Do not queue');
    expect(document.querySelector('[data-queue-row]')).toBeNull();
  });

  it('preserves newer typing when a previous guide is rejected', async () => {
    followUpChoice.mode = 'steer';
    const ack = deferred<Awaited<ReturnType<typeof inputQueueRequest>>>();
    const snapshot = { version: 1 as const, revision: 1, paused: false, activeRunId: 'running', steering: true, selection: null, items: [] };
    vi.mocked(inputQueueRequest).mockImplementation(async (_id, c) => c.action === 'get' ? snapshot : ack.promise);
    setup(vi.fn());
    await waitFor(() => expect(inputQueueRequest).toHaveBeenCalled());
    const input = screen.getByTestId('chat-input');
    fireEvent.change(input, { target: { value: 'Earlier guide' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.change(input, { target: { value: 'New draft' } });
    await act(async () => ack.reject(Object.assign(new Error('Run changed'), { code: -32602 })));
    expect(input).toHaveValue('New draft');
    expect(screen.queryByText('Run changed')).toBeNull();
    expect(document.querySelector('[data-queue-row]')).toBeNull();
    fireEvent.change(input, { target: { value: '' } });
    await waitFor(() => expect(input).toHaveValue('Earlier guide'));
  });

  it('sends an idle follow-up normally while the queue poll still names the previous run', async () => {
    followUpChoice.mode = 'steer';
    const submit = vi.fn(), view = setup(submit);
    await waitFor(() => expect(inputQueueRequest).toHaveBeenCalledWith('queue-test', expect.objectContaining({ action: 'get' })));
    view.changeState(ChatState.Idle);
    const input = screen.getByTestId('chat-input');
    fireEvent.change(input, { target: { value: 'Next question' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(vi.mocked(inputQueueRequest).mock.calls.some(([, command]) => command.action === 'enqueue')).toBe(false);
  });

  it.each([
    ['steer', false, true], ['steer', true, false], ['queue', false, false], ['queue', true, true],
  ] as const)('uses %s with Ctrl=%s and preserves legacy stopping as a separate action', async (mode, ctrlKey, steering) => {
    followUpChoice.mode = mode;
    const submit = vi.fn(), view = setup(submit);
    await waitFor(() => expect(inputQueueRequest).toHaveBeenCalledWith('queue-test', expect.objectContaining({ action: 'get' })));
    const input = screen.getByTestId('chat-input');
    fireEvent.change(input, { target: { value: 'New correction' } });
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey });
    await waitFor(() => expect(vi.mocked(inputQueueRequest).mock.calls.some(([, command]) => command.action === 'enqueue')).toBe(true));
    const command = vi.mocked(inputQueueRequest).mock.calls.find(([, command]) => command.action === 'enqueue')![1];
    const row = (command.items as Array<{ mode?: string }>)[0];
    expect(row.mode === 'steer').toBe(steering);
    expect(command.expectedRunId).toBe(steering ? 'running' : undefined);
    expect(submit).not.toHaveBeenCalled(); expect(view.onStop).not.toHaveBeenCalled();
  });

  it('keeps the draft intact while the saved sending preference is unknown', async () => {
    followUpChoice.ready = false;
    setup(vi.fn());
    const input = screen.getByTestId('chat-input');
    fireEvent.change(input, { target: { value: 'Keep this correction' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input).toHaveValue('Keep this correction');
    expect(vi.mocked(inputQueueRequest).mock.calls.some(([, command]) => command.action === 'enqueue')).toBe(false);
    expect(screen.getByText('Loading follow-up mode')).toBeVisible();
  });

  it('retains steering input when connected to an older runtime without the capability receipt', async () => {
    followUpChoice.mode = 'steer';
    vi.mocked(inputQueueRequest).mockResolvedValue({ version: 1, revision: 0, paused: false,
      activeRunId: 'old-backend', selection: null, items: [] });
    setup(vi.fn());
    await waitFor(() => expect(inputQueueRequest).toHaveBeenCalled());
    const input = screen.getByTestId('chat-input');
    fireEvent.change(input, { target: { value: 'Keep my correction' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input).toHaveValue('Keep my correction');
    expect(vi.mocked(inputQueueRequest).mock.calls.some(([, command]) => command.action === 'enqueue')).toBe(false);
    expect(screen.getByText(/This runtime does not support steering/)).toBeVisible();
  });
});
