import { useState } from 'react';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { IntlTestWrapper } from '../i18n/test-utils';
import { WorkspacePanel, WorkspacePanelContent, WorkspaceSubagentProvider } from './WorkspacePanel';
import type { PanelRequest } from './workspacePanelTypes';
import type { Message } from '../types/message';
import type { MediaJob } from './WorkspaceGeneration';
import { AppEvents } from '../constants/events';
import { readSubagentCatalog } from '../acp/subagentCatalog';
import { readSubagentConversation } from '../acp/subagentConversation';
import { getSessionGoal } from '../acp/goals';
import { OPEN_GOAL_EDITOR } from './goalPanel';

it.each(['codebuddy:open-workspace-file', 'codebuddy:open-conversation-change'])(
  'opens an external source in a read-only right-panel tab through %s',
  async (eventName) => {
    const previous = window.electron.workspacePanel;
    let diskContent = 'const first = 1;\nexport const readonlyReference = true;';
    const ipc = vi.fn(async (request: PanelRequest) =>
      request.action === 'read-reference'
        ? {
            reference: {
              path: 'C:/outside/source.mjs',
              content: diskContent,
            },
          }
        : { entries: [] }
    );
    window.electron.workspacePanel = ipc as typeof previous;
    try {
      render(
        <WorkspacePanelContent
          scope={{ sessionId: `read-reference-test-${eventName}`, root: 'C:/fixture' }}
          messages={fileOperation('external-read', 'read', '../outside/source.mjs')}
          expanded
          width={560}
          onExpandedChange={vi.fn()}
        />,
        { wrapper: IntlTestWrapper }
      );
      fireEvent(
        window,
        new CustomEvent(eventName, {
          detail: {
            sessionId: `read-reference-test-${eventName}`,
            filePath: '../outside/source.mjs',
            line: 2,
            ...(eventName === 'codebuddy:open-conversation-change'
              ? { toolCallId: 'external-read' }
              : {}),
          },
        })
      );
      const preview = await screen.findByRole('region', { name: 'C:/outside/source.mjs' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('tab', { name: 'source.mjs' })).toHaveAttribute(
        'aria-selected',
        'true'
      );
      expect(preview).toHaveTextContent('readonlyReference');
      expect(within(preview).queryByRole('textbox')).toBeNull();
      expect(within(preview).queryByRole('button', { name: /Save|Edit/ })).toBeNull();
      expect(ipc).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'read-reference', path: '../outside/source.mjs' })
      );
      diskContent = 'const first = 2;\nexport const refreshedReference = true;';
      fireEvent(
        window,
        new CustomEvent('codebuddy:open-workspace-file', {
          detail: {
            sessionId: `read-reference-test-${eventName}`,
            filePath: 'C:/outside/source.mjs',
            line: 2,
          },
        })
      );
      expect(screen.getAllByRole('tab', { name: 'source.mjs' })).toHaveLength(1);
      await waitFor(() => expect(preview).toHaveTextContent('refreshedReference'));
      expect(preview).not.toHaveTextContent('readonlyReference');
      expect(within(preview).queryByRole('textbox')).toBeNull();
      expect(preview.querySelector('[data-source-line="2"]')).toHaveClass('wb-code-line-selected');
      let finishRefresh!: (reply: { reference: { path: string; content: string } }) => void;
      ipc.mockImplementationOnce(() => new Promise((resolve) => { finishRefresh = resolve; }));
      fireEvent(window, new CustomEvent('codebuddy:open-workspace-file', {
        detail: { sessionId: `read-reference-test-${eventName}`, filePath: 'C:/outside/source.mjs' },
      }));
      fireEvent.click(screen.getByRole('button', { name: 'Close source.mjs' }));
      await act(async () => finishRefresh({
        reference: { path: 'C:/outside/source.mjs', content: 'late refresh must not reopen' },
      }));
      expect(screen.queryByRole('region', { name: 'C:/outside/source.mjs' })).toBeNull();
    } finally {
      window.electron.workspacePanel = previous;
    }
  }
);
vi.mock('../acp/goals', () => ({ getSessionGoal: vi.fn(), changeSessionGoal: vi.fn() }));
vi.mock('./dshDocumentRenderer', () => ({
  loadDshDocumentRenderer: vi.fn().mockResolvedValue({}),
  DshDocumentRenderer: ({ kind }: { kind: string }) => <div>interactive-{kind}</div>,
}));
const mediaState = vi.hoisted(() => ({ jobs: [] as MediaJob[] }));
it('shows a closable files tab and external-open controls only after entering files', async () => {
  const originalPanel = window.electron.workspacePanel;
  const ipc = vi.fn().mockResolvedValue({ entries: [] });
  window.electron.workspacePanel = ipc;
  const scope = { sessionId: 'file-toolbar-scope', root: 'C:/fixture' };
  try {
    render(
      <WorkspacePanelContent scope={scope} expanded width={560} onExpandedChange={vi.fn()} />,
      { wrapper: IntlTestWrapper }
    );
    expect(screen.queryByRole('tab', { name: 'Files' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open with' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Workspace files.*Browse/ }));
    expect(await screen.findByRole('tab', { name: 'Files' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open in default application' }));
    await waitFor(() =>
      expect(ipc).toHaveBeenCalledWith(
        expect.objectContaining({ scope, action: 'open-target', path: '', choose: false })
      )
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open with' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Open with' }));
    await waitFor(() =>
      expect(ipc).toHaveBeenCalledWith(
        expect.objectContaining({ scope, action: 'open-target', path: '', choose: true })
      )
    );
    fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
    expect(screen.queryByRole('button', { name: 'Open with' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close Files' }));
    expect(screen.queryByRole('tab', { name: 'Files' })).toBeNull();
  } finally {
    window.electron.workspacePanel = originalPanel;
  }
});
vi.mock('./WorkspaceGeneration', async (original) => ({
  ...(await original<typeof import('./WorkspaceGeneration')>()),
  useMediaJobs: () => ({ jobs: mediaState.jobs, disconnected: false }),
}));

it('opens a goal after expanding a collapsed panel rerenders its parent callback', async () => {
  let resolveGoal!: (goal: Awaited<ReturnType<typeof getSessionGoal>>) => void;
  vi.mocked(getSessionGoal).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveGoal = resolve;
      })
  );
  function Host() {
    const [expanded, setExpanded] = useState(false);
    return (
      <WorkspacePanelContent
        scope={{ sessionId: 'collapsed-goal', root: '' }}
        expanded={expanded}
        width={560}
        onExpandedChange={(value) => setExpanded(value)}
      />
    );
  }
  render(<Host />, { wrapper: IntlTestWrapper });
  fireEvent(window, new CustomEvent(OPEN_GOAL_EDITOR, { detail: { sessionId: 'collapsed-goal' } }));
  resolveGoal({
    id: 'goal',
    revision: 1,
    objective: 'Keep the pending editor request',
    phase: 'paused',
    activation: 'disarmed',
    roundsStarted: 0,
    maxGoalRounds: 256,
  });
  expect(await screen.findByRole('textbox', { name: 'Edit goal' })).toHaveValue(
    'Keep the pending editor request'
  );
});

it('opens one goal editor tab and protects its draft when closing is cancelled', async () => {
  vi.mocked(getSessionGoal).mockResolvedValue({
    id: 'goal',
    revision: 1,
    objective: 'Build a calendar',
    phase: 'paused',
    activation: 'disarmed',
    roundsStarted: 0,
    maxGoalRounds: 256,
  });
  render(
    <WorkspacePanelContent
      scope={{ sessionId: 'goal-panel-test', root: '' }}
      expanded
      width={560}
      onExpandedChange={vi.fn()}
    />,
    { wrapper: IntlTestWrapper }
  );
  const open = () =>
    fireEvent(
      window,
      new CustomEvent(OPEN_GOAL_EDITOR, { detail: { sessionId: 'goal-panel-test' } })
    );
  open();
  const input = await screen.findByRole('textbox', { name: 'Edit goal' });
  fireEvent.change(input, { target: { value: 'Keep my revised goal' } });
  open();
  expect(screen.getAllByRole('tab', { name: /Edit goal/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Close Edit goal' }));
  expect(await screen.findByRole('dialog')).toHaveTextContent('Discard unsaved edits');
  fireEvent.click(screen.getByRole('button', { name: 'No' }));
  expect(input).toHaveValue('Keep my revised goal');
});
vi.mock('./WorkspaceSubagent', () => ({
  WorkspaceSubagent: ({ childSessionId }: { childSessionId: string }) => (
    <div>child-conversation:{childSessionId}</div>
  ),
}));
const snapshotMock = vi.hoisted(() => ({
  binding: 'project_container',
  readonlyHistory: false,
  sessionId: 'container',
  root: '/Users/test/Projects',
}));
vi.mock('../acp/chatSessionStore', () => ({
  useAcpChatSessionSnapshot: () => ({
    session: {
      working_dir: snapshotMock.root,
      extension_data: {
        workspaceBinding: snapshotMock.binding,
        readonlyHistory: snapshotMock.readonlyHistory,
      },
    },
  }),
}));
vi.mock('react-router-dom', () => ({
  useSearchParams: () => [new URLSearchParams({ resumeSessionId: snapshotMock.sessionId })],
}));
vi.mock('./WorkspaceTerminal', () => ({
  WorkspaceTerminal: ({ id }: { id: string }) => <div>terminal:{id}</div>,
}));
it('passes resize intent to the layout owner without imposing a second window clamp', () => {
  const onWidthChange = vi.fn(),
    onChatCollapsedChange = vi.fn(),
    onResetWidth = vi.fn();
  const view = render(
    <WorkspacePanelContent
      scope={{ sessionId: 'resize', root: '' }}
      expanded
      width={900}
      onExpandedChange={vi.fn()}
      onWidthChange={onWidthChange}
      onChatCollapsedChange={onChatCollapsedChange}
      onResetWidth={onResetWidth}
    />,
    { wrapper: IntlTestWrapper }
  );
  expect(screen.getByRole('complementary')).toHaveStyle({ width: '900px' });
  const separator = screen.getByRole('separator');
  fireEvent.keyDown(separator, { key: 'ArrowLeft' });
  expect(onWidthChange).toHaveBeenLastCalledWith(932);
  fireEvent.keyDown(separator, { key: 'Home' });
  expect(onResetWidth).toHaveBeenCalledOnce();
  view.rerender(
    <WorkspacePanelContent
      scope={{ sessionId: 'resize', root: '' }}
      expanded
      width={1200}
      chatCollapsed
      onExpandedChange={vi.fn()}
      onWidthChange={onWidthChange}
      onChatCollapsedChange={onChatCollapsedChange}
    />
  );
  fireEvent.keyDown(screen.getByRole('separator'), { key: 'ArrowRight' });
  expect(onChatCollapsedChange).toHaveBeenLastCalledWith(false);
});
vi.mock('./WorkspaceBrowser', () => ({
  WorkspaceBrowser: ({ id }: { id: string }) => <div>browser:{id}</div>,
}));
vi.mock('../components/codepro/GitRepositoryPanel', () => ({
  GitRepositoryPanel: ({
    sessionId,
    workingDirectory,
  }: {
    sessionId: string;
    workingDirectory: string;
  }) => (
    <div data-testid="git-scope">
      {sessionId}:{workingDirectory}
    </div>
  ),
}));
vi.mock('../components/MarkdownContent', () => ({
  default: ({ content }: { content: string }) => <pre>{content}</pre>,
}));
const invoke = vi.fn();
vi.mock('../acp/subagentConversation', async (original) => ({
  ...(await original<typeof import('../acp/subagentConversation')>()),
  readSubagentConversation: vi.fn(async (sessionId: string, childSessionId: string, afterSeq: number) => ({
    sessionId,
    childSessionId,
    throughSeq: afterSeq,
    events: [],
    hasMore: false,
  })),
}));
vi.mock('../acp/subagentCatalog', () => ({
  readSubagentCatalog: vi.fn(async (sessionId: string) => ({
    sessionId,
    ancestorSessionIds: [],
    children: [
      { id: 'catalog-only-child', createdAt: 1000, mode: 'continuable', label: 'Catalog review' },
    ],
  })),
}));
it('browses the native subagent catalog without a writable root or parent tool receipts', async () => {
  snapshotMock.sessionId = 'catalog-history';
  render(
    <WorkspaceSubagentProvider expanded>
      <WorkspacePanel expanded width={560} onExpandedChange={vi.fn()} />
    </WorkspaceSubagentProvider>,
    { wrapper: IntlTestWrapper }
  );
  await screen.findByRole('tab', { name: 'Subagents' });
  await act(async () => {
    fireEvent.click(screen.getByRole('tab', { name: 'Subagents' }));
  });
  const child = await screen.findByRole('button', { name: 'Catalog review' });
  expect(readSubagentConversation).toHaveBeenCalledWith('catalog-history', 'catalog-only-child', -1, []);
  const avatar = child.querySelector('[data-subagent-avatar]')!;
  const colors = (element: typeof avatar) =>
    [...element.classList].filter((name) => /^(bg-|text-|dark:)/.test(name));
  const childColors = colors(avatar);
  expect(avatar).toHaveAttribute('data-subagent-avatar', 'catalog-only-child');
  fireEvent.click(child);
  expect(screen.getByText('child-conversation:catalog-only-child')).toBeVisible();
  const tabAvatar = screen
    .getByRole('tab', { name: 'Catalog review' })
    .querySelector('[data-subagent-avatar]')!;
  expect(tabAvatar).toHaveAttribute('data-subagent-avatar', 'catalog-only-child');
  expect(colors(tabAvatar)).toEqual(childColors);
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-subagent-catalog', { detail: { parentSessionId: 'foreign' } })
  );
  expect(screen.getByText('child-conversation:catalog-only-child')).toBeVisible();
  await act(async () => {
    fireEvent(
      window,
      new CustomEvent('codebuddy:open-subagent-catalog', {
        detail: { parentSessionId: 'catalog-history' },
      })
    );
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Catalog review' }));
  expect(screen.getAllByRole('tab', { name: 'Catalog review' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Close Catalog review' }));
  expect(invoke).not.toHaveBeenCalled();
});
it('reports a readonly catalog error and retries the same session to an empty directory', async () => {
  snapshotMock.sessionId = 'empty-imported-history';
  snapshotMock.readonlyHistory = true;
  vi.mocked(readSubagentCatalog)
    .mockRejectedValueOnce(new Error('History unavailable'))
    .mockResolvedValueOnce({ sessionId: snapshotMock.sessionId, ancestorSessionIds: [], children: [] });
  render(
    <WorkspaceSubagentProvider expanded>
      <WorkspacePanel expanded width={560} onExpandedChange={vi.fn()} />
    </WorkspaceSubagentProvider>,
    { wrapper: IntlTestWrapper }
  );
  await screen.findByRole('tab', { name: 'Subagents' });
  fireEvent.click(screen.getByRole('tab', { name: 'Subagents' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('History unavailable');
  fireEvent.click(screen.getByRole('button', { name: 'Refresh subagents' }));
  await waitFor(() => expect(screen.queryByRole('tab', { name: 'Subagents' })).toBeNull());
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText('Loading subagents…')).toBeNull();
  expect(readSubagentCatalog).toHaveBeenLastCalledWith(snapshotMock.sessionId, []);
  expect(invoke).not.toHaveBeenCalled();
});
it('keeps missing historical targets in one review without creating file tabs', () => {
  const scope = { sessionId: 'readonly-change-history', root: '' };
  render(<WorkspacePanelContent scope={scope} expanded width={560} onExpandedChange={vi.fn()} />, {
    wrapper: IntlTestWrapper,
  });
  expect(screen.queryByRole('tab', {name:'Changes'})).toBeNull();
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-conversation-change', {
      detail: {
        sessionId: 'other',
        turnId: 'first',
        filePath: '/fixture/foreign.py',
      },
    })
  );
  expect(screen.queryByRole('tab', { name: 'foreign.py' })).toBeNull();
  for (const turnId of ['first', 'first', 'second']) {
    fireEvent(
      window,
      new CustomEvent('codebuddy:open-conversation-change', {
        detail: {
          sessionId: scope.sessionId,
          turnId,
          filePath: '/fixture/app.py',
        },
      })
    );
  }
  expect(screen.getByRole('tab', { name: 'Changes' })).toHaveAttribute('aria-selected', 'true');
  expect(
    screen.getByText('This change is no longer present in the conversation records.')
  ).toBeVisible();
  expect(screen.queryByRole('tab', { name: 'app.py' })).toBeNull();
  expect(invoke).not.toHaveBeenCalled();
});
beforeEach(() => {
  globalThis.Element.prototype.scrollIntoView = vi.fn();
  mediaState.jobs = [];
  snapshotMock.binding = 'project_container';
  snapshotMock.readonlyHistory = false;
  snapshotMock.sessionId = 'container';
  snapshotMock.root = '/Users/test/Projects';
  invoke.mockReset();
  Object.assign(window.electron, { workspacePanel: invoke, platform: 'win32' });
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action === 'list')
      return { entries: [{ name: 'note.txt', path: 'note.txt', kind: 'file' }] };
    if (r.action === 'read' || r.action === 'read-reference')
      return { document: { path: 'note.txt', content: 'original', version: 'v1' } };
    if (r.action === 'save')
      return { document: { path: r.path, content: r.content, version: 'v2' } };
    if (r.action === 'terminal-create') return { id: 'pty-1' };
    if (r.action === 'browser-create') return { id: 'web-1' };
    return {};
  });
});
it('closes and reopens generation preview without losing jobs or reopening on progress polls', async () => {
  const job = (id: string): MediaJob => ({
    job_id: id,
    kind: 'image',
    status: 'running',
    created_at: new Date().toISOString(),
    live: { connected: true, step: 1, total: 10 },
  });
  mediaState.jobs = [job('close-a'), job('close-b')];
  const { scope, rerender } = panel();
  expect(await screen.findByRole('tab', { name: 'Generation' })).toHaveAttribute(
    'aria-selected',
    'false'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Close Generation' }));
  expect(screen.queryByRole('tab', { name: 'Generation' })).toBeNull();
  const redraw = () =>
    rerender(
      <WorkspacePanelContent scope={scope} expanded width={560} onExpandedChange={vi.fn()} />
    );
  mediaState.jobs = mediaState.jobs.map((job) => ({ ...job, live: { ...job.live, step: 5 } }));
  redraw();
  expect(screen.queryByRole('tab', { name: 'Generation' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Generation' }));
  expect(screen.getByRole('tab', { name: 'Generation' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getAllByRole('progressbar')).toHaveLength(2);
  expect(mediaState.jobs.every((job) => job.status === 'running')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Close Generation' }));
  mediaState.jobs = [...mediaState.jobs, job('close-c')];
  redraw();
  expect(screen.queryByRole('tab', { name: 'Generation' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Generation' }));
  expect(screen.getAllByRole('progressbar')).toHaveLength(3);
});
function panel(id = globalThis.crypto.randomUUID()) {
  const scope = { sessionId: id, root: 'D:\\fixture' };
  const element = (
    <WorkspacePanelContent key={id} scope={scope} expanded width={560} onExpandedChange={vi.fn()} />
  );
  return { ...render(element, { wrapper: IntlTestWrapper }), scope, element };
}

it('keeps separate file viewports across tab and chat switches and prioritizes a new line link', async () => {
  const first = panel();
  const { sessionId } = first.scope;
  invoke.mockImplementation(async (r: PanelRequest) => r.action === 'read-reference'
    ? { document: { path: r.path, content: 'one\ntwo', version: 'v1' } }
    : {});
  const open = (filePath: string, line?: number) =>
    fireEvent(window, new CustomEvent('codebuddy:open-workspace-file', {
      detail: { sessionId, filePath, line },
    }));
  const preview = () => document.querySelector<HTMLElement>('.wb-file-preview')!;
  open('first.md');
  await screen.findByRole('tab', { name: 'first.md' });
  fireEvent.scroll(preview(), { target: { scrollTop: 340, scrollLeft: 12 } });
  open('second.md');
  await screen.findByRole('tab', { name: 'second.md' });
  expect(preview().scrollTop).toBe(0);
  fireEvent.scroll(preview(), { target: { scrollTop: 810 } });
  first.unmount();
  panel(sessionId);
  expect(preview().scrollTop).toBe(810);
  fireEvent.click(screen.getByRole('tab', { name: 'first.md' }));
  expect(preview().scrollTop).toBe(340);
  expect(preview().scrollLeft).toBe(12);
  open('first.md', 2);
  await waitFor(() => expect(preview().scrollTop).toBe(0));
  expect(preview().querySelector('[data-source-line="2"]')?.scrollIntoView)
    .toHaveBeenCalledWith({ block: 'center' });
  invoke.mockImplementation(async (r: PanelRequest) => r.action === 'read' || r.action === 'read-reference'
    ? { document: { path: r.path, content: 'one\ntwo\nnew', version: 'v2' } } : {});
  open('first.md', 3);
  await waitFor(() => expect(preview().querySelector('[data-source-line="3"]')).not.toBeNull());
  expect(preview().querySelector('[data-source-line="3"]')?.scrollIntoView)
    .toHaveBeenCalledWith({ block: 'center' });
});

it('isolates workbench tabs and drafts on route and workspace changes while keeping the main subtree mounted', async () => {
  const first = globalThis.crypto.randomUUID(),
    second = globalThis.crypto.randomUUID();
  snapshotMock.binding = 'writable_project';
  snapshotMock.sessionId = first;
  snapshotMock.root = 'D:/fixture/first';
  const tree = () => (
    <>
      <input aria-label="Main conversation draft" defaultValue="" />
      <WorkspacePanel expanded width={560} onExpandedChange={vi.fn()} />
    </>
  );
  const view = render(tree(), { wrapper: IntlTestWrapper });
  fireEvent.change(screen.getByLabelText('Main conversation draft'), {
    target: { value: 'Keep the main conversation mounted' },
  });
  const openDraft = async (id: string, draft: string) => {
    fireEvent(
      window,
      new CustomEvent('codebuddy:open-workspace-file', {
        detail: { sessionId: id, filePath: 'note.txt' },
      })
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'File editor' }), {
      target: { value: draft },
    });
  };
  const openChild = (id: string, child: string) =>
    fireEvent(
      window,
      new CustomEvent('codebuddy:open-subagent-conversation', {
        detail: { parentSessionId: id, childSessionId: child, title: child },
      })
    );
  const switchTo = (id: string, root: string) => {
    snapshotMock.sessionId = id;
    snapshotMock.root = root;
    view.rerender(tree());
    expect(screen.getByLabelText('Main conversation draft')).toHaveValue(
      'Keep the main conversation mounted'
    );
  };

  await openDraft(first, 'first chat draft');
  openChild(first, 'first-child');
  expect(screen.getByText('child-conversation:first-child')).toBeVisible();

  switchTo(second, 'D:/fixture/second');
  expect(screen.queryByRole('tab', { name: 'first-child' })).toBeNull();
  expect(screen.queryByRole('tab', { name: /note\.txt/ })).toBeNull();
  expect(screen.queryByText('child-conversation:first-child')).toBeNull();
  await openDraft(second, 'second chat draft');
  openChild(second, 'second-child');

  switchTo(first, 'D:/fixture/first');
  expect(screen.getByText('child-conversation:first-child')).toBeVisible();
  expect(screen.queryByRole('tab', { name: 'second-child' })).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: /note\.txt/ }));
  expect(screen.getByRole('textbox', { name: 'File editor' })).toHaveValue('first chat draft');

  switchTo(first, 'D:/fixture/rebound');
  expect(screen.queryByRole('tab', { name: /note\.txt|first-child/ })).toBeNull();
  openChild(first, 'rebound-child');
  expect(screen.getByText('child-conversation:rebound-child')).toBeVisible();

  switchTo(second, 'D:/fixture/second');
  expect(screen.getByText('child-conversation:second-child')).toBeVisible();
  expect(screen.queryByRole('tab', { name: 'rebound-child' })).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: /note\.txt/ }));
  expect(screen.getByRole('textbox', { name: 'File editor' })).toHaveValue('second chat draft');
});

it('shows an absolute Windows file path without prefixing the workspace again', async () => {
  const filePath = String.raw`D:\fixture\note.txt`;
  invoke.mockResolvedValue({ document: { path: filePath, content: 'original', version: 'v1' } });
  const { scope } = panel();
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-workspace-file', {
      detail: { sessionId: scope.sessionId, filePath },
    })
  );
  expect(await screen.findByText(filePath, { selector: 'span' })).toBeVisible();
  expect(screen.queryByText(`${scope.root}/${filePath}`)).toBeNull();
});

it('invalidates retired child views after a confirmed edit, preserving file drafts and other chats', async () => {
  const { scope } = panel();
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-workspace-file', {
      detail: { sessionId: scope.sessionId, filePath: 'note.txt' },
    })
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'File editor' }), {
    target: { value: 'unsaved user draft' },
  });
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-subagent-conversation', {
      detail: { parentSessionId: scope.sessionId, childSessionId: 'old-child', title: 'Old child' },
    })
  );
  expect(screen.getByText('child-conversation:old-child')).toBeVisible();
  fireEvent(
    window,
    new CustomEvent(AppEvents.SESSION_CONVERSATION_CHANGED, { detail: { sessionId: 'other-chat' } })
  );
  expect(screen.getByText('child-conversation:old-child')).toBeVisible();
  fireEvent(
    window,
    new CustomEvent(AppEvents.SESSION_CONVERSATION_CHANGED, {
      detail: { sessionId: scope.sessionId },
    })
  );
  expect(screen.queryByRole('tab', { name: 'Old child' })).toBeNull();
  expect(await screen.findByRole('button', { name: 'Catalog review' })).toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: 'note.txt ●' }));
  expect(screen.getByRole('textbox', { name: 'File editor' })).toHaveValue('unsaved user draft');
});

