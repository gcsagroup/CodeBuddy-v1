import { act, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalMessageStorage } from '../utils/localMessageStorage';
import { IntlTestWrapper } from '../i18n/test-utils';
import { startCodeProSession } from '../codepro/startCodeProSession';
import { CodeProHub, type CodeProLaunchIntent } from './codepro/CodeProHub';
import { clearNewTaskDraft, hasDraftStorageError, readNewTaskDraft, updateNewTaskDraft } from '../utils/newTaskDraft';

vi.mock('../acp/preferences', () => ({
  readPreferences: vi.fn(async () => ({ revision: 1, values: [{ key: 'gooseMode', value: 'workspace-write', isMutable: true }] })),
  savePreferences: vi.fn(async (values) => ({ revision: 2, values })),
}));

const navigate = vi.fn();
const route = { key: 'new-task', pathname: '/codepro/pair', search: '', hash: '', state: null as CodeProLaunchIntent | null };
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate, useLocation: () => route }));
vi.mock('./ConfigContext', () => ({ useConfig: () => ({ extensionsList: [] }) }));
vi.mock('../hooks/useNavigation', () => ({ useNavigation: () => vi.fn() }));
vi.mock('../codepro/startCodeProSession', () => ({ startCodeProSession: vi.fn() }));
vi.mock('../sessions', () => ({ createSession: vi.fn() }));
const defaults: { currentModel: string | null; currentProvider: string | null } = {
  currentModel: 'model', currentProvider: 'provider',
};
vi.mock('./ModelAndProviderContext', () => ({
  useModelAndProvider: () => ({ ...defaults, getCurrentModelAndProvider: async () => ({}) }),
}));
vi.mock('./alerts', () => ({
  AlertType: { Error: 'error', Warning: 'warning', Info: 'info' },
  useAlerts: () => ({ alerts: [], addAlert: vi.fn(), clearAlerts: vi.fn() }),
}));
vi.mock('../hooks/useAudioRecorder', () => ({ useAudioRecorder: () => ({ isEnabled: false }) }));
vi.mock('./custom-agents/AgentSelector', () => ({ AgentSelector: () => null }));
vi.mock('./settings/models/bottom_bar/ModelsBottomBar', () => ({
  default: ({ openRequest }: { openRequest: number }) => openRequest ? <div>Choose model</div> : null,
}));
vi.mock('./bottom_menu/BottomMenuExtensionSelection', () => ({
  BottomMenuExtensionSelection: () => null,
}));
vi.mock('./bottom_menu/CostTracker', () => ({ CostTracker: () => null }));
vi.mock('./bottom_menu/ContextWindowIndicator', () => ({ ContextWindowIndicator: () => null }));
vi.mock('./MentionPopover', () => ({ default: () => null }));
vi.mock('./ui/Diagnostics', () => ({ DiagnosticsModal: () => null }));

const candidate = {
  requestedPath: 'D:\\existing-files',
  normalizedPath: 'D:\\existing-files',
  normalizedIdentity: 'd:\\existing-files',
  canonicalPath: null,
  source: 'selected' as const,
  state: 'missing' as const,
  isGitRepository: false,
  displayName: 'existing-files',
  suggestedProjectId: 'existing-files-123',
  error: null,
};