it('opens document previews while preserving an edited file tab', async () => {
  const { scope } = panel();
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-workspace-file', {
      detail: { sessionId: scope.sessionId, filePath: 'note.txt' },
    })
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'File editor' }), {
    target: { value: 'unsaved user draft' },
  });
  invoke.mockImplementation(async (r: PanelRequest) =>
    r.action === 'inspect'
      ? { file: { path: r.path, size: 35000, openExternally: true } }
      : r.action === 'document-preview'
        ? {
            documentPreview: {
              kind: 'pdf',
              data: new Uint8Array([1, 2, 3]),
              missingFonts: [],
            },
          }
        : {}
  );
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-workspace-file', {
      detail: { sessionId: 'foreign', filePath: 'ignore.docx' },
    })
  );
  expect(screen.queryByRole('tab', { name: 'ignore.docx' })).toBeNull();
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-workspace-file', {
      detail: { sessionId: scope.sessionId, filePath: 'report.docx' },
    })
  );
  expect(await screen.findByText('interactive-pdf')).toBeVisible();
  fireEvent.click(await screen.findByRole('button', { name: 'Open in default application' }));
  expect(invoke).toHaveBeenCalledWith(
    expect.objectContaining({ scope, action: 'open-target', path: 'report.docx', choose: false })
  );
  fireEvent.click(screen.getByRole('tab', { name: /note.txt/ }));
  expect(screen.getByRole('textbox', { name: 'File editor' })).toHaveValue('unsaved user draft');
});

it('routes a file tab menu action through its current workspace without reopening the file', async () => {
  const menu = vi.fn().mockResolvedValue({ fileAction: 'copy-path' });
  Object.assign(window.electron, { workspaceTabMenu: menu });
  const { scope } = panel();
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-workspace-file', {
      detail: { sessionId: scope.sessionId, filePath: 'note.txt' },
    })
  );
  const tab = await screen.findByRole('tab', { name: 'note.txt' });
  invoke.mockClear();
  fireEvent.contextMenu(tab);
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith({
      scope,
      action: 'copy-path',
      path: 'note.txt',
      reference: true,
    })
  );
  expect(menu).toHaveBeenCalledWith(
    expect.objectContaining({
      scope,
      path: 'note.txt',
      tabs: expect.objectContaining({ others: false, right: false }),
    })
  );
  expect(invoke.mock.calls.some(([r]) => r.action === 'read')).toBe(false);
});

it('stops closing tabs to the right when an unsaved draft is kept, then closes only those tabs after confirmation', async () => {
  const menu = vi.fn().mockResolvedValue({ fileAction: null, tabAction: 'close-right' });
  Object.assign(window.electron, { workspaceTabMenu: menu });
  const { scope } = panel();
  invoke.mockImplementation(async (r) =>
    r.action === 'read' || r.action === 'read-reference'
      ? { document: { path: r.path, content: 'original', version: 'v1' } }
      : {}
  );
  for (const name of ['left.txt', 'draft.txt', 'right.txt']) {
    fireEvent(
      window,
      new CustomEvent('codebuddy:open-workspace-file', {
        detail: { sessionId: scope.sessionId, filePath: name },
      })
    );
    await screen.findByRole('tab', { name });
  }
  fireEvent.click(screen.getByRole('tab', { name: 'draft.txt' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'File editor' }), {
    target: { value: 'keep this draft' },
  });
  fireEvent.contextMenu(screen.getByRole('tab', { name: 'left.txt' }));
  expect(await screen.findByRole('dialog')).toHaveTextContent('Discard unsaved edits');
  fireEvent.click(screen.getByRole('button', { name: 'No' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('tab', { name: 'draft.txt ●' })).toBeVisible();
  expect(screen.getByRole('tab', { name: 'right.txt' })).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'File editor' })).toHaveValue('keep this draft');
  fireEvent.contextMenu(screen.getByRole('tab', { name: 'left.txt' }));
  await screen.findByRole('dialog');
  fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
  await waitFor(() => expect(screen.queryByRole('tab', { name: 'right.txt' })).toBeNull());
  expect(screen.queryByRole('tab', { name: 'draft.txt ●' })).toBeNull();
  expect(screen.getByRole('tab', { name: 'left.txt' })).toBeVisible();
});