describe('CodeProHub real composer setup', () => {
  beforeEach(() => {
    clearNewTaskDraft('codepro');
    clearNewTaskDraft('code');
    vi.clearAllMocks();
    route.key = 'new-task'; route.state = null;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      }
    );
    window.electron.defaultCodeProWorkspacePath = vi
      .fn()
      .mockResolvedValue(candidate.normalizedPath);
    window.electron.directoryChooser = vi
      .fn()
      .mockResolvedValue({ canceled: false, filePaths: [candidate.normalizedPath] });
    window.electron.inspectCodeProWorkspace = vi.fn().mockResolvedValue([candidate]);
    vi.mocked(startCodeProSession).mockResolvedValue({
      session: {
        id: 'started-session',
        name: 'new task',
        message_count: 0,
        created_at: '',
        updated_at: '',
        working_dir: candidate.normalizedPath,
        project_id: candidate.suggestedProjectId,
        extension_data: {},
      },
      projectId: candidate.suggestedProjectId,
      confirmation: {
        workingDir: candidate.normalizedPath,
        normalizedIdentity: candidate.normalizedIdentity,
        created: false,
        displayName: candidate.displayName,
        suggestedProjectId: candidate.suggestedProjectId,
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each(['agent', 'team'] as const)('only adds the %s request when sending, even after a failed start', async creationKind => {
    vi.mocked(window.electron.inspectCodeProWorkspace).mockRejectedValueOnce(new Error('fixture failure'));
    render(<CodeProHub launchIntent={{ draftOnly: true, creationKind }} />, { wrapper: IntlTestWrapper });
    const input = screen.getByTestId('chat-input');
    expect(input).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    await userEvent.click(await screen.findByRole('button', { name: 'Try an example' }));
    const example = (input as HTMLTextAreaElement).value;
    expect(example).toContain(creationKind === 'team' ? 'bookstore' : 'commit');
    expect(startCodeProSession).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByRole('alert');
    expect(input).toHaveValue(example);
    expect(readNewTaskDraft('codepro').text).toBe(example);
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(startCodeProSession).toHaveBeenCalledOnce());
    const msg = vi.mocked(startCodeProSession).mock.calls[0][0].initialMessage.msg;
    expect(msg).toContain(creationKind === 'team' ? 'create a reusable team' : 'create a custom agent');
    expect(msg.split(example)).toHaveLength(2);
  });

  it('retries a failed guided start using the latest edit through the same composer', async () => {
    vi.mocked(window.electron.inspectCodeProWorkspace).mockRejectedValueOnce(new Error('fixture failure'));
    render(<CodeProHub launchIntent={{ draftOnly: true, creationKind: 'team' }} />, { wrapper: IntlTestWrapper });
    await userEvent.click(await screen.findByRole('button', { name: 'Try an example' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByRole('alert');
    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: 'Organize a book fair' } });
    await userEvent.click(screen.getByRole('button', { name: 'Retry workspace setup' }));
    await waitFor(() => expect(startCodeProSession).toHaveBeenCalledOnce());
    const msg = vi.mocked(startCodeProSession).mock.calls[0][0].initialMessage.msg;
    expect(msg).toContain('Organize a book fair');
    expect(msg).not.toContain('bookstore');
    expect(msg.split('create a reusable team')).toHaveLength(2);
  });

  it('keeps untouched examples in their own guide and preserves edited drafts across guides', async () => {
    const open = (creationKind: 'agent' | 'team') =>
      render(<CodeProHub launchIntent={{ draftOnly: true, creationKind }} />, { wrapper: IntlTestWrapper });
    const team = open('team');
    await userEvent.click(await screen.findByRole('button', { name: 'Try an example' }));
    expect((screen.getByTestId('chat-input') as HTMLTextAreaElement).value).toContain('bookstore');
    team.unmount();

    const agent = open('agent');
    const input = screen.getByTestId('chat-input') as HTMLTextAreaElement;
    expect(input).toHaveValue('');
    await userEvent.click(await screen.findByRole('button', { name: 'Try an example' }));
    const original = input.value;
    fireEvent.change(input, { target: { value: original + '!' } });
    fireEvent.change(input, { target: { value: original } });
    agent.unmount();
    open('team');
    expect(screen.getByTestId('chat-input')).toHaveValue(original);
    expect(startCodeProSession).not.toHaveBeenCalled();
  });

  it('keeps a personal draft and attachment across creation guides and sends normally after closing', async () => {
    const text = 'Keep my notes';
    const files = [{ id: 'notes', path: 'D:\\drafts\\notes.txt', name: 'notes.txt', type: 'text/plain', isImage: false, isVideo: false }];
    updateNewTaskDraft('codepro', { text, files });
    for (const creationKind of ['agent', 'team', 'agent'] as const) {
      const view = render(<CodeProHub launchIntent={{ draftOnly: true, creationKind }} />, { wrapper: IntlTestWrapper });
      expect(screen.getByTestId('chat-input')).toHaveValue(text);
      expect(screen.queryByText('Try an example')).toBeNull();
      expect(readNewTaskDraft('codepro').files).toEqual(files);
      view.unmount();
    }
    render(<CodeProHub launchIntent={{ draftOnly: true, creationKind: 'team' }} />, { wrapper: IntlTestWrapper });
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByTestId('chat-input')).toHaveValue(text);
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(startCodeProSession).toHaveBeenCalledOnce());
    const msg = vi.mocked(startCodeProSession).mock.calls[0][0].initialMessage.msg;
    expect(msg).toContain(text);
    expect(msg).toContain('notes.txt');
    expect(msg).not.toContain('create a reusable team');
  });

  it('protects an example appended to a recalled message from subsequent history navigation', () => {
    const history = vi.spyOn(LocalMessageStorage, 'getRecentMessages').mockReturnValue(['Earlier task']);
    try {
      render(<CodeProHub />, { wrapper: IntlTestWrapper });
      const input = screen.getByTestId('chat-input');
      fireEvent.keyDown(input, { key: 'ArrowUp', ctrlKey: true });
      expect(input).toHaveValue('Earlier task');
      fireEvent.click(screen.getByRole('button', { name: 'Make a plan' }));
      fireEvent.keyDown(input, { key: 'ArrowDown', ctrlKey: true });
      expect(input).toHaveValue('Earlier task\nBreak this task into steps and define how to verify each one.');
      expect(startCodeProSession).not.toHaveBeenCalled();
    } finally {
      history.mockRestore();
    }
  });

  it('appends examples to the existing draft without submitting or duplicating a double click', async () => {
    updateNewTaskDraft('codepro', { text: 'Preserve me' });
    render(<CodeProHub />, { wrapper: IntlTestWrapper });
    const input = screen.getByTestId('chat-input');
    await userEvent.dblClick(screen.getByRole('button', { name: 'Review code' }));
    const text = 'Preserve me\nReview the latest changes, flag potential issues and suggest fixes.';
    expect(input).toHaveValue(text);
    expect(input).toHaveFocus();
    await waitFor(() => expect(readNewTaskDraft('codepro').text).toBe(text));
    expect(startCodeProSession).not.toHaveBeenCalled();
  });

  it('restores an unsent prompt and selected project after leaving the new-task page', async () => {
    const prompt = '  中文 draft 🙂\n保留换行和空格  ';
    const view = render(
      <CodeProHub launchIntent={{ draftOnly: true, workingDir: 'D:\\project' }} />,
      { wrapper: IntlTestWrapper }
    );
    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: prompt } });
    view.unmount();
    render(<CodeProHub />, { wrapper: IntlTestWrapper });
    expect(screen.getByTestId('chat-input')).toHaveValue(prompt);
    expect(startCodeProSession).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(window.electron.inspectCodeProWorkspace).toHaveBeenCalledWith({
        prompt: '',
        selectedWorkingDir: 'D:\\project',
      })
    );
  });

  it.each(['', null])('keeps the draft before allocating a task with missing or loading defaults (%s)', async value => {
    defaults.currentProvider = defaults.currentModel = value;
    try {
      render(<CodeProHub />, { wrapper: IntlTestWrapper });
      const input = screen.getByTestId('chat-input');
      fireEvent.change(input, { target: { value: 'draft before setup' } });
      await userEvent.click(screen.getByRole('button', { name: 'Send' }));
      expect(await screen.findByText('Choose model')).toBeVisible();
      expect(input).toHaveValue('draft before setup');
      expect(window.electron.defaultCodeProWorkspacePath).not.toHaveBeenCalled();
      expect(startCodeProSession).not.toHaveBeenCalled();
    } finally {
      defaults.currentModel = 'model';
      defaults.currentProvider = 'provider';
    }
  });

  it('selecting another folder preserves the draft and waits for Send', () => {
    updateNewTaskDraft('codepro', { text: '未发送任务', workingDir: 'D:\\old' });
    render(<CodeProHub launchIntent={{ draftOnly: true, workingDir: 'D:\\new' }} />, {
      wrapper: IntlTestWrapper,
    });
    expect(screen.getByTestId('chat-input')).toHaveValue('未发送任务');
    expect(window.electron.inspectCodeProWorkspace).not.toHaveBeenCalled();
    expect(startCodeProSession).not.toHaveBeenCalled();
  });

  it('clears the draft workspace, keeps its text and allocates a default workspace on Send', async () => {
    updateNewTaskDraft('codepro', { text: 'Keep this draft', workingDir: 'D:/old' });
    const view = render(<CodeProHub />, { wrapper: IntlTestWrapper });
    await userEvent.click(screen.getByRole('button', { name: 'Clear selected workspace' }));
    expect(screen.queryByRole('button', { name: 'Clear selected workspace' })).toBeNull();
    expect(startCodeProSession).not.toHaveBeenCalled();
    view.unmount();
    render(<CodeProHub />, { wrapper: IntlTestWrapper });
    expect(screen.getByTestId('chat-input')).toHaveValue('Keep this draft');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(window.electron.inspectCodeProWorkspace).toHaveBeenCalledWith({
      prompt: '', selectedWorkingDir: candidate.normalizedPath,
    }));
    expect(window.electron.defaultCodeProWorkspacePath).toHaveBeenCalled();
  });

  it('restores attachment previews, persists removal, and retains the remaining attachment on navigation', async () => {
    updateNewTaskDraft('codepro', {
      text: 'with attachments',
      images: [{ id: 'pasted', dataUrl: 'data:image/png;base64,YQ==', isLoading: false }],
      files: [
        {
          id: 'document',
          path: 'D:\\drafts\\notes.txt',
          name: 'notes.txt',
          type: 'text/plain',
          isImage: false,
          isVideo: false,
        },
      ],
    });
    const view = render(<CodeProHub />, { wrapper: IntlTestWrapper });
    expect(screen.getByText('notes.txt')).toBeVisible();
    expect(screen.getByRole('img')).toHaveAttribute('src', 'data:image/png;base64,YQ==');
    await userEvent.click(screen.getByRole('button', { name: /remove image/i }));
    view.unmount();
    render(<CodeProHub />, { wrapper: IntlTestWrapper });
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('notes.txt')).toBeVisible();
    expect(screen.getByTestId('chat-input')).toHaveValue('with attachments');
  });

  it('does not resurrect a draft after an accepted Send', async () => {
    const view = render(<CodeProHub />, { wrapper: IntlTestWrapper });
    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: 'send once' } });
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(screen.getByTestId('chat-input')).toBeDisabled();
    view.unmount();
    render(<CodeProHub />, { wrapper: IntlTestWrapper });
    expect(screen.getByTestId('chat-input')).toHaveValue('');
  });

  it('retains a failed submission across navigation', async () => {
    vi.mocked(window.electron.inspectCodeProWorkspace).mockRejectedValueOnce(
      new Error('fixture failure')
    );
    const view = render(<CodeProHub />, { wrapper: IntlTestWrapper });
    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: 'retry my task' } });
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByRole('alert');
    view.unmount();
    render(<CodeProHub />, { wrapper: IntlTestWrapper });
    expect(screen.getByTestId('chat-input')).toHaveValue('retry my task');
  });

  it('appends an incoming example once and keeps unsent text and attachments without starting a session', () => {
    const images = [{ id: 'example-image', dataUrl: 'data:image/png;base64,YQ==', isLoading: false }];
    const files = [{ id: 'example-file', path: 'D:\\drafts\\notes.txt', name: 'notes.txt', type: 'text/plain', isImage: false, isVideo: false }];
    updateNewTaskDraft('codepro', { text: '已有需求', images, files });
    const launchIntent = { draftOnly: true, noAutoSubmit: true, initialMessage: { msg: '团队示例任务', images: [] } };
    const view = render(<CodeProHub launchIntent={launchIntent} />, { wrapper: IntlTestWrapper });
    expect(screen.getByTestId('chat-input')).toHaveValue('已有需求\n团队示例任务');
    expect(screen.getByText('notes.txt')).toBeVisible();
    expect(screen.getByRole('img')).toHaveAttribute('src', images[0].dataUrl);
    view.rerender(<CodeProHub launchIntent={launchIntent} />);
    expect(screen.getByTestId('chat-input')).toHaveValue('已有需求\n团队示例任务');
    expect(readNewTaskDraft('codepro')).toMatchObject({ text: '已有需求\n团队示例任务', images, files });
    expect(startCodeProSession).not.toHaveBeenCalled();
    expect(window.electron.inspectCodeProWorkspace).not.toHaveBeenCalled();
  });

  it('consumes a delivered route text after staging it, retaining the draft when the destination remounts', async () => {
    const originalPersistence = window.electron.newTaskDraft;
    window.electron.newTaskDraft = vi.fn().mockResolvedValue({});
    try {
    const files = [{ id: 'reload-file', path: 'D:\\drafts\\notes.txt', name: 'notes.txt', type: 'text/plain', isImage: false, isVideo: false }];
    updateNewTaskDraft('codepro', { text: '原有需求', files });
    route.state = { draftOnly: true, noAutoSubmit: true, workingDir: 'D:\\drafts', initialMessage: { msg: '示例只填一次', images: [] } };
    const view = render(<CodeProHub launchIntent={route.state} />, { wrapper: IntlTestWrapper });
    expect(screen.getByTestId('chat-input')).toHaveValue('原有需求\n示例只填一次');
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/codepro/pair', {
      replace: true, state: { ...route.state, initialMessage: { msg: '', images: [] } },
    }));
    const consumed = navigate.mock.calls[navigate.mock.calls.length - 1]![1].state as CodeProLaunchIntent;
    expect(readNewTaskDraft('codepro').text).toBe('原有需求\n示例只填一次');
    view.unmount(); route.key = 'consumed-route'; route.state = consumed;
    const resumed = render(<CodeProHub launchIntent={consumed} />, { wrapper: IntlTestWrapper });
    expect(screen.getByTestId('chat-input')).toHaveValue('原有需求\n示例只填一次');
    expect(screen.getByText('notes.txt')).toBeVisible();
    resumed.unmount();
    render(<CodeProHub launchIntent={consumed} />, { wrapper: IntlTestWrapper });
    expect(screen.getByTestId('chat-input')).toHaveValue('原有需求\n示例只填一次');
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(startCodeProSession).not.toHaveBeenCalled();
    expect(window.electron.inspectCodeProWorkspace).not.toHaveBeenCalled();
    } finally {
      if (originalPersistence) window.electron.newTaskDraft = originalPersistence;
      else delete (window.electron as Partial<typeof window.electron>).newTaskDraft;
    }
  });

  it('keeps the route source after a text save failure and consumes it only after a successful edit retry', async () => {
    const originalPersistence = window.electron.newTaskDraft;
    window.electron.newTaskDraft = vi.fn(request => request.action === 'update' && request.patch.text === '原有需求\n失败后可重试'
      ? Promise.reject(new Error('fixture disk failure')) : Promise.resolve({}));
    try {
      updateNewTaskDraft('codepro', { text: '原有需求' });
      route.state = { draftOnly: true, noAutoSubmit: true, initialMessage: { msg: '失败后可重试', images: [] } };
      render(<CodeProHub launchIntent={route.state} />, { wrapper: IntlTestWrapper });
      const input = screen.getByTestId('chat-input');
      expect(input).toHaveValue('原有需求\n失败后可重试');
      await waitFor(() => expect(hasDraftStorageError()).toBe(true));
      expect(navigate).not.toHaveBeenCalled();
      expect(route.state.initialMessage?.msg).toBe('失败后可重试');
      fireEvent.change(input, { target: { value: '原有需求\n失败后可重试\n用户补充' } });
      await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
      expect(navigate.mock.calls[0][1].state.initialMessage.msg).toBe('');
      expect(input).toHaveValue('原有需求\n失败后可重试\n用户补充');
      expect(hasDraftStorageError()).toBe(false);
      expect(startCodeProSession).not.toHaveBeenCalled();
    } finally {
      if (originalPersistence) window.electron.newTaskDraft = originalPersistence;
      else delete (window.electron as Partial<typeof window.electron>).newTaskDraft;
    }
  });

  it('keeps a selected skill editable without allocating a workspace until Send', async () => {
    const user = userEvent.setup();
    render(
      <CodeProHub
        launchIntent={{
          draftOnly: true,
          initialMessage: { msg: '/comfyui ', images: [] },
          noAutoSubmit: true,
        }}
      />,
      { wrapper: IntlTestWrapper }
    );
    const input = screen.getByTestId('chat-input');
    expect(input).toHaveValue('/comfyui ');
    await user.type(input, '生成一个视频');
    expect(window.electron.defaultCodeProWorkspacePath).not.toHaveBeenCalled();
    expect(window.electron.inspectCodeProWorkspace).not.toHaveBeenCalled();
    expect(startCodeProSession).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(startCodeProSession).toHaveBeenCalledOnce());
    expect(startCodeProSession).toHaveBeenCalledWith(
      expect.objectContaining({ initialMessage: { msg: '/comfyui 生成一个视频', images: [] } })
    );
  });

  it('preserves the draft while inspecting a fresh workspace without queue or stop controls, then starts once', async () => {
    let resolveInspection!: (value: (typeof candidate)[]) => void;
    vi.mocked(window.electron.inspectCodeProWorkspace).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveInspection = resolve;
        })
    );
    const user = userEvent.setup();
    render(<CodeProHub />, { wrapper: IntlTestWrapper });
    const input = screen.getByTestId('chat-input');
    await user.type(input, 'prepare project');
    const send = screen.getByRole('button', { name: 'Send' });
    await user.keyboard('{Enter}');
    await waitFor(() => expect(window.electron.inspectCodeProWorkspace).toHaveBeenCalledOnce());
    expect(input).toHaveValue('');
    expect(input).toHaveAttribute('placeholder', 'Creating chat');
    expect(input).toBeDisabled();
    expect(send).toBeDisabled();
    expect(screen.getByText('Creating chat')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    expect(screen.queryByText('Message Queue')).toBeNull();
    expect(screen.queryByText('Queue Paused')).toBeNull();
    const dropped = createEvent.drop(input, {
      dataTransfer: { files: [new File(['extra'], 'extra.txt')], types: ['Files'] },
    });
    fireEvent(input, dropped);
    expect(dropped.defaultPrevented).toBe(true);
    expect(screen.queryByText('extra.txt')).toBeNull();
    await user.keyboard('{Enter}{Enter}');
    await user.click(send);
    expect(window.electron.inspectCodeProWorkspace).toHaveBeenCalledOnce();
    expect(startCodeProSession).not.toHaveBeenCalled();
    await act(async () => resolveInspection([candidate]));
    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(startCodeProSession).toHaveBeenCalledOnce();
    expect(startCodeProSession).toHaveBeenCalledWith(expect.objectContaining({
      candidate,
      initialMessage: { msg: 'prepare project', images: [] },
      allExtensions: [],
      workspaceOrigin: 'default',
    }));
    expect(input).toHaveValue('');
    expect(screen.queryByText('Queue Paused')).toBeNull();
  });

  it('blocks repeated submission during asynchronous inspection without creating a queue', async () => {
    let resolveInspection!: (value: (typeof candidate)[]) => void;
    vi.mocked(window.electron.inspectCodeProWorkspace).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveInspection = resolve;
        })
    );
    render(<CodeProHub />, { wrapper: IntlTestWrapper });
    const input = screen.getByTestId('chat-input');
    fireEvent.change(input, { target: { value: 'one request' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(window.electron.inspectCodeProWorkspace).toHaveBeenCalledOnce());
    expect(input).toBeDisabled();
    await userEvent.keyboard('{Enter}{Enter}');
    expect(window.electron.inspectCodeProWorkspace).toHaveBeenCalledOnce();
    expect(screen.queryByText('Message Queue')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    await act(async () => resolveInspection([candidate]));
    await waitFor(() => expect(startCodeProSession).toHaveBeenCalledOnce());
    expect(navigate).toHaveBeenCalledOnce();
  });

  it('lets the user choose permissions before the first send and uses the confirmed permission for its first send', async () => {
    const user = userEvent.setup();
    render(<CodeProHub />, { wrapper: IntlTestWrapper });
    await user.click(screen.getByRole('button', { name: 'Permissions for all chats' }));
    await user.click(screen.getByRole('radio', { name: /Full access/ }));
    const input = screen.getByTestId('chat-input');
    await user.type(input, '帮我开一个计时员');
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(startCodeProSession).toHaveBeenCalledWith(
        expect.objectContaining({
          initialPermissionPreset: 'danger-full-access',
          initialMessage: { msg: '帮我开一个计时员', images: [] },
        })
      )
    );
  });
});