it('ignores a tab menu result delivered after the panel unmounts', async () => {
  let reply!: (value: { fileAction: string }) => void;
  Object.assign(window.electron, {
    workspaceTabMenu: vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          reply = resolve;
        })
    ),
  });
  const { scope, unmount } = panel();
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-workspace-file', {
      detail: { sessionId: scope.sessionId, filePath: 'note.txt' },
    })
  );
  fireEvent.contextMenu(await screen.findByRole('tab', { name: 'note.txt' }));
  unmount();
  invoke.mockClear();
  await act(async () => reply({ fileAction: 'copy-path' }));
  expect(invoke).not.toHaveBeenCalled();
});

it('shows the file preview when external editor selection falls back to preview', async () => {
  const { scope } = panel();
  invoke.mockImplementation(async (request: PanelRequest) =>
    request.action === 'open-external'
      ? { fileAction: 'preview' }
      : request.action === 'read-reference'
        ? { reference: { path: 'C:/outside/app.ts', content: 'const previewFallback = true;' } }
        : {}
  );
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-workspace-file', {
      detail: {
        sessionId: scope.sessionId,
        filePath: 'C:/outside/app.ts',
        action: 'open-external',
        line: 1,
      },
    })
  );
  const preview = await screen.findByRole('region', { name: 'C:/outside/app.ts' });
  expect(preview).toHaveTextContent('previewFallback');
  expect(preview.querySelector('[data-source-line="1"]')).toHaveClass('wb-code-line-selected');
  expect(within(preview).queryByRole('textbox')).toBeNull();
});

it('routes file menu actions only through their current workspace and exposes failures', async () => {
  const { scope } = panel();
  invoke.mockClear();
  const action = (sessionId: string, operation: 'reveal' | 'copy-path') =>
    fireEvent(
      window,
      new CustomEvent('codebuddy:open-workspace-file', {
        detail: { sessionId, filePath: 'generated-images/sun.png', action: operation },
      })
    );
  action('other-session', 'reveal');
  expect(invoke).not.toHaveBeenCalled();
  action(scope.sessionId, 'reveal');
  expect(invoke).toHaveBeenCalledWith({
    scope,
    action: 'reveal',
    path: 'generated-images/sun.png',
    reference: true,
  });
  invoke.mockRejectedValueOnce(new Error('File no longer exists'));
  action(scope.sessionId, 'copy-path');
  expect(await screen.findByText(/File no longer exists/)).toBeVisible();
  action(scope.sessionId, 'reveal');
  await waitFor(() => expect(screen.queryByText(/File no longer exists/)).toBeNull());
  expect(screen.queryByRole('tab', { name: 'sun.png' })).toBeNull();
});

it('consumes a native file menu choice once and ignores a late choice after leaving the workspace', async () => {
  const view = panel();
  invoke.mockClear();
  invoke.mockResolvedValueOnce({ fileAction: 'copy-text' });
  const menu = () =>
    fireEvent(
      window,
      new CustomEvent('codebuddy:open-workspace-file', {
        detail: { sessionId: view.scope.sessionId, filePath: 'source.ts', action: 'file-menu' },
      })
    );
  menu();
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith({
      scope: view.scope,
      action: 'copy-text',
      path: 'source.ts',
      reference: true,
    })
  );
  let resolve!: (reply: { fileAction: 'open-external' }) => void;
  invoke.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      })
  );
  menu();
  view.unmount();
  const count = invoke.mock.calls.length;
  resolve({ fileAction: 'open-external' });
  await Promise.resolve();
  expect(invoke).toHaveBeenCalledTimes(count);
});

it.each([undefined, {}])(
  'shows a restart hint for an older main process reply (%j)',
  async (reply) => {
    const view = panel();
    invoke.mockClear();
    invoke.mockResolvedValueOnce(reply);
    fireEvent(
      window,
      new CustomEvent('codebuddy:open-workspace-file', {
        detail: { sessionId: view.scope.sessionId, filePath: 'image.png', action: 'file-menu' },
      })
    );
    expect(
      await screen.findByText('Restart CodeBuddy to load this file-opening feature.')
    ).toBeVisible();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/TypeError/)).toBeNull();
  }
);

it('treats an explicitly dismissed native menu as a no-op', async () => {
  const view = panel();
  invoke.mockClear();
  invoke.mockResolvedValueOnce({ fileAction: null });
  await act(async () => {
    fireEvent(
      window,
      new CustomEvent('codebuddy:open-workspace-file', {
        detail: { sessionId: view.scope.sessionId, filePath: 'image.png', action: 'file-menu' },
      })
    );
  });
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/Restart CodeBuddy|TypeError/)).toBeNull();
});

it('opens a separate image tab while keeping text-file tabs unique and adds an image to its own composer only', async () => {
  const view = panel();
  const attached = vi.fn();
  window.addEventListener('codebuddy:attach-workspace-image', attached);
  invoke.mockImplementation(async (r: PanelRequest) =>
    r.action === 'read' || r.action === 'read-reference'
      ? {
          document: {
            path: r.path,
            content: '',
            version: '',
            media: { kind: 'image', mimeType: 'image/png', url: 'codebuddy-media://preview/test' },
          },
        }
      : r.action === 'attach-image'
        ? { attachment: { name: 'sun.png', dataUrl: 'data:image/png;base64,aGVsbG8=' } }
        : {}
  );
  const open = (action?: 'image-tab' | 'add-to-chat') =>
    fireEvent(
      window,
      new CustomEvent('codebuddy:open-workspace-file', {
        detail: {
          sessionId: view.scope.sessionId,
          filePath: 'sun.png',
          ...(action ? { action } : {}),
        },
      })
    );
  try {
    open();
    await screen.findByRole('tab', { name: 'sun.png' });
    open('image-tab');
    await waitFor(() => expect(screen.getAllByRole('tab', { name: 'sun.png' })).toHaveLength(2));
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    open('add-to-chat');
    await waitFor(() => expect(attached).toHaveBeenCalledOnce());
    expect(attached.mock.lastCall?.[0].detail).toEqual({
      sessionId: view.scope.sessionId,
      name: 'sun.png',
      dataUrl: 'data:image/png;base64,aGVsbG8=',
    });
  } finally {
    window.removeEventListener('codebuddy:attach-workspace-image', attached);
  }
});

it('uses the existing browser owner for a web-link tab and keeps foreign sessions isolated', async () => {
  const view = panel();
  invoke.mockClear();
  invoke.mockImplementation(async (r: PanelRequest) =>
    r.action === 'browser-create'
      ? { id: 'link-browser' }
      : {}
  );
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-workspace-web', {
      detail: { sessionId: 'foreign', url: 'https://example.com/' },
    })
  );
  expect(invoke).not.toHaveBeenCalled();
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-workspace-web', {
      detail: { sessionId: view.scope.sessionId, url: 'https://example.com/' },
    })
  );
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith({
      scope: view.scope,
      action: 'browser-create',
      url: 'https://example.com/',
    })
  );
  expect(await screen.findByRole('tab', { name: 'example.com' })).toBeVisible();
  expect(invoke.mock.calls.some(([r]) => r.action === 'browser-control')).toBe(false);
});
function fileOperation(
  id: string,
  name: string,
  path: string,
  before = 'old\n',
  after = 'new\n'
): Message[] {
  const metadata = { userVisible: true, agentVisible: true };
  return [
    {
      id: `request:${id}`,
      created: 1,
      role: 'assistant',
      metadata,
      content: [
        {
          type: 'toolRequest',
          id,
          metadata: { extensionName: 'harness' },
          toolCall: { status: 'success', value: { name, arguments: { path } } },
        },
      ],
    },
    ...(name === 'read'
      ? []
      : [
          {
            id: `response:${id}`,
            created: 2,
            role: 'user' as const,
            metadata,
            content: [
              {
                type: 'toolResponse' as const,
                id,
                toolResult: {
                  status: 'success',
                  value: { content: [], structuredContent: { path, before, after } },
                },
              },
            ],
          },
        ]),
  ];
}
// Syntax highlighting can split a single displayed line into several tokens.
const diffText = (text: string) => (_: string, element: globalThis.Element | null) =>
  element?.matches('[data-diff-kind] > span:last-child') === true && element.textContent?.trimEnd() === text;

it('loads only expanded files in a large review and restores the reading position after switching tabs', () => {
  const scope = { sessionId: 'many-changes', root: 'D:/fixture' };
  const messages = Array.from({ length: 20 }, (_, i) =>
    fileOperation('edit-' + i, 'edit', i + '.py', 'old\n', 'value-' + i + '\n')).flat();
  render(<WorkspacePanelContent scope={scope} messages={messages} expanded width={560}
    onExpandedChange={vi.fn()} />, { wrapper: IntlTestWrapper });
  const reveal = () => fireEvent(window, new CustomEvent('codebuddy:open-conversation-change', {
    detail: { sessionId: scope.sessionId, turnId: 'unassigned', filePath: '18.py' },
  }));
  reveal();
  expect(screen.getByText(diffText('+value-18'))).toBeVisible();
  expect(screen.queryByText(diffText('+value-0'))).toBeNull();
  const row = () => screen.getByRole('button', { name: /18\.py/ });
  const diff = () => screen.getByText(diffText('+value-18')).closest('pre')!;
  fireEvent.scroll(diff(), {target: {scrollLeft: 84}});
  fireEvent.click(screen.getByRole('button', {name: 'New tab'}));
  fireEvent.click(screen.getByRole('tab', {name: 'Changes'}));
  expect(diff().scrollLeft).toBe(84);
  fireEvent.click(row());
  expect(screen.queryByText(diffText('+value-18'))).toBeNull();
  reveal();
  expect(diff().scrollLeft).toBe(84);
});

it('opens process edits in a reusable file tab and keeps grouped history in changes', async () => {
  invoke.mockResolvedValue({document:{path:'app.py',content:'current',version:'v2'}});
  const scope = { sessionId: 'exact-file-operation', root: 'D:\\fixture' };
  const messages = [
    ...fileOperation('edit-a', 'write', 'app.py', 'old\n', 'first\n'),
    ...fileOperation('edit-b', 'edit', 'app.py', 'first\n', 'second\n'),
  ];
  render(
    <WorkspacePanelContent
      scope={scope}
      messages={messages}
      expanded
      width={560}
      onExpandedChange={vi.fn()}
    />,
    { wrapper: IntlTestWrapper }
  );
  const open = (toolCallId: string) =>
    fireEvent(
      window,
      new CustomEvent('codebuddy:open-conversation-change', {
        detail: { sessionId: scope.sessionId, toolCallId, filePath: 'app.py' },
      })
    );
  expect(screen.queryByRole('tab', { name: 'Changes' })).toBeNull();
  open('edit-a');
  expect(await screen.findByRole('tab',{name:'app.py'})).toHaveAttribute('aria-selected','true');
  expect(screen.queryByText(diffText('+first'))).toBeNull();
  open('edit-b');
  await waitFor(()=>expect(screen.getByRole('tab',{name:'app.py'})).toHaveAttribute('aria-selected','true'));
  expect(screen.getAllByRole('tab',{name:'app.py'})).toHaveLength(1);
  invoke.mockResolvedValueOnce({document:{path:'other.py',content:'other',version:'v1'}});
  fireEvent(window,new CustomEvent('codebuddy:open-workspace-file',{detail:{sessionId:scope.sessionId,filePath:'other.py'}}));
  await screen.findByRole('tab',{name:'other.py'});
  fireEvent.click(screen.getByRole('tab',{name:'app.py'}));
  invoke.mockClear();
  fireEvent(window, new CustomEvent('codebuddy:open-conversation-change', {
    detail: { sessionId: scope.sessionId, turnId: 'unassigned', filePath: 'app.py' },
  }));
  expect(screen.getByText(diffText('+first'))).toBeVisible();
  expect(screen.getByText(diffText('+second'))).toBeVisible();
  expect(screen.getAllByRole('button', { name: /app.py/, expanded:true })).toHaveLength(1);
  expect(invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name:'Close Changes' }));
  expect(screen.queryByRole('tab', { name: 'Changes' })).toBeNull();
  expect(screen.getByRole('tab', { name:'app.py' })).toHaveAttribute('aria-selected','true');
  await waitFor(() => expect(invoke).toHaveBeenCalledWith({scope, action:'read', path:'app.py'}));
});

it('opens read targets through the existing file tab and reuses absolute and relative identities', async () => {
  const scope = { sessionId: 'read-file-operation', root: 'D:\\fixture' };
  render(
    <WorkspacePanelContent
      scope={scope}
      messages={fileOperation('read-a', 'read', 'D:\\fixture\\note.txt')}
      expanded
      width={560}
      onExpandedChange={vi.fn()}
    />,
    { wrapper: IntlTestWrapper }
  );
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-conversation-change', {
      detail: {
        sessionId: scope.sessionId,
        toolCallId: 'read-a',
        filePath: 'D:\\fixture\\note.txt',
      },
    })
  );
  expect(await screen.findByRole('tab', { name: 'note.txt' })).toBeVisible();
  expect(invoke).toHaveBeenCalledWith({
    scope,
    action: 'read-reference',
    path: 'D:\\fixture\\note.txt',
  });
  invoke.mockClear();
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-conversation-change', {
      detail: { sessionId: scope.sessionId, toolCallId: 'read-a', filePath: 'note.txt' },
    })
  );
  expect(screen.getAllByRole('tab', { name: 'note.txt' })).toHaveLength(1);
  expect(invoke).toHaveBeenCalledWith({ scope, action: 'read', path: 'note.txt' });
});

it('rejects an unknown call or a mismatched path instead of opening an arbitrary current file', () => {
  const scope = { sessionId: 'invalid-file-operation', root: 'D:\\fixture' };
  render(
    <WorkspacePanelContent
      scope={scope}
      messages={fileOperation('read-a', 'read', 'note.txt')}
      expanded
      width={560}
      onExpandedChange={vi.fn()}
    />,
    { wrapper: IntlTestWrapper }
  );
  for (const target of [
    { toolCallId: 'read-a', filePath: 'other.txt' },
    { toolCallId: 'unknown', filePath: 'note.txt' },
  ]) {
    fireEvent(
      window,
      new CustomEvent('codebuddy:open-conversation-change', {
        detail: { sessionId: scope.sessionId, ...target },
      })
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This change is no longer present in the conversation records.'
    );
  }
  expect(invoke).not.toHaveBeenCalled();
});
async function edit() {
  fireEvent.click(screen.getByRole('button', { name: /Workspace files\s*Browse/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'note.txt' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'File editor' }), {
    target: { value: 'local draft' },
  });
}
it('refreshes an open preview on matching writes but protects unsaved edits', async () => {
  const scope = { sessionId: 'auto-read', root: 'D:\\fixture' };
  const panelWith = (messages: Message[]) => <WorkspacePanelContent
    scope={scope} messages={messages} expanded width={560} onExpandedChange={vi.fn()} />;
  const view = render(panelWith([]), { wrapper: IntlTestWrapper });
  fireEvent(window, new CustomEvent('codebuddy:open-workspace-file', {
    detail: { sessionId: scope.sessionId, filePath: 'note.txt' },
  }));
  await screen.findByText('original');
  const changes = fileOperation('a', 'edit', 'D:\\fixture\\note.txt');
  invoke.mockResolvedValueOnce({ document: { path: 'note.txt', content: 'new version', version: 'v2' } });
  view.rerender(panelWith(changes));
  await screen.findByText('new version');
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'File editor' }), { target: { value: 'draft' } });
  const calls = invoke.mock.calls.length;
  view.rerender(panelWith([...changes, ...fileOperation('b', 'write', 'note.txt')]));
  expect(invoke).toHaveBeenCalledTimes(calls);
  expect(screen.getByRole('textbox', { name: 'File editor' })).toHaveValue('draft');
});

it('rereads a clean workspace file when reopening its result link without duplicating the tab', async () => {
  const { scope } = panel();
  const reopen = () => fireEvent(window, new CustomEvent('codebuddy:open-workspace-file', {
    detail: { sessionId: scope.sessionId, filePath: 'note.txt' },
  }));
  reopen();
  await screen.findByText('original');
  invoke.mockResolvedValueOnce({
    document: { path: 'note.txt', content: 'changed by the Agent', version: 'v2' },
  });
  reopen();
  await screen.findByText('changed by the Agent');
  expect(screen.queryByText('original')).toBeNull();
  expect(screen.getAllByRole('tab', { name: 'note.txt' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'File editor' }), {
    target: { value: 'unsaved user edit' },
  });
  const calls = invoke.mock.calls.length;
  reopen();
  expect(invoke).toHaveBeenCalledTimes(calls);
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  expect(screen.getByRole('textbox', { name: 'File editor' })).toHaveValue('unsaved user edit');
});

it.each(['edit', 'close'] as const)('does not overwrite or resurrect a file after %s during refresh', async (action) => {
  const { scope } = panel();
  const reopen = () => fireEvent(window, new CustomEvent('codebuddy:open-workspace-file', {
    detail: { sessionId: scope.sessionId, filePath: 'note.txt' },
  }));
  reopen();
  await screen.findByText('original');
  let finish!: (reply: unknown) => void;
  invoke.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  reopen();
  if (action === 'edit') {
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'File editor' }), {
      target: { value: 'new edit while loading' },
    });
  } else {
    fireEvent.click(screen.getByRole('button', { name: 'Close note.txt' }));
  }
  await act(async () => finish({
    document: { path: 'note.txt', content: 'late disk response', version: 'v2' },
  }));
  if (action === 'edit') {
    expect(screen.getByRole('textbox', { name: 'File editor' })).toHaveValue('new edit while loading');
  } else {
    expect(screen.queryByRole('tab', { name: 'note.txt' })).toBeNull();
  }
});
it('opens only this parent child in the existing panel and reuses its tab', async () => {
  const { scope } = panel();
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-subagent-conversation', {
      detail: { parentSessionId: 'other-parent', childSessionId: 'foreign', title: 'Foreign' },
    })
  );
  expect(screen.queryByText('child-conversation:foreign')).not.toBeInTheDocument();
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-subagent-conversation', {
      detail: {
        parentSessionId: scope.sessionId,
        childSessionId: 'child-1',
        title: 'Read-only review',
      },
    })
  );
  expect(screen.getByText('child-conversation:child-1')).toBeVisible();
  // Repeated clicks activate the same tab. Closing it must not close a runtime
  // terminal/browser or cancel the child Agent.
  fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-subagent-conversation', {
      detail: {
        parentSessionId: scope.sessionId,
        childSessionId: 'child-1',
        title: 'Read-only review',
      },
    })
  );
  expect(screen.getAllByRole('tab', { name: 'Read-only review' })).toHaveLength(1);
  const before = invoke.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: 'Close Read-only review' }));
  expect(screen.queryByText('child-conversation:child-1')).not.toBeInTheDocument();
  expect(invoke.mock.calls.length).toBe(before);
});
it('leaves an already visible child untouched and only expands a closed panel', async () => {
  const id = globalThis.crypto.randomUUID();
  const expand = vi.fn();
  const tree = (expanded: boolean) => <WorkspacePanelContent scope={{ sessionId: id, root: 'D:/fixture' }}
    expanded={expanded} width={560} onExpandedChange={expand} />;
  const view = render(tree(true), { wrapper: IntlTestWrapper });
  const open = () => fireEvent(window, new CustomEvent('codebuddy:open-subagent-conversation', {
    detail: { parentSessionId: id, childSessionId: 'working-child', title: 'Reviewer', revealLatest: true },
  }));
  open();
  expect(screen.getByText('child-conversation:working-child')).toBeVisible();
  expect(expand).not.toHaveBeenCalled();
  const save = vi.spyOn(Storage.prototype, 'setItem');
  try {
    const before = screen.getByText('child-conversation:working-child');
    open();
    expect(screen.getByText('child-conversation:working-child')).toBe(before);
    expect(save).not.toHaveBeenCalled();
    expect(expand).not.toHaveBeenCalled();
    view.rerender(tree(false));
    open();
    expect(expand).toHaveBeenCalledExactlyOnceWith(true);
    view.rerender(tree(true));
    expect(screen.getAllByRole('tab', { name: 'Reviewer' })).toHaveLength(1);
  } finally { save.mockRestore(); }
});
it('removes Git and review launchers while keeping files and conversation changes', () => {
  panel();
  expect(screen.queryByRole('tab', { name: 'Git and review' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Git and review\s*Inspect/ })).toBeNull();
  expect(screen.getByRole('button', { name: /Workspace files.*Browse/ })).toBeInTheDocument();
  expect(screen.queryByRole('tab', { name: 'Changes' })).toBeNull();
  expect(screen.queryByRole('button', {name: /Changes.*Inspect/})).toBeNull();
});
it('keeps removed Git entries absent before a session is bound', () => {
  render(
    <WorkspacePanelContent
      scope={{ sessionId: '', root: '' }}
      expanded
      width={560}
      onExpandedChange={vi.fn()}
    />,
    { wrapper: IntlTestWrapper }
  );
  expect(screen.queryByRole('tab', { name: 'Git and review' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Git and review\s*Inspect/ })).toBeNull();
  expect(screen.queryByTestId('git-scope')).toBeNull();
});
it('shows the three entries and saves an edit with the session scope and original version', async () => {
  const { scope } = panel();
  await edit();
  fireEvent.click(screen.getByRole('button', { name: 'Save file (Ctrl+S)' }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith({
      scope,
      action: 'save',
      path: 'note.txt',
      content: 'local draft',
      version: 'v1',
    })
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Save file (Ctrl+S)' })).toBeDisabled()
  );
});
it('keeps the draft after a disk conflict', async () => {
  panel();
  await edit();
  invoke.mockRejectedValueOnce(new Error('File changed on disk'));
  fireEvent.click(screen.getByRole('button', { name: 'Save file (Ctrl+S)' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('File changed on disk');
  expect(screen.getByRole('textbox', { name: 'File editor' })).toHaveValue('local draft');
});
it('offers a full width preview, optional tree and wrapping without losing edits', async () => {
  panel();
  await edit();
  expect(screen.queryByRole('region', { name: 'Workspace file tree' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Workspace file tree' }));
  expect(screen.getByRole('region', { name: 'Workspace file tree' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Wrap lines' }));
  expect(screen.getByRole('textbox', { name: 'File editor' })).toHaveAttribute('wrap', 'soft');
  fireEvent.click(screen.getByRole('button', { name: 'Workspace file tree' }));
  expect(screen.getByRole('textbox', { name: 'File editor' })).toHaveValue('local draft');
});
it('retains drafts across a session switch without exposing them in the next session', async () => {
  const first = panel();
  await edit();
  first.unmount();
  const second = panel();
  expect(screen.queryByDisplayValue('local draft')).toBeNull();
  second.unmount();
  render(first.element, { wrapper: IntlTestWrapper });
  expect(screen.getByRole('textbox', { name: 'File editor' })).toHaveValue('local draft');
});
it('creates separate scoped terminal and browser tabs', async () => {
  const { scope } = panel();
  fireEvent.click(screen.getByRole('button', { name: /New terminal\s*Run/ }));
  expect(await screen.findByText('terminal:pty-1')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
  fireEvent.click(screen.getByRole('button', { name: /Browser\s*Browse/ }));
  expect(await screen.findByText('browser:web-1')).toBeVisible();
  expect(invoke).toHaveBeenCalledWith({ scope, action: 'terminal-create' });
  expect(invoke).toHaveBeenCalledWith({ scope, action: 'browser-create' });
});
it('shows disabled entries before a session is selected', () => {
  render(
    <WorkspacePanelContent
      scope={{ sessionId: '', root: '' }}
      expanded
      width={560}
      onExpandedChange={vi.fn()}
    />,
    { wrapper: IntlTestWrapper }
  );
  expect(screen.getByRole('button', { name: /New terminal\s*Run/ })).toBeDisabled();
  expect(screen.getByRole('button', { name: /Browser\s*Browse/ })).toBeDisabled();
});

it('can collapse and reopen the panel before selecting a workspace', () => {
  function InitialWorkspacePanel() {
    const [expanded, setExpanded] = useState(true);
    return (
      <WorkspacePanelContent
        scope={{ sessionId: '', root: '' }}
        expanded={expanded}
        width={560}
        onExpandedChange={setExpanded}
      />
    );
  }
  render(<InitialWorkspacePanel />, { wrapper: IntlTestWrapper });
  fireEvent.click(screen.getByTitle('Collapse panel'));
  expect(screen.queryByRole('complementary')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Open workspace panel' }));
  expect(screen.getByRole('complementary')).toBeVisible();
});

it('uses the shared confirmation dialog and preserves drafts when closing is cancelled', async () => {
  panel();
  await edit();
  fireEvent.click(screen.getByRole('button', { name: 'Close note.txt' }));
  expect(await screen.findByRole('dialog')).toHaveTextContent('Discard unsaved edits');
  fireEvent.click(screen.getByRole('button', { name: 'No' }));
  expect(screen.getByRole('textbox', { name: 'File editor' })).toHaveValue('local draft');
  fireEvent.click(screen.getByRole('button', { name: 'Close note.txt' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Yes' }));
  await waitFor(() => expect(screen.queryByRole('textbox', { name: 'File editor' })).toBeNull());
});
it('stops a terminal only after confirmation', async () => {
  const { scope } = panel();
  fireEvent.click(screen.getByRole('button', { name: /New terminal\s*Run/ }));
  await screen.findByText('terminal:pty-1');
  fireEvent.click(screen.getByRole('button', { name: 'Close New terminal 1' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Yes' }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith({ scope, action: 'terminal-close', id: 'pty-1' })
  );
});

it('shows Mac shortcuts and opens the browser when Option changes the key character', async () => {
  Object.assign(window.electron, { platform: 'darwin' });
  const { scope } = panel();
  expect(screen.getByText('⌘+P')).toBeVisible();
  expect(screen.getByText('⌘+⌥+B')).toBeVisible();
  fireEvent.keyDown(window, { key: '∫', code: 'KeyB', metaKey: true, altKey: true });
  expect(await screen.findByText('browser:web-1')).toBeVisible();
  expect(invoke).toHaveBeenCalledWith({ scope, action: 'browser-create' });
});

it('saves the Mac editor draft with Command+S', async () => {
  Object.assign(window.electron, { platform: 'darwin' });
  const { scope } = panel();
  await edit();
  expect(screen.getByRole('button', { name: 'Save file (⌘+S)' })).toBeEnabled();
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'File editor' }), {
    key: 's',
    code: 'KeyS',
    metaKey: true,
  });
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith({
      scope,
      action: 'save',
      path: 'note.txt',
      content: 'local draft',
      version: 'v1',
    })
  );
});

it('does not claim modified file shortcuts or IME composition', async () => {
  panel();
  await edit();
  invoke.mockClear();
  fireEvent.keyDown(window, { key: 's', ctrlKey: true, shiftKey: true });
  fireEvent.keyDown(window, { key: 's', ctrlKey: true, altKey: true });
  fireEvent.keyDown(window, { key: 's', ctrlKey: true, isComposing: true });
  expect(invoke).not.toHaveBeenCalled();
  expect(screen.getByRole('textbox', { name: 'File editor' })).toHaveValue('local draft');
});

it('does not expose executable workspace tools for imported readonly history', () => {
  snapshotMock.binding = 'writable_project';
  snapshotMock.readonlyHistory = true;
  render(<WorkspacePanel expanded width={560} onExpandedChange={vi.fn()} />, {
    wrapper: IntlTestWrapper,
  });
  for (const name of [/Workspace files.*Browse/, /New terminal.*Run/, /Browser.*Browse/]) {
    const entry = screen.getByRole('button', { name });
    expect(entry).toBeDisabled();
    fireEvent.click(entry);
  }
  expect(invoke).not.toHaveBeenCalled();
});

it.each(['project_container', 'root_container', 'unbound'])(
  'does not open parent tools for a %s binding',
  (binding) => {
    snapshotMock.binding = binding;
    render(<WorkspacePanel expanded width={560} onExpandedChange={vi.fn()} />, {
      wrapper: IntlTestWrapper,
    });
    const files = screen.getByRole('button', { name: /Workspace files.*Browse/ });
    expect(files).toBeDisabled();
    fireEvent.click(files);
    expect(invoke).not.toHaveBeenCalled();
  }
);

it('shows a binary document as read-only instead of an IPC error', async () => {
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action === 'list')
      return { entries: [{ name: 'school.db', path: 'school.db', kind: 'file' }] };
    if (r.action === 'read' || r.action === 'read-reference')
      return { document: { path: 'school.db', content: '', version: 'db1', binary: true } };
    return {};
  });
  panel();
  fireEvent.click(screen.getByRole('button', { name: /Workspace files\s*Browse/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'school.db' }));
  expect(await screen.findByRole('status')).toHaveTextContent('school.db is a binary file');
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});
it('clears a previous error when returning to an existing file tab, keeping its draft', async () => {
  panel();
  await edit();
  invoke.mockRejectedValueOnce(new Error('File changed on disk'));
  fireEvent.click(screen.getByRole('button', { name: 'Save file (Ctrl+S)' }));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: /^note\.txt/ }));
  expect(screen.getByRole('textbox', { name: 'File editor' })).toHaveValue('local draft');
});

it('opens a local video in the right panel with playback controls and no editing controls', async () => {
  invoke.mockImplementation(async (request: PanelRequest) =>
    request.action === 'read' || request.action === 'read-reference'
      ? {
          document: {
            path: 'clip.mp4',
            content: '',
            version: '',
            media: {
              kind: 'video',
              mimeType: 'video/mp4',
              url: 'codebuddy-media://preview/token',
            },
          },
        }
      : { entries: [] }
  );
  const view = render(
    <WorkspacePanelContent
      scope={{ sessionId: 'media-panel', root: 'D:\\fixture' }}
      expanded
      width={600}
      onExpandedChange={vi.fn()}
    />,
    { wrapper: IntlTestWrapper }
  );
  fireEvent(
    window,
    new CustomEvent('codebuddy:open-workspace-file', {
      detail: { sessionId: 'media-panel', filePath: 'clip.mp4' },
    })
  );
  await waitFor(() => expect(view.container.querySelector('video')).toHaveAttribute('controls'));
  expect(view.container.querySelector('video')).toHaveAttribute(
    'src',
    'codebuddy-media://preview/token'
  );
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  fireEvent.error(view.container.querySelector('video')!);
  expect(screen.getByRole('status')).toHaveTextContent('Media could not be loaded');
  fireEvent.click(screen.getByRole('button', { name: 'Reload file from disk' }));
  await waitFor(() => expect(view.container.querySelector('video')).toHaveAttribute('controls'));
});

it('replaces the new page with the chosen function and reopens one empty page from plus', async () => {
  render(
    <WorkspacePanelContent
      scope={{ sessionId: 'new-tab-flow', root: 'C:/fixture' }}
      expanded
      width={560}
      onExpandedChange={vi.fn()}
    />,
    { wrapper: IntlTestWrapper }
  );
  expect(screen.getByRole('tab', { name: 'New tab' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByRole('button', { name: /Workspace files.*Browse/ }));
  expect(screen.queryByRole('tab', { name: 'New tab' })).toBeNull();
  expect(screen.getByRole('tab', { name: 'Files' })).toHaveAttribute('aria-selected', 'true');
  expect(
    screen
      .getAllByRole('tab')
      .slice(0, 3)
      .map((tab) => tab.textContent)
  ).toEqual(['Files']);
  fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
  fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
  expect(screen.getAllByRole('tab', { name: 'New tab' })).toHaveLength(1);
  expect(screen.getByRole('tab', { name: 'Files' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Workspace files.*Browse/ }));
  expect(screen.queryByRole('tab', { name: 'New tab' })).toBeNull();
  expect(screen.getAllByRole('tab', { name: 'Files' })).toHaveLength(1);
});

it('retains recent child views across switches and releases closed or evicted views', () => {
  const { scope } = panel();
  const open = (id: string) =>
    fireEvent(window, new CustomEvent('codebuddy:open-subagent-conversation', {
      detail: { parentSessionId: scope.sessionId, childSessionId: id, title: id },
    }));
  open('First');
  const first = screen.getByText('child-conversation:First');
  open('Second');
  expect(first).not.toBeVisible();
  open('Third');
  open('First');
  expect(screen.getByText('child-conversation:First')).toBe(first);
  expect(first).toBeVisible();
  open('Fourth');
  expect(screen.queryByText('child-conversation:Second')).toBeNull();
  expect(first).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Close First' }));
  expect(first).not.toBeInTheDocument();
  fireEvent(window, new CustomEvent(AppEvents.SESSION_CONVERSATION_CHANGED, {
    detail: { sessionId: scope.sessionId },
  }));
  expect(screen.queryAllByText(/^child-conversation:/)).toHaveLength(0);
});
