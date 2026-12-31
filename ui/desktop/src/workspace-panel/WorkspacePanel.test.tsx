import type { IpcRendererEvent } from 'electron';
import { useState } from 'react';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { IntlTestWrapper } from '../i18n/test-utils';
import { IntlProvider } from 'react-intl';
import { GitHubProjectButton } from './GitHubProjectButton';
import * as git from '../acp/git';
import * as sessions from '../acp/sessions';
import * as connections from '../acp/acpConnection';
import { ProjectGit } from './ProjectGit';
import { requestAcpPermission } from '../acp/permissionRequests';
import { WorkspaceGit } from './WorkspaceGit';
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
it('collapses only after the last workspace tab closes', async () => {
  const expand = vi.fn();
  const scope = { sessionId: 'last-tab', root: 'C:/fixture' };
  render(<WorkspacePanelContent scope={scope} expanded width={560} onExpandedChange={expand} />,
    { wrapper: IntlTestWrapper });
  fireEvent.click(screen.getByRole('button', { name: 'GitHub' }));
  fireEvent.click(screen.getByRole('button', { name: 'New tab' }));
  fireEvent.click(screen.getByRole('button', { name: /Workspace files.*Browse/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Close Files' }));
  expect(screen.getByRole('tab', { name: 'GitHub' })).toHaveAttribute('aria-selected', 'true');
  expect(expand).not.toHaveBeenCalledWith(false);
  fireEvent.click(screen.getByRole('button', { name: 'Close GitHub' }));
  expect(expand).toHaveBeenCalledWith(false);
});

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
        expect.objectContaining({ scope, action: 'open-target', path: '' })
      )
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open with' })).toBeEnabled());
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Open with' }), { button: 0, ctrlKey: false });
    await waitFor(() =>
      expect(ipc).toHaveBeenCalledWith(
        expect.objectContaining({ scope, action: 'list-open-targets', path: '' })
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
  workspaceScope: (sessionId: string, root: string) => ({ sessionId, root }),
  acpChatSessionStore: { getSnapshot: vi.fn(), getActivePromptSourceUserMessageId: vi.fn() },
  acpChatSessionActions: { applyPermissionRequest: vi.fn(), resolveUserInputRequest: vi.fn() },
  acpPermissionUserInputRequestId: (id: string) => id,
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
  useNavigate: () => vi.fn(),
  useLocation: () => ({key: 'home'}),
  useSearchParams: () => [new URLSearchParams({ resumeSessionId: snapshotMock.sessionId })],
}));
vi.mock('./WorkspaceTerminal', () => ({
  WorkspaceTerminal: ({ id }: { id: string }) => <div>terminal:{id}</div>,
}));
it('scrolls overflowing tabs with a mouse wheel without doubling trackpad or modified gestures', () => {
  render(
    <WorkspacePanelContent scope={{ sessionId: 'tab-wheel', root: '' }} expanded width={340}
      onExpandedChange={vi.fn()} />,
    { wrapper: IntlTestWrapper }
  );
  const strip = screen.getByRole('tablist');
  Object.defineProperties(strip, { clientWidth: { value: 220 }, scrollWidth: { value: 650 } });
  fireEvent.wheel(strip, { deltaY: 120 });
  expect(strip.scrollLeft).toBe(120);
  fireEvent.wheel(strip, { deltaX: 20, deltaY: 2 });
  fireEvent.wheel(strip, { shiftKey: true, deltaY: 120 });
  fireEvent.wheel(strip, { ctrlKey: true, deltaY: 120 });
  expect(strip.scrollLeft).toBe(120);
});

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
  Object.assign(window.electron, {
    workspacePanel: invoke,
    newTaskDraft: vi.fn().mockResolvedValue({}),
    platform: 'win32',
    openExternal: vi.fn().mockResolvedValue(undefined),
  });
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
    expect.objectContaining({ scope, action: 'open-target', path: 'report.docx' })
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
it('routes only a live panel Git decision to the active workspace and rejects on close', async () => {
  const sessionId = snapshotMock.sessionId;
  const request = (id: string, session: string, direct: boolean) => requestAcpPermission({
    sessionId: session,
    toolCall: { toolCallId: id, title: 'git_branch_switch' },
    options: [
      { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
      { optionId: 'no', name: 'Reject', kind: 'reject_once' },
    ],
    _meta: { goose: { directToolCall: direct } },
  }, controller.signal);
  const controller = new AbortController();
  const other = request('other', 'another-session', true);
  const model = request('model', sessionId, false);
  const decision = request('panel', sessionId, true);
  render(<WorkspaceSubagentProvider expanded><div /></WorkspaceSubagentProvider>, { wrapper: IntlTestWrapper });
  const dialog = await screen.findByRole('dialog', { name: 'Switch branches' });
  expect(document.querySelector('[data-slot="dialog-overlay"]')).toBeNull();
  expect(document.body.style.pointerEvents).not.toBe('none');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
  await expect(decision).resolves.toEqual({ outcome: { outcome: 'selected', optionId: 'no' } });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  act(() => controller.abort());
  for (const pending of [other, model])
    await expect(pending).resolves.toMatchObject({ outcome: { outcome: 'cancelled' } });
});

it('revalidates clean files on tab return and focus, including deletion and restoration', async () => {
  const { scope } = panel();
  const open = (filePath: string) => fireEvent(window, new CustomEvent('codebuddy:open-workspace-file', {
    detail: { sessionId: scope.sessionId, filePath },
  }));
  let content = 'first version';
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action !== 'read-reference' && r.action !== 'read') return {};
    if (!content) throw new Error('ENOENT');
    return { document: { path: r.path, content, version: content } };
  });
  open('one.txt');
  await screen.findByText(content);
  open('two.txt');
  await screen.findByRole('tab', { name: 'two.txt' });
  content = 'externally edited';
  fireEvent.click(screen.getByRole('tab', { name: 'one.txt' }));
  await screen.findByText(content);
  content = '';
  fireEvent.focus(window);
  expect(await screen.findByRole('alert')).toHaveTextContent('moved or deleted');
  expect(screen.queryByText('externally edited')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  content = 'restored';
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await screen.findByText(content);
});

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
it('checks the live ref after an external change and never claims sync on a failed check', async () => {
  let oid = 'aaa1111';
  let checks = 0;
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action !== 'review-git') return {};
    if (!r.overview) return { commits: [{ id: 'aaa1111', subject: 'Original commit' }], outgoing: ['aaa1111'] };
    if (r.overview === 'github') {
      checks++;
      if (!oid) throw new Error('offline');
      return {
        githubBranch: 'main',
        github: {
          nameWithOwner: 'octo/demo', defaultBranchRef: { name: 'main' },
          ref: { target: { oid } }, issues: { nodes: [] }, pullRequests: { nodes: [] },
        },
      };
    }
    return {
      checkout: {
        slug: 'octo/demo', branch: 'main', remote: 'origin', head: 'aaa1111', tracking: 'ccc3333',
        status: {
          repository_root: 'D:\\fixture', branch: 'main', detached: false, upstream: 'origin/main',
          ahead: 1, behind: 0, entries: [], truncated: false,
        },
        conflicts: {
          has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [],
        },
      },
    };
  });
  panel();
  fireEvent.click(screen.getByRole('button', { name: 'GitHub' }));
  expect(await screen.findByText('Commits match')).toBeVisible();
  expect(await screen.findByText('On GitHub')).toBeVisible();
  expect(screen.queryByText('To push')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Repository details and clone' }));
  const work = screen.getByRole('button', { name: 'Workspace' });
  fireEvent.mouseDown(work, { button: 2 });
  expect(work).toHaveAttribute('aria-pressed', 'false');
  fireEvent.mouseDown(work, { button: 0 });
  expect(work).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(work);
  expect(screen.getByRole('region', { name: 'Workspace' })).toBeVisible();
  await waitFor(() => expect(screen.getByTitle('Refresh')).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Timeline' }));
  await waitFor(() => expect(screen.getByTitle('Refresh')).toBeEnabled());
  expect(checks).toBe(1);
  oid = 'bbb2222';
  fireEvent.click(screen.getByTitle('Refresh'));
  expect(await screen.findByText(/Remote differs/)).toBeVisible();
  expect(screen.getByText(/bbb2222/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Push' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Pull' })).toBeEnabled();
  oid = 'ccc3333';
  fireEvent.click(screen.getByTitle('Refresh'));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Push' })).toBeEnabled());
  oid = '';
  fireEvent.click(screen.getByTitle('Refresh'));
  expect(await screen.findByText(/GitHub unavailable/)).toBeVisible();
  expect(screen.queryByText(/bbb2222/)).toBeNull();
  expect(screen.queryByText('On GitHub')).toBeNull();
  expect(screen.getByText('Original commit')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Close GitHub/ }));
  expect(screen.queryByRole('tab', { name: 'GitHub' })).toBeNull();
});

it('restores the GitHub page for each chat but fetches fresh data on return', async () => {
  const checkedCommit = 'c'.repeat(40);
  let title = 'Original PR';
  let statusCheckRollup: { state: string } | null = { state: 'FAILURE' };
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action !== 'review-git') return {};
    if (r.overview === 'github') return {
      githubBranch: 'main',
      github: {
        nameWithOwner: 'octo/demo', ref: { target: { oid: checkedCommit, statusCheckRollup } }, issues: { nodes: [] },
        pullRequests: { nodes: [{ number: 1, title, headRefName: 'topic', baseRefName: 'main', headRefOid: 'bbb2222' }] },
      },
    };
    if (!r.overview) return { branches: ['main'], commits: [] };
    return { checkout: {
      slug: 'octo/demo', branch: 'main', remote: 'origin', head: 'aaa1111', tracking: 'aaa1111',
      status: { repository_root: 'D:/fixture', branch: 'main', detached: false, upstream: 'origin/main',
        ahead: 0, behind: 0, entries: [], truncated: false },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    } };
  });
  const first = panel();
  fireEvent.click(screen.getByRole('button', { name: 'GitHub' }));
  fireEvent.click(await screen.findByRole('button', { name: 'PR & checks' }));
  expect(await screen.findByText(title)).toBeVisible();
  expect(screen.getByText('Checks failed').parentElement).toHaveTextContent(checkedCommit.slice(0, 7));
  fireEvent.click(screen.getByRole('button', { name: 'View details' }));
  expect(window.electron.openExternal).toHaveBeenCalledWith(
    `https://github.com/octo/demo/commit/${checkedCommit}/checks`
  );
  first.unmount();
  const other = panel();
  fireEvent.click(screen.getByRole('button', { name: 'GitHub' }));
  expect(await screen.findByRole('region', { name: 'Timeline' })).toBeVisible();
  other.unmount();
  title = 'Updated PR';
  statusCheckRollup = null;
  panel(first.scope.sessionId);
  expect(await screen.findByRole('button', { name: 'PR & checks' })).toHaveAttribute('aria-pressed', 'true');
  expect(await screen.findByText(title)).toBeVisible();
  expect(screen.queryByText('Checks failed')).toBeNull();
  expect(screen.queryByRole('button', { name: 'View details' })).toBeNull();
  expect(screen.queryByText('No checks on this branch')).toBeNull();
});

it('keeps the pull in progress until the new checkout is read even with an older poll in flight', async () => {
  const old = 'a'.repeat(40);
  const next = 'b'.repeat(40);
  let reads = 0;
  let finishPoll!: () => void, finishPullRead!: () => void;
  const poll = new Promise<void>(resolve => { finishPoll = resolve; });
  const pulled = new Promise<void>(resolve => { finishPullRead = resolve; });
  const pull = vi.spyOn(git, 'pullGitBranch').mockResolvedValue({
    branch: 'main', remote: 'origin', status: 'pulled', operation: 'pull',
  });
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action !== 'review-git' || !r.overview) return {};
    if (r.overview === 'github') return { githubBranch: 'main', github: {
      nameWithOwner: 'octo/demo', ref: { target: { oid: next } }, issues: { nodes: [] }, pullRequests: { nodes: [] },
    } };
    const read = ++reads;
    if (read === 2) await poll;
    if (read >= 3) await pulled;
    const head = read >= 3 ? next : old;
    return { checkout: {
      slug: 'octo/demo', branch: 'main', remote: 'origin', head, tracking: head,
      status: { repository_root: 'D:/fixture', branch: 'main', detached: false, upstream: 'origin/main',
        ahead: 0, behind: 0, entries: [], truncated: false },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    } };
  });
  try {
    render(<WorkspaceGit scope={{ sessionId: 'team', root: 'D:/fixture' }}
      active running={false} wide={false} messages={[]} />, { wrapper: IntlTestWrapper });
    await screen.findByText(/Remote differs/);
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(reads).toBe(2));
    const button = screen.getByRole('button', { name: 'Pull' });
    await act(async () => { fireEvent.click(button); });
    expect(pull).toHaveBeenCalledTimes(1);
    expect(pull.mock.calls[0][1]).toEqual({ remote: 'origin', branch: 'main', expected_head: next });
    expect(screen.queryByText(/Remote differs/)).toBeNull();
    await act(async () => finishPoll());
    await waitFor(() => expect(reads).toBeGreaterThanOrEqual(3));
    expect(button).toBeDisabled();
    expect(screen.queryByText(/Remote differs/)).toBeNull();
    await act(async () => finishPullRead());
    expect(await screen.findByText('Commits match')).toBeVisible();
  } finally {
    finishPoll();
    finishPullRead();
    pull.mockRestore();
  }
});

it('shows Merge for a verified diverged upstream and reuses the pull action', async () => {
  const head = 'a'.repeat(40);
  const remote = 'b'.repeat(40);
  const parent = 'c'.repeat(40);
  let fetched = false;
  const pull = vi.spyOn(git, 'pullGitBranch').mockResolvedValue({
    branch: 'main', remote: 'origin', status: 'pulled', operation: 'pull',
  }).mockImplementationOnce(async () => {
    fetched = true;
    throw new Error('Fast-forward failed: diverged 1/1');
  });
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action !== 'review-git') return {};
    if (!r.overview) return { commits: [
      { id: head, subject: 'Integrated both lines', isMerge: true },
      { id: parent, subject: 'First change' },
    ], branches: [] };
    if (r.overview === 'github') return { githubBranch: 'main', github: {
      nameWithOwner: 'octo/demo', ref: { target: { oid: remote } }, issues: { nodes: [] }, pullRequests: { nodes: [] },
    } };
    return { checkout: {
      slug: 'octo/demo', branch: 'main', remote: 'origin', head, tracking: fetched ? remote : head,
      status: { repository_root: 'D:/fixture', branch: 'main', detached: false, upstream: 'origin/main',
        ahead: 1, behind: 1, entries: [], truncated: false },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    } };
  });
  try {
    render(<WorkspaceGit scope={{ sessionId: 'team', root: 'D:/fixture' }}
      active running={false} wide={false} messages={[]} />, { wrapper: IntlTestWrapper });
    await screen.findByRole('button', { name: 'Revert ccccccc' });
    expect(screen.queryByRole('button', { name: 'Revert aaaaaaa' })).toBeNull();
    await screen.findByText(/Remote differs/);
    fireEvent.click(screen.getByRole('button', { name: 'Pull' }));
    const button = await screen.findByRole('button', { name: 'Merge' });
    expect(pull).toHaveBeenCalledTimes(1);
    expect(pull.mock.calls[0][1]).toEqual({ remote: 'origin', branch: 'main', expected_head: remote });
    expect(screen.getByText(/Both branches have new commits/)).toBeVisible();
    expect(button).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Pull' })).toBeNull();
    await act(async () => { fireEvent.click(button); });
    expect(pull).toHaveBeenCalledTimes(2);
    expect(pull.mock.calls[1][1]).toEqual({
      remote: 'origin', branch: 'main', expected_head: remote, strategy: 'merge',
    });
  } finally {
    pull.mockRestore();
  }
});

it('offers tracking rather than a comparison for an empty local main', async () => {
  const tip = 'b'.repeat(40);
  const track = vi.spyOn(git, 'switchGitBranch').mockResolvedValue({ branch: 'main', created: true });
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action !== 'review-git') return {};
    if (!r.overview) return { commits: [], branches: [] };
    if (r.overview === 'github') return { githubBranch: 'main', github: {
      nameWithOwner: 'octo/demo', ref: { target: { oid: tip } }, issues: { nodes: [] }, pullRequests: { nodes: [] },
    } };
    return { checkout: {
      slug: 'octo/demo', branch: 'main', remote: 'origin', head: '', tracking: '',
      status: { repository_root: 'D:/fixture', branch: 'main', detached: false, upstream: null,
        ahead: 0, behind: 0, entries: [], truncated: false },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    } };
  });
  try {
    const { scope } = panel();
    fireEvent.click(screen.getByRole('button', { name: 'GitHub' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Get code' }));
    await waitFor(() => expect(track).toHaveBeenCalledWith(scope.sessionId, 'main', { remote: 'origin', head: tip }));
  } finally { track.mockRestore(); }
});

it('lists newly published remote branches without fetching and tracks only the selected tip', async () => {
  const head = 'a'.repeat(40);
  const peer = 'b'.repeat(40);
  const switchBranch = vi.spyOn(git, 'switchGitBranch').mockResolvedValue({ branch: 'qa/peer', created: true });
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action !== 'review-git') return {};
    if (!r.overview) return { commits: [{ id: head, subject: 'Base' }], branches: ['main'] };
    if (r.overview === 'branches') return {
      remoteBranches: { slug: 'octo/demo', remote: 'origin', tips: [{ name: 'main', head }, { name: 'qa/peer', head: peer }] },
    };
    if (r.overview === 'github') {
      await wait;
      return { githubBranch: 'main', github: {
        nameWithOwner: 'octo/demo', ref: { target: { oid: head } }, issues: { nodes: [] }, pullRequests: { nodes: [] },
      } };
    }
    return { checkout: {
      slug: 'octo/demo', branch: 'main', remote: 'origin', head, tracking: head,
      status: { repository_root: 'D:/fixture', branch: 'main', detached: false, upstream: 'origin/main',
        ahead: 0, behind: 0, entries: [], truncated: false },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    } };
  });
  try {
    render(<WorkspaceGit scope={{ sessionId: 'team', root: 'D:/fixture' }}
      active running={false} wide={false} messages={[]} />, { wrapper: IntlTestWrapper });
    const picker = await screen.findByTitle('Switch or create branch · main');
    expect(screen.getByRole('button', { name: 'Push' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Pull' })).toBeDisabled();
    release();
    await screen.findByText('Commits match');
    fireEvent.click(picker);
    await screen.findByText('qa/peer');
    expect(screen.getByText('Local copy')).toBeVisible();
    const search = screen.getByRole('textbox', { name: 'Search branches' });
    fireEvent.change(search, { target: { value: 'PEER' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(screen.queryByText('Local copy')).toBeNull();
    expect(screen.getByText('qa/peer')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'New branch' }));
    expect(screen.getByRole('textbox', { name: 'New branch name' })).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Create and switch' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('textbox', { name: 'Search branches' })).toHaveValue('PEER');
    expect(switchBranch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Track & switch' }));
    await waitFor(() => expect(switchBranch).toHaveBeenCalledWith('team', 'qa/peer', { remote: 'origin', head: peer }));
  } finally { switchBranch.mockRestore(); }
});

it('separates inherited history on first publish and keeps the approval bound to the original preview', async () => {
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action !== 'review-git') return {};
    if (!r.overview) return { commits: [{ id: 'aaa1111', subject: 'Latest' }], branches: ['topic', 'main'] };
    if (r.overview === 'github') return { githubBranch: 'topic', github: {
      nameWithOwner: 'octo/demo', ref: null, issues: { nodes: [] }, pullRequests: { nodes: [] },
    } };
    return { checkout: {
      slug: 'octo/demo', branch: 'topic', remote: 'origin', head: 'aaa1111', tracking: '',
      status: { repository_root: 'D:/fixture', branch: 'topic', detached: false, upstream: null,
        ahead: 0, behind: 0, entries: [], truncated: false },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    } };
  });
  const fresh = { id: 'aaa1111', subject: 'New case' };
  const old = { id: 'bbb2222', subject: 'Initial price' };
  const preview = vi.spyOn(git, 'previewGitPush').mockResolvedValue({
    remote: 'origin', remoteDestination: 'https://github.com/octo/demo.git',
    branch: 'topic', head: fresh.id, outgoingCommitCount: 2, outgoingCommits: [fresh, old],
    changedPaths: ['test.js', 'app.js'], pathsTruncated: false, sensitivePaths: [],
    blockedReasons: [], preflightId: 'checked-snapshot',
    firstPush: {
      fresh: { commits: [fresh], count: 1, paths: ['test.js'], pathCount: 1 },
      inherited: { commits: [old], count: 1, paths: ['app.js'], pathCount: 1 },
    },
  });
  const push = vi.spyOn(git, 'pushGitBranch').mockRejectedValue(new Error('remote changed'));
  try {
    const { scope } = panel();
    fireEvent.click(screen.getByRole('button', { name: 'GitHub' }));
    await screen.findByText('Branch not published');
    fireEvent.click(screen.getByRole('button', { name: 'Push' }));
    const dialog = within(await screen.findByRole('group', { name: 'Publish a new branch' }));
    expect(dialog.getByText('github.com/octo/demo')).toBeVisible();
    expect(dialog.getByText('topic')).toBeVisible();
    expect(dialog.getByText('test.js')).toBeVisible();
    expect(dialog.getByText('app.js')).not.toBeVisible();
    fireEvent.click(dialog.getByText(/Already on remote/));
    expect(dialog.getByText('app.js')).toBeVisible();
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: 'Publish branch' }));
    await screen.findByText('remote changed');
    expect(push).toHaveBeenCalledWith(scope.sessionId, {
      branch: 'topic', remote: 'origin', preflightId: 'checked-snapshot',
    });
  } finally {
    preview.mockRestore();
    push.mockRestore();
  }
});

it('rechecks GitHub on a chat push receipt before the turn ends even if tracking stays stale', async () => {
  const head = 'b'.repeat(40);
  let published = false;
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action !== 'review-git') return {};
    if (r.overview === 'github') return { githubBranch: 'topic', github: {
      nameWithOwner: 'octo/demo', ref: published ? { target: { oid: head } } : null,
      issues: { nodes: [] }, pullRequests: { nodes: [] },
    } };
    return { checkout: {
      slug: 'octo/demo', branch: 'topic', remote: 'origin', head, tracking: '',
      status: { repository_root: 'D:/chat', branch: 'topic', detached: false, upstream: null,
        ahead: 0, behind: 0, entries: [], truncated: false },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    } };
  });
  const scope = { sessionId: 'chat-push', root: 'D:/chat' };
  const view = (messages: Message[]) => <WorkspaceGit scope={scope} initialPage="work" active running wide={false} messages={messages} />;
  const screenView = render(view([]), { wrapper: IntlTestWrapper });
  await screen.findByText('Branch not published');
  published = true;
  screenView.rerender(view([
    ...fileOperation('sent', 'git_push', ''),
    ...fileOperation('checked', 'git_status', ''),
  ]));
  await waitFor(() => expect(screen.queryByText('Branch not published')).toBeNull());
  expect(await screen.findByText('Commits match')).toBeVisible();
});

it('blocks repeat pushes across a remount and until GitHub confirms the new tip', async () => {
  const head = 'a'.repeat(40);
  let finish!: () => void, verify!: () => void;
  const sending = new Promise<void>(resolve => { finish = resolve; });
  const checking = new Promise<void>(resolve => { verify = resolve; });
  let sent = false;
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action !== 'review-git') return {};
    if (!r.overview) return { commits: [{ id: head, subject: 'Latest' }], branches: ['main'] };
    if (r.overview === 'github') {
      if (sent) await checking;
      return { githubBranch: 'main', github: {
        nameWithOwner: 'octo/demo', ref: sent ? { target: { oid: head } } : null,
        issues: { nodes: [] }, pullRequests: { nodes: [] },
      } };
    }
    return { checkout: {
      slug: 'octo/demo', branch: 'main', remote: 'origin', head, tracking: '',
      status: { repository_root: 'D:/push', branch: 'main', detached: false, upstream: null,
        ahead: 0, behind: 0, entries: [], truncated: false },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    } };
  });
  const preview = vi.spyOn(git, 'previewGitPush').mockResolvedValue({
    remote: 'origin', remoteDestination: 'https://github.com/octo/demo.git',
    branch: 'main', head, outgoingCommitCount: 1, outgoingCommits: [{ id: head, subject: 'Latest' }],
    changedPaths: ['a.js'], pathsTruncated: false, sensitivePaths: [], blockedReasons: [], preflightId: 'snapshot',
  });
  const push = vi.spyOn(git, 'pushGitBranch').mockImplementation(async () => {
    await sending;
    sent = true;
    return { remote: 'origin', branch: 'main', operation: 'push', status: 'ok' };
  });
  const show = (sessionId: string) => render(<WorkspaceGit active running={false} wide={false}
    messages={[]} scope={{ sessionId, root: 'D:/push' }} />, { wrapper: IntlTestWrapper });
  const button = () => screen.getByRole('button', { name: 'Push' });
  try {
    const original = show('a');
    await screen.findByText('Branch not published');
    fireEvent.click(button());
    const dialog = within(await screen.findByRole('group', { name: 'Review push' }));
    expect(dialog.getByText('main')).toBeVisible();
    const confirm = dialog.getByRole('button', { name: 'Push' });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(await screen.findByText('Pushing…')).toBeVisible();
    original.unmount();
    show('b');
    await screen.findByTitle('Branch not published');
    expect(screen.getByText('Pushing…')).toBeVisible();
    expect(button()).toBeDisabled();
    fireEvent.click(button());
    await act(async () => { finish(); await sending; });
    expect(button()).toBeDisabled();
    await act(async () => { verify(); await checking; });
    await screen.findByText('Commits match');
    expect(screen.queryByRole('button', { name: 'Push' })).toBeNull();
    expect(preview).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);
  } finally {
    finish();
    verify();
    preview.mockRestore();
    push.mockRestore();
  }
});

it('isolates the chat checkout and commit draft when switching project repositories with identical refs', async () => {
  const chat = { name: 'Chat', createdAt: '', updatedAt: '', messageCount: 1, sidebarPlacement: 'project' as const };
  const list = vi.spyOn(sessions, 'acpListSessions').mockResolvedValue({ nextCursor: null, sessions: [
    { ...chat, id: 'a', workingDir: 'D:/a', sidebarProjectDir: 'D:/b' },
    { ...chat, id: 'b', workingDir: 'D:/b' },
    { ...chat, id: 'other', workingDir: 'D:/other' },
  ] });
  const control = vi.spyOn(connections, 'getAcpControlClient').mockRejectedValue(Error('No linked folders'));
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action !== 'review-git') return {};
    if (r.overview === 'project') return { repository: true };
    return { checkout: {
      slug: '', branch: 'main', remote: '', head: 'aaaa111', tracking: '',
      status: { repository_root: r.scope.root, branch: 'main', detached: false, upstream: null,
        ahead: 0, behind: 0, truncated: false, commit_preflight_id: r.scope.root,
        entries: [{ path: 'same.md', index_status: 'M', worktree_status: ' ', original_path: null }] },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    } };
  });
  async function switchTo(path: string) {
    fireEvent.pointerDown(await screen.findByRole('button', { name: 'Switch repository' }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole('menuitem', { name: new RegExp(path) }));
  }
  try {
    render(<ProjectGit active wide={false} scope={{ sessionId: 'a', root: 'D:/a' }}
      draftRef={{}} initialPage="work" messages={[]} running={false} />, { wrapper: IntlTestWrapper });
    const input = await screen.findByRole('textbox', { name: 'Commit message' });
    await waitFor(() => expect(input).not.toHaveAttribute('readonly'));
    fireEvent.change(input, { target: { value: 'A only' } });
    await switchTo('D:/b');
    expect(await screen.findByRole('button', { name: 'Open chat' })).toBeVisible();
    expect(screen.queryByRole('textbox', { name: 'Commit message' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Unstage same.md' })).toBeDisabled();
    await switchTo('D:/a');
    expect(await screen.findByRole('textbox', { name: 'Commit message' })).toHaveValue('A only');
    const roots = invoke.mock.calls.map(([r]) => r.scope).filter(Boolean);
    expect(roots.some(s => s.root === 'D:/b' && s.sessionId === '')).toBe(true);
    expect(roots.every(s => s.root === 'D:/a' || (s.root === 'D:/b' && !s.sessionId))).toBe(true);
  } finally {
    control.mockRestore();
    list.mockRestore();
  }
});

it('distinguishes staged content from later edits even when the two commits match', async () => {
  const oid = 'aaa1111';
  let mixed = false;
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action !== 'review-git' || !r.overview) return {};
    if (r.overview === 'github') return {
      githubBranch: 'main',
      github: {
        nameWithOwner: 'octo/demo', defaultBranchRef: { name: 'main' },
        ref: { target: { oid } }, issues: { nodes: [] }, pullRequests: { nodes: [] },
      },
    };
    return { checkout: {
      slug: 'octo/demo', branch: 'main', remote: 'origin', head: oid, tracking: oid,
      status: {
        repository_root: 'D:/fixture', branch: 'main', detached: false, upstream: 'origin/main',
        ahead: 0, behind: 0, truncated: false, commit_preflight_id: 'snapshot',
        entries: mixed ? [
          { path: 'note.md', index_status: 'M', worktree_status: ' ', original_path: null },
          { path: 'draft.txt', index_status: '?', worktree_status: '?', original_path: null },
        ] : [{ path: 'note.md', index_status: 'M', worktree_status: 'M', original_path: null }],
      },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    } };
  });
  const opened = vi.fn();
  window.addEventListener('codebuddy:open-conversation-change', opened);
  try {
    render(<WorkspaceGit scope={{ sessionId: 'partial', root: 'D:/fixture' }}
      initialPage="work" active running={false} wide={false} messages={[]} />, { wrapper: IntlTestWrapper });
    expect(await screen.findByText('1 file partially staged')).toBeVisible();
    expect(screen.queryByText('Commits match')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Review commit.*1 file/ }));
    fireEvent.click(screen.getByRole('button', { name: 'View diff' }));
    fireEvent.click(screen.getByRole('button', { name: 'All changes' }));
    expect(opened.mock.calls.map(([event]) => event.detail)).toMatchObject([
      { range: { kind: 'staged' }, filePath: 'note.md' },
      { range: { kind: 'unstaged' }, filePath: 'note.md' },
      { range: { kind: 'uncommitted' } },
    ]);
    mixed = true;
    await waitFor(() => expect(screen.getByTitle('Refresh')).toBeEnabled());
    fireEvent.click(screen.getByTitle('Refresh'));
    expect(await screen.findByText('Selected 1 / 2')).toBeVisible();
    expect(screen.getByRole('button', { name: /Review commit.*1 file/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'View diff' })).toBeNull();
  } finally {
    window.removeEventListener('codebuddy:open-conversation-change', opened);
  }
});

it('generates on demand for the verified selection and never replaces edits with a late answer', async () => {
  let include = false;
  invoke.mockImplementation(async (r: PanelRequest) => r.action === 'review-git' && r.overview ? {
    checkout: {
      slug: '', branch: 'main', remote: '', head: 'aaaa111', tracking: '',
      status: {
        repository_root: 'D:/fixture', branch: 'main', detached: false, upstream: null,
        ahead: 0, behind: 0, truncated: false, commit_preflight_id: include ? 'both' : 'note',
        entries: [
          { path: 'tips/rain.md', index_status: 'A', worktree_status: ' ', original_path: null },
          { path: 'fee.ts', index_status: include ? 'M' : ' ', worktree_status: include ? ' ' : 'M', original_path: null },
        ],
      },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    },
  } : r.action === 'review-git' && r.range ? {
    gitFiles: r.range.kind === 'staged'
      ? [{ path: 'tips/rain.md', added: 1, removed: 0 }, ...(include ? [{ path: 'fee.ts', added: 2, removed: 1 }] : [])]
      : [{ path: 'fee.ts', added: 4, removed: 1 }],
  } : { commits: [] });
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  const stage = vi.spyOn(git, 'stageGitPaths').mockImplementation(async (_, paths) => {
    await delayed;
    include = true;
    return { stagedPaths: paths };
  });
  const commit = vi.spyOn(git, 'commitStagedGitChanges').mockResolvedValue({
    branch: 'main', commit: 'bbbb222', subject: 'Clarify rain policy and fees', committedPaths: ['tips/rain.md', 'fee.ts'],
  });
  const generate = vi.spyOn(git, 'generateCommitMessage').mockResolvedValueOnce({ message: 'Explain rain policy' })
    .mockResolvedValue({ message: 'Clarify rain policy and fees' });
  try {
    render(<WorkspaceGit scope={{ sessionId: 'suggest', root: 'D:/fixture' }}
      active running={false} wide={false} messages={[]} />, { wrapper: IntlTestWrapper });
    fireEvent.click(await screen.findByText('Uncommitted changes'));
    expect(screen.getByRole('region', { name: 'Timeline' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Commit' }));
    const field = await screen.findByRole('textbox', { name: 'Commit message' });
    const button = () => screen.getByRole('button', { name: 'Generate commit message' });
    await waitFor(() => expect(button()).toBeEnabled());
    expect(field).toHaveValue('');
    expect(generate).not.toHaveBeenCalled();
    fireEvent.click(button());
    await waitFor(() => expect(field).toHaveValue('Explain rain policy'));
    expect(generate).toHaveBeenCalledExactlyOnceWith('suggest', 'note', 'en');
    expect(stage).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: /fee\.ts.*\+4.*−1/ })).toBeVisible();
    const fee = screen.getByRole('checkbox', { name: 'Stage fee.ts' });
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(fee).toBeChecked();
    expect(fee).toBeEnabled();
    expect(field).not.toHaveAttribute('readonly');
    expect(screen.getByRole('button', { name: 'Commit locally' })).toBeDisabled();
    expect(button()).toBeDisabled();
    release();
    await waitFor(() => expect(button()).toBeEnabled());
    expect(field).toHaveValue('');
    let resolve!: (value: { message: string }) => void;
    generate.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    fireEvent.click(button());
    expect(screen.getByRole('button', { name: /Generating commit/ })).toBeDisabled();
    fireEvent.change(field, { target: { value: 'Handwritten' } });
    await act(async () => resolve({ message: 'Late result' }));
    expect(field).toHaveValue('Handwritten');
    expect(screen.queryByRole('button', { name: /generate commit message/i })).toBeNull();
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.click(button());
    await waitFor(() => expect(field).toHaveValue('Clarify rain policy and fees'));
    expect(generate).toHaveBeenLastCalledWith('suggest', 'both', 'en');
    expect(screen.getByRole('button', { name: 'Deselect all' })).toBeEnabled();
    expect(stage).toHaveBeenCalledExactlyOnceWith('suggest', ['fee.ts']);
    expect(await screen.findByRole('button', { name: /fee\.ts.*\+2.*−1/ })).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Commit locally' }));
    await waitFor(() => expect(commit).toHaveBeenCalledExactlyOnceWith('suggest', 'Clarify rain policy and fees', 'both'));
  } finally {
    generate.mockRestore();
    stage.mockRestore();
    commit.mockRestore();
  }
});

it('invalidates an expanded staged diff on external restaging and keeps the draft until the new diff loads', async () => {
  let snapshot = 'before';
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action !== 'review-git') return {};
    if (r.overview) return { checkout: {
      slug: '', branch: 'main', remote: '', head: 'aaaa111', tracking: '',
      status: {
        repository_root: 'D:/diff', branch: 'main', detached: false, upstream: null,
        ahead: 0, behind: 0, truncated: false, commit_preflight_id: snapshot,
        entries: [{ path: 'fee.txt', index_status: 'M', worktree_status: ' ', original_path: null }],
      },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    } };
    if (r.file) {
      const current = snapshot;
      if (current === 'after') await slow;
      return { data: '@@ -1 +1 @@\n-0\n+' + (current === 'before' ? '30 minutes' : '10 minutes') };
    }
    return { commits: [], gitFiles: [] };
  });
  render(<WorkspaceGit scope={{ sessionId: 'updated-diff', root: 'D:/diff' }}
    active running={false} wide={false} messages={[]} />, { wrapper: IntlTestWrapper });
  fireEvent.click(await screen.findByRole('button', { name: 'Commit' }));
  await screen.findByText(/30 minutes/);
  const message = screen.getByRole('textbox', { name: 'Commit message' });
  fireEvent.change(message, { target: { value: 'Update parking' } });
  const submit = screen.getByRole('button', { name: 'Commit locally' });
  await waitFor(() => expect(submit).toBeEnabled());
  snapshot = 'after';
  fireEvent.click(screen.getByTitle('Refresh'));
  await waitFor(() => expect(screen.queryByText(/30 minutes/)).toBeNull());
  expect(submit).toBeDisabled();
  release();
  await screen.findByText(/10 minutes/);
  expect(message).toHaveValue('Update parking');
  await waitFor(() => expect(submit).toBeEnabled());
});

it.each(['stay', 'Issues'])('keeps the last choice for each file during slow staging (%s) and commits only the verified index', async page => {
  const staged = new Set<string>();
  const files = ['fee.ts', 'tips.md', 'cart.ts'];
  invoke.mockImplementation(async (r: PanelRequest) => r.action === 'review-git' && r.overview ? {
    checkout: {
      slug: '', branch: 'main', remote: '', head: 'aaaa111', tracking: '',
      status: {
        repository_root: 'D:/burst', branch: 'main', detached: false, upstream: null,
        ahead: 0, behind: 0, truncated: false, commit_preflight_id: [...staged].join(',') || null,
        entries: files.map(path => ({
          path, index_status: staged.has(path) ? 'M' : ' ', worktree_status: staged.has(path) ? ' ' : 'M', original_path: null,
        })),
      },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    },
  } : { commits: [] });
  let release!: () => void;
  const delay = new Promise<void>(resolve => { release = resolve; });
  const stage = vi.spyOn(git, 'stageGitPaths').mockImplementation(async (_, paths) => {
    await delay;
    paths.forEach(path => staged.add(path));
    return { stagedPaths: paths };
  });
  const unstage = vi.spyOn(git, 'unstageGitPaths').mockImplementation(async (_, paths) => {
    paths.forEach(path => staged.delete(path));
    return { unstagedPaths: paths };
  });
  const commit = vi.spyOn(git, 'commitStagedGitChanges').mockResolvedValue({
    branch: 'main', commit: 'bbbb222', subject: 'Checkout', committedPaths: files.slice(1),
  });
  try {
    render(<WorkspaceGit scope={{ sessionId: 'burst', root: 'D:/burst' }}
      active running={false} wide={false} messages={[]} />, { wrapper: IntlTestWrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Commit' }));
    const [first, second, third] = screen.getAllByRole('checkbox');
    fireEvent.click(first);
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.click(first);
    expect(first).not.toBeChecked();
    expect(second).toBeChecked();
    expect(third).toBeChecked();
    expect(stage).toHaveBeenCalledExactlyOnceWith('burst', ['fee.ts']);
    expect(unstage).not.toHaveBeenCalled();
    const field = screen.getByRole('textbox', { name: 'Commit message' });
    fireEvent.change(field, { target: { value: 'Checkout' } });
    const submit = screen.getByRole('button', { name: 'Commit locally' });
    expect(submit).toBeDisabled();
    if (page === 'Issues') fireEvent.click(screen.getByRole('button', { name: 'Issues' }));
    release();
    await waitFor(() => expect(stage).toHaveBeenLastCalledWith('burst', files.slice(1)));
    if (page === 'Issues') {
      fireEvent.click(screen.getByRole('button', { name: 'Timeline' }));
      const prepare = screen.queryByRole('button', { name: 'Commit' });
      if (prepare) fireEvent.click(prepare);
    }
    const ready = screen.getByRole('button', { name: 'Commit locally' });
    await waitFor(() => expect(ready).toBeEnabled());
    expect(unstage).toHaveBeenCalledExactlyOnceWith('burst', ['fee.ts']);
    expect(screen.getByRole('textbox', { name: 'Commit message' })).toHaveValue('Checkout');
    fireEvent.click(ready);
    await waitFor(() => expect(commit).toHaveBeenCalledExactlyOnceWith('burst', 'Checkout', 'tips.md,cart.ts'));
  } finally {
    release();
    stage.mockRestore();
    unstage.mockRestore();
    commit.mockRestore();
  }
});

it('keeps a new file in place with its line count while Git reorders rows and refreshes numstat', async () => {
  let staged = false;
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action === 'read') return { document: { content: 'a\r\nb\r\n' } };
    if (r.action !== 'review-git') return {};
    if (r.range?.kind === 'staged') {
      await hold;
      return { gitFiles: [{ path: 'note.md', added: 2, removed: 0 }] };
    }
    if (!r.overview) return { commits: [] };
    const a = { path: 'a.md', index_status: '?', worktree_status: '?', original_path: null };
    const note = { ...a, path: 'note.md' };
    return { checkout: {
      slug: '', branch: 'main', remote: '', head: 'aaaa111', tracking: '',
      status: {
        repository_root: 'D:/count', branch: 'main', detached: false, upstream: null,
        ahead: 0, behind: 0, truncated: false, commit_preflight_id: staged ? 'note' : null,
        entries: staged ? [{ ...note, index_status: 'A', worktree_status: ' ' }, a] : [a, note],
      },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    } };
  });
  const stage = vi.spyOn(git, 'stageGitPaths').mockImplementation(async (_, paths) => {
    staged = true;
    return { stagedPaths: paths };
  });
  const unstage = vi.spyOn(git, 'unstageGitPaths').mockImplementation(async (_, paths) => {
    staged = false;
    return { unstagedPaths: paths };
  });
  try {
    render(<WorkspaceGit scope={{ sessionId: 'lines', root: 'D:/count' }}
      active running={false} wide={false} messages={[]} />, { wrapper: IntlTestWrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Commit' }));
    const note = await screen.findByRole('button', { name: /note\.md.*\+2/ });
    const box = screen.getByRole('checkbox', { name: 'Stage note.md' });
    fireEvent.click(box);
    await waitFor(() => expect(box).toHaveAttribute('aria-busy', 'false'));
    expect(screen.getAllByRole('checkbox')[1]).toBe(box);
    expect(note).toHaveTextContent('+2');
    release();
    fireEvent.click(box);
    await waitFor(() => expect(unstage).toHaveBeenCalledExactlyOnceWith('lines', ['note.md']));
    expect(note).toHaveTextContent('+2');
    expect(box).not.toBeChecked();
  } finally {
    release();
    stage.mockRestore();
    unstage.mockRestore();
  }
});

it('keeps nine files in one commit list and limits a filtered selection to its matches', async () => {
  const files = Array.from({ length: 9 }, (_, i) => 'note-' + i + '.md');
  invoke.mockImplementation(async (r: PanelRequest) => r.action === 'review-git' && r.overview ? {
    checkout: {
      slug: '', branch: 'main', remote: '', head: 'aaa1111', tracking: '',
      status: { repository_root: 'D:/fixture', branch: 'main', detached: false, upstream: null,
        ahead: 0, behind: 0, truncated: false, commit_preflight_id: 'original',
        entries: files.map((path, i) => ({ path, index_status: i ? ' ' : 'M',
          worktree_status: i ? 'M' : ' ', original_path: null })) },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    },
  } : { commits: [] });
  const stage = vi.spyOn(git, 'stageGitPaths').mockResolvedValue({ stagedPaths: [files[8]] });
  try {
    render(<WorkspaceGit scope={{ sessionId: 'nine', root: 'D:/fixture' }}
      active running={false} wide={false} messages={[]} />, { wrapper: IntlTestWrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Commit' }));
    expect(screen.getAllByRole('checkbox')).toHaveLength(9);
    expect(screen.getByRole('button', { name: 'Select all' })).toBeEnabled();
    fireEvent.change(screen.getByPlaceholderText('Filter files or paths'), { target: { value: 'note-8' } });
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /1 staged outside filter/ })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Generate commit message' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Select matches/ }));
    await waitFor(() => expect(stage).toHaveBeenCalledExactlyOnceWith('nine', ['note-8.md']));
  } finally {
    stage.mockRestore();
  }
});

it('shows the commit form only while files are staged and restores its draft on restaging', async () => {
  let staged = false;
  invoke.mockImplementation(async (r: PanelRequest) => r.action === 'review-git' && r.overview ? {
    checkout: {
      slug: '', branch: 'main', remote: '', head: 'aaaa111', tracking: '',
      status: {
        repository_root: 'D:/fixture', branch: 'main', detached: false, upstream: null,
        ahead: 0, behind: 0, truncated: false, commit_preflight_id: 'snapshot',
        entries: [{ path: 'README.md', index_status: staged ? 'M' : ' ', worktree_status: staged ? ' ' : 'M', original_path: null }],
      },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    },
  } : { commits: [] });
  const stage = vi.spyOn(git, 'stageGitPaths').mockImplementation(async (_, paths) => {
    staged = true;
    return { stagedPaths: paths };
  });
  const unstage = vi.spyOn(git, 'unstageGitPaths').mockImplementation(async (_, paths) => {
    staged = false;
    return { unstagedPaths: paths };
  });
  try {
    render(
      <WorkspaceGit scope={{ sessionId: 'draft-first', root: 'D:/fixture' }}
        initialPage="work" active running={false} wide={false} messages={[]} />,
      { wrapper: IntlTestWrapper }
    );
    expect(await screen.findByRole('checkbox', { name: 'Stage README.md' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Group by stage' }));
    expect(screen.getByRole('button', { name: 'Stage all' })).toBeEnabled();
    expect(screen.queryByRole('textbox', { name: 'Commit message' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Commit locally' })).toBeNull();
    expect(screen.getByRole('button', { name: 'All changes' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Stage README.md' }));
    const field = await screen.findByRole('textbox', { name: 'Commit message' });
    const submit = screen.getByRole('button', { name: 'Commit locally' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Generate commit message' })).toBeEnabled());
    expect(field).toHaveValue('');
    expect(submit).toBeDisabled();
    fireEvent.change(field, { target: { value: 'Update docs' } });
    await waitFor(() => expect(submit).toBeEnabled());
    expect(stage).toHaveBeenCalledWith('draft-first', ['README.md']);
    expect(screen.getByRole('button', { name: 'Unstage all' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Unstage README.md' }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Commit message' })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Stage all' }));
    expect(await screen.findByRole('textbox', { name: 'Commit message' })).toHaveValue('Update docs');
  } finally {
    stage.mockRestore();
    unstage.mockRestore();
  }
});

it('isolates commit drafts by chat, checkout and branch and offers recovery on a new HEAD', async () => {
  let head = 'aaaa111';
  let branch = 'main';
  let root = 'D:/fixture';
  invoke.mockImplementation(async (r: PanelRequest) => r.action === 'review-git' && r.overview ? {
    checkout: {
      slug: '', branch, remote: '', head, tracking: '',
      status: {
        repository_root: root, branch, detached: false, upstream: null,
        ahead: 0, behind: 0, truncated: false, commit_preflight_id: 'snapshot',
        entries: [{ path: 'receipt.json', index_status: 'A', worktree_status: ' ', original_path: null }],
      },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    },
  } : { commits: [] });
  const first = panel();
  fireEvent.click(screen.getByRole('button', { name: 'GitHub' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Repository details and clone' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Workspace/ }));
  const field = () => screen.findByRole('textbox', { name: 'Commit message' });
  const expectEmptyDraft = async () => {
    const input = await field();
    await waitFor(() => expect(input).not.toHaveAttribute('readonly'));
    expect(input).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Generate commit message' })).toBeEnabled();
  };
  await expectEmptyDraft();
  fireEvent.change(await field(), { target: { value: 'Draft A' } });
  first.unmount();
  const second = panel();
  fireEvent.click(screen.getByRole('button', { name: 'GitHub' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Repository details and clone' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Workspace/ }));
  await expectEmptyDraft();
  second.unmount();
  const back = panel(first.scope.sessionId);
  expect(await field()).toHaveValue('Draft A');
  back.unmount();
  branch = 'feature/a';
  const topic = panel(first.scope.sessionId);
  await expectEmptyDraft();
  fireEvent.change(await field(), { target: { value: 'Draft B' } });
  topic.unmount();
  root = 'D:/another';
  const other = panel(first.scope.sessionId);
  await expectEmptyDraft();
  other.unmount();
  root = 'D:/fixture';
  branch = 'main';
  head = 'bbbb222';
  panel(first.scope.sessionId);
  expect(await field()).toHaveValue('');
  expect(await field()).toHaveAttribute('readonly');
  fireEvent.change(await field(), { target: { value: 'x' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Restore draft' }));
  expect(await field()).toHaveValue('Draft A');
});

it('opens the active conflict without staging it and keeps abort preview read-only', async () => {
  invoke.mockImplementation(async (r: PanelRequest) => r.action === 'review-git' && r.overview ? {
    checkout: {
      slug: '', branch: 'topic', remote: '', head: 'aaa1111', tracking: '',
      status: { repository_root: 'D:/fixture', branch: 'topic', detached: false, upstream: null,
        ahead: 0, behind: 0, truncated: false,
        entries: [{path: 'draft.txt', index_status: 'U', worktree_status: 'U', original_path: null}] },
      conflicts: { has_conflicts: true, operation: 'merge', total_conflicts: 1, truncated: false,
        conflicts: [{path: 'draft.txt', code: 'UU', kind: 'both_modified', stages: [1,2,3]}] },
    },
  } : { commits: [] });
  const open = vi.fn();
  const stage = vi.spyOn(git, 'stageGitPaths').mockResolvedValue({ stagedPaths: ['draft.txt'] });
  const abort = vi.spyOn(git, 'abortGitConflict');
  const preview = vi.spyOn(git, 'previewGitConflictAbort').mockResolvedValue({
    operation: 'merge', head: 'aaa1111', changedPaths: ['draft.txt'], conflictedPaths: ['draft.txt'],
    workingDiff: '+draft', stagedDiff: '-before', workingDiffTruncated: false, stagedDiffTruncated: false,
    blockedReasons: [], preflightId: 'snapshot',
  });
  window.addEventListener('codebuddy:open-workspace-file', open);
  try {
    render(<WorkspaceGit scope={{ sessionId: 'conflict', root: 'D:/fixture' }}
      active running={false} wide={false} messages={[]} />, { wrapper: IntlTestWrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Open file draft.txt' }));
    expect(screen.getAllByText('draft.txt')).toHaveLength(1);
    expect(open.mock.calls[0][0].detail).toEqual({ sessionId: 'conflict', filePath: 'draft.txt' });
    fireEvent.click(screen.getByRole('button', { name: 'Abort' }));
    const dialog = within(await screen.findByRole('group', { name: 'Abort operation' }));
    expect(dialog.getByText('draft.txt')).toBeVisible();
    fireEvent.click(dialog.getByText('Working tree'));
    expect(dialog.getByText('+draft')).toBeVisible();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(abort).not.toHaveBeenCalled();
    expect(stage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Stage' }));
    await waitFor(() => expect(stage).toHaveBeenCalledExactlyOnceWith('conflict', ['draft.txt']));
  } finally {
    window.removeEventListener('codebuddy:open-workspace-file', open);
    stage.mockRestore();
    preview.mockRestore();
    abort.mockRestore();
  }
});

it('offers unstage only for the unrelated path and does not retry a merge', async () => {
  invoke.mockImplementation(async (r: PanelRequest) => r.action === 'review-git' && r.overview ? {
    checkout: {
      slug: '', branch: 'main', remote: '', head: 'aaa1111', tracking: '',
      status: { repository_root: 'D:/fixture', branch: 'main', detached: false, upstream: null,
        ahead: 0, behind: 0, truncated: false,
        entries: ['resolution.txt', 'normal.txt'].map(path =>
          ({ path, index_status: 'M', worktree_status: ' ', original_path: null })) },
      conflicts: { has_conflicts: false, operation: 'merge', total_conflicts: 0, truncated: false, conflicts: [] },
    },
  } : { commits: [{ id: 'aaa1111', subject: 'Base' }] });
  const resume = vi.spyOn(git, 'continueGitConflict').mockRejectedValue(new Error(
    'Unrelated staged changes outside the conflict. Stop and preserve them before continuing or aborting: normal.txt'
  ));
  const unstage = vi.spyOn(git, 'unstageGitPaths').mockRejectedValue(new Error('stale'));
  try {
    render(<IntlProvider locale="zh-CN">
      <WorkspaceGit scope={{ sessionId: 'conflict', root: 'D:/fixture' }} draftRef={{}}
        active running={false} wide={false} messages={[]} />
    </IntlProvider>);
    fireEvent.click(await screen.findByRole('button', { name: '继续' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('请先核对暂存内容与磁盘文件');
    expect(unstage).not.toHaveBeenCalled();
    fireEvent.click(within(alert).getByRole('button', { name: /取消暂存.*normal.txt/ }));
    expect(unstage).toHaveBeenCalledExactlyOnceWith('conflict', ['normal.txt']);
    expect(resume).toHaveBeenCalledTimes(1);
  } finally {
    resume.mockRestore();
    unstage.mockRestore();
  }
});

it('protects both copies in conflict recovery and offers restaging only for the resolution', async () => {
  invoke.mockImplementation(async (r: PanelRequest) => r.action === 'review-git' && r.overview ? {
    checkout: {
      slug: '', branch: 'main', remote: '', head: 'aaa1111', tracking: '',
      status: { repository_root: 'D:/fixture', branch: 'main', detached: false, upstream: null,
        ahead: 0, behind: 0, truncated: false,
        entries: [['resolution.txt', 'M', 'M'], ['note.txt', 'A', 'D'], ['hours.txt', 'M', 'M']].map(
          ([path, index_status, worktree_status]) => ({ path, index_status, worktree_status, original_path: null })) },
      conflicts: { has_conflicts: false, operation: 'merge', total_conflicts: 0, truncated: false,
        conflicts: [], resolution_paths: ['resolution.txt'] },
    },
  } : { commits: [{ id: 'aaa1111', subject: 'Base' }] });
  const resume = vi.spyOn(git, 'continueGitConflict').mockRejectedValue(new Error(
    'Unrelated staged changes outside the conflict. Stop and preserve them before continuing or aborting: note.txt, hours.txt'
  ));
  const stage = vi.spyOn(git, 'stageGitPaths').mockResolvedValue({ stagedPaths: ['resolution.txt'] });
  try {
    render(<IntlProvider locale="zh-CN">
      <WorkspaceGit scope={{ sessionId: 'conflict', root: 'D:/fixture' }} draftRef={{}}
        active running={false} wide={false} messages={[]} />
    </IntlProvider>);
    fireEvent.click(await screen.findByRole('button', { name: '更新暂存' }));
    expect(stage).toHaveBeenCalledExactlyOnceWith('conflict', ['resolution.txt']);
    await waitFor(() => expect(screen.getByRole('button', { name: '继续' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '继续' }));
    fireEvent.click(await screen.findByRole('button', { name: '核对已暂存文件' }));
    await screen.findByText(/暂存版与工作区不同/);
    expect(screen.queryByRole('button', { name: /取消.*暂存|暂存全部/ })).toBeNull();
    expect(screen.getAllByRole('button', { name: /更新暂存/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: '更新暂存 resolution.txt' })).toBeVisible();
  } finally {
    stage.mockRestore();
    resume.mockRestore();
  }
});

it('explains disk exhaustion on commit, keeps the draft and never retries automatically', async () => {
  invoke.mockImplementation(async (r: PanelRequest) => r.action === 'review-git' && r.overview ? {
    checkout: {
      slug: '', branch: 'main', remote: '', head: 'aaaa111', tracking: '',
      status: {
        repository_root: 'D:/fixture', branch: 'main', detached: false, upstream: null,
        ahead: 0, behind: 0, truncated: false, commit_preflight_id: 'snapshot',
        entries: [{ path: 'receipt.json', index_status: 'A', worktree_status: ' ', original_path: null }],
      },
      conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
    },
  } : { commits: [{ id: 'aaaa111', subject: 'Initial' }] });
  const commit = vi.spyOn(git, 'commitStagedGitChanges')
    .mockRejectedValueOnce(new Error('ENOSPC: no space left on device, write'))
    .mockRejectedValueOnce(new Error('Commit author missing'));
  try {
    const draftRef = {};
    const workingTree = (
      <IntlProvider locale="zh-CN">
        <WorkspaceGit scope={{ sessionId: 'disk-full', root: 'D:/fixture' }}
          draftRef={draftRef} active running={false} wide={false} messages={[]} />
      </IntlProvider>
    );
    const view = render(workingTree);
    fireEvent.click(await screen.findByRole('button', { name: '仓库详情与克隆' }));
    fireEvent.click(await screen.findByRole('button', { name: /^工作区/ }));
    const field = screen.getByPlaceholderText('简述这次改动');
    fireEvent.change(field, { target: { value: '新增小票' } });
    const submit = screen.getByRole('button', { name: '提交到本地' });
    fireEvent.click(submit);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('磁盘空间不足');
    expect(alert).not.toHaveTextContent('ENOSPC');
    expect(field).toHaveValue('新增小票');
    expect(commit).toHaveBeenCalledTimes(1);
    fireEvent.click(submit);
    expect(await screen.findByRole('alert')).toHaveTextContent('Commit author missing');
    // The right pane unmounts its contents when the collapse animation ends.
    view.rerender(<></>);
    view.rerender(workingTree);
    fireEvent.click(await screen.findByRole('button', { name: '仓库详情与克隆' }));
    fireEvent.click(await screen.findByRole('button', { name: /^工作区/ }));
    expect(await screen.findByRole('textbox', { name: '提交说明' })).toHaveValue('新增小票');
    expect(commit).toHaveBeenCalledTimes(2);
    expect(window.electron.newTaskDraft).not.toHaveBeenCalledWith(
      expect.objectContaining({ action: 'update', patch: { text: '' } })
    );
    commit.mockResolvedValueOnce({ branch: 'main', commit: 'bbbb222', subject: '新增小票', committedPaths: ['receipt.json'] });
    fireEvent.click(screen.getByRole('button', { name: '提交到本地' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: '提交说明' })).toHaveValue(''));
    expect(window.electron.newTaskDraft).toHaveBeenLastCalledWith({
      action: 'update', key: expect.stringMatching(/^git-commit:/), patch: { text: '' }, expectedText: expect.any(String),
    });
  } finally {
    commit.mockRestore();
  }
});

it('restores a repository draft only in its own chat until explicitly dismissed', async () => {
  const old = window.electron;
  window.electron = { ...old, githubProjects: vi.fn().mockResolvedValue({ login: 'alice', repos: ['alice/book'] }) };
  try {
    const first = panel();
    fireEvent.click(screen.getByRole('button', { name: 'GitHub' }));
    fireEvent.click(await screen.findByText('Link existing repository'));
    const url = 'https://github.com/alice/book.git';
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: url } });
    expect(await screen.findByRole('button', { name: 'alice/book', pressed: true })).toBeVisible();
    first.unmount();
    const other = panel();
    fireEvent.click(screen.getByRole('button', { name: 'GitHub' }));
    await screen.findByText('Link existing repository');
    expect(screen.queryByDisplayValue(url)).toBeNull();
    other.unmount();
    panel(first.scope.sessionId);
    fireEvent.keyDown(await screen.findByDisplayValue(url), { key: 'Escape' });
    fireEvent.click(await screen.findByText('Link existing repository'));
    expect(await screen.findByRole('textbox')).toHaveValue('');
  } finally { window.electron = old; }
});

it('initializes Git only on the selected local directory without requesting network access', async () => {
  const network = vi.mocked(window.electron.requestNetworkAccess).mockClear();
  const view = panel();
  try {
    fireEvent.click(screen.getByRole('button', { name: 'GitHub' }));
    const initialize = await screen.findByText('Initialize local Git repository');
    fireEvent.click(initialize);
    expect(invoke).toHaveBeenCalledWith(expect.objectContaining({
      scope: view.scope, action: 'github-publish', mode: 'local', slug: '',
    }));
    expect(network).not.toHaveBeenCalled();
  } finally {
    view.unmount();
  }
});

it('reports an empty repository check without claiming a failed refresh succeeded', async () => {
  const view = panel();
  fireEvent.click(screen.getByRole('button', { name: 'GitHub' }));
  await screen.findByText('Link existing repository');
  const refresh = screen.getByRole('button', { name: 'Refresh' });
  fireEvent.click(refresh);
  await screen.findByText('Checked · No Git repository');
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action === 'review-git') throw Error('read failed');
    return {};
  });
  fireEvent.click(refresh);
  await screen.findByText('Cannot read this repository');
  expect(screen.queryByText('Checked · No Git repository')).toBeNull();
  view.unmount();
});

it('rechecks the local receipt when a closed link form finishes and on refresh', async () => {
  let check!: () => void, retry!: () => void;
  const receipt = new Promise<void>(resolve => { check = resolve; });
  const linking = new Promise<void>(resolve => { retry = resolve; });
  let pending: string | undefined;
  let complete!: () => void;
  const result = new Promise<void>(resolve => { complete = resolve; });
  const old = window.electron;
  window.electron = { ...old, githubCliStatus: vi.fn().mockResolvedValue({ state: 'connected', login: 'alice' }) };
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action === 'github-publish') {
      await (r.mode === 'retry' ? linking : result);
      pending = r.slug;
      return { githubLink: { pending } };
    }
    if (r.action === 'github-link-status') {
      await receipt;
      return { githubLink: { pending } };
    }
    return {};
  });
  const draftRef = {};
  const show = () => render(<WorkspaceGit scope={{ sessionId: 'a', root: 'D:/link' }}
    draftRef={draftRef} active running={false} wide={false} messages={[]} />, { wrapper: IntlTestWrapper });
  try {
    const first = show();
    await screen.findByText('No Git repository in this workspace');
    expect(screen.queryByText('Create private repository')).toBeNull();
    await act(async () => { check(); await receipt; });
    fireEvent.click(await screen.findByText('Create private repository'));
    const name = screen.getByPlaceholderText('Repository name');
    await waitFor(() => expect(name.closest('label')).toHaveTextContent('alice/'));
    fireEvent.change(name, { target: { value: 'demo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create and link' }));
    expect(invoke).toHaveBeenCalledWith(expect.objectContaining({
      action: 'github-publish', mode: 'create', slug: 'alice/demo',
    }));
    first.unmount();
    const second = show();
    await screen.findByText('No Git repository in this workspace');
    expect(screen.queryByText('Create private repository')).toBeNull();
    expect(screen.queryByText('Link existing repository')).toBeNull();
    expect(screen.queryByDisplayValue('demo')).toBeNull();
    await act(async () => { complete(); await result; });
    fireEvent.click(await screen.findByText('Retry linking'));
    second.unmount();
    show();
    await screen.findByText('No Git repository in this workspace');
    expect(screen.queryByText('Create private repository')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry linking' })?.matches(':enabled')).toBeFalsy();
    await act(async () => { retry(); await linking; });
    expect(await screen.findByRole('button', { name: 'Retry linking' })).toBeEnabled();
    expect(invoke.mock.calls.filter(([r]) => r.action === 'github-publish')).toHaveLength(2);
    pending = undefined;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await screen.findByText('Create private repository');
  } finally { window.electron = old; }
});

it('keeps the actual clone result after closing its panel without opening another chat', async () => {
  const old = window.electron;
  let complete!: (value: string) => void;
  const result = new Promise<string>(resolve => { complete = resolve; });
  const open = vi.fn();
  window.electron = {
    ...old, githubProjects: vi.fn().mockResolvedValue({ login: 'alice', repos: ['alice/test'] }),
    githubClone: vi.fn(() => result),
  };
  const panel = () => render(<IntlProvider locale="zh-CN"><GitHubProjectButton onOpen={open} /></IntlProvider>);
  try {
    const first = panel();
    fireEvent.click(screen.getByRole('button', { name: '从 GitHub 克隆' }));
    fireEvent.click(await screen.findByRole('button', { name: 'alice/test' }));
    fireEvent.click(screen.getByRole('button', { name: '克隆' }));
    first.unmount();
    panel();
    expect(screen.getByRole('status')).toHaveTextContent('正在克隆');
    await act(async () => { complete('D:/fixture/test-2'); await result; });
    expect(screen.getByRole('status')).toHaveTextContent('test-2');
    expect(screen.getByRole('button', { name: '打开项目' })).toBeEnabled();
    expect(window.electron.githubClone).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '关闭提示' }));
  } finally {
    window.electron = old;
  }
});

it('keeps another chat’s unsubmitted clone URL when dismissing a background result', async () => {
  const old = window.electron;
  window.electron = {
    ...old, githubProjects: vi.fn().mockResolvedValue({ login: 'alice', repos: ['alice/test'] }),
    githubClone: vi.fn().mockResolvedValue('D:/fixture/test'),
  };
  const draft = {};
  const show = (saved?: typeof draft) => render(
    <IntlProvider locale="zh-CN"><GitHubProjectButton draft={saved} /></IntlProvider>
  );
  try {
    const other = show(draft);
    fireEvent.click(screen.getByRole('button', { name: '从 GitHub 克隆' }));
    const url = 'https://github.com/alice/book.git';
    fireEvent.change(screen.getByRole('textbox'), { target: { value: url } });
    other.unmount();
    const source = show();
    fireEvent.click(screen.getByRole('button', { name: '从 GitHub 克隆' }));
    fireEvent.click(await screen.findByRole('button', { name: 'alice/test' }));
    fireEvent.click(screen.getByRole('button', { name: '克隆' }));
    await screen.findByRole('button', { name: '打开项目' });
    source.unmount();
    const restored = show(draft);
    fireEvent.click(screen.getByRole('button', { name: '关闭提示' }));
    expect(screen.getByRole('textbox')).toHaveValue(url);
    restored.unmount();
    show(draft);
    expect(screen.getByRole('textbox')).toHaveValue(url);
    expect(window.electron.githubClone).toHaveBeenCalledTimes(1);
  } finally { window.electron = old; }
});

it('opens the clone form immediately but does not list repositories when offline', async () => {
  const old = window.electron;
  const githubProjects = vi.fn();
  window.electron = {
    ...old, githubProjects,
    requestNetworkAccess: vi.fn().mockResolvedValue(false),
    getSetting: vi.fn().mockResolvedValue(false),
  };
  try {
    render(<IntlProvider locale="zh-CN"><GitHubProjectButton /></IntlProvider>);
    fireEvent.click(screen.getByRole('button', { name: '从 GitHub 克隆' }));
    expect(screen.getByRole('textbox')).toBeVisible();
    expect(await screen.findByRole('alert')).toHaveTextContent('联网已关闭');
    expect(githubProjects).not.toHaveBeenCalled();
  } finally { window.electron = old; }
});

it('drops old repository pages and ignores in-flight responses when the GitHub account changes', async () => {
  const old = window.electron;
  let changed!: () => void;
  let finish!: (page: { login: string; repos: string[] }) => void;
  const githubProjects = vi.fn()
    .mockResolvedValueOnce({ login: 'alice', repos: Array.from({ length: 50 }, (_, i) => 'alice/repo-' + i) })
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ login: 'bob', repos: ['bob/book'] });
  window.electron = {
    ...old, githubProjects,
    on: (channel, listener) => {
      if (channel === 'github-account-changed') changed = () => listener({} as IpcRendererEvent);
    },
  };
  try {
    render(<IntlProvider locale="zh-CN"><GitHubProjectButton /></IntlProvider>);
    fireEvent.click(screen.getByRole('button', { name: '从 GitHub 克隆' }));
    fireEvent.click(await screen.findByRole('button', { name: '加载更多' }));
    await waitFor(() => expect(githubProjects).toHaveBeenLastCalledWith(2));
    act(() => changed());
    expect(await screen.findByRole('button', { name: 'bob/book' })).toBeVisible();
    await act(async () => finish({ login: 'alice', repos: ['alice/late'] }));
    expect(screen.queryByRole('button', { name: /^alice\// })).toBeNull();
    expect(githubProjects).toHaveBeenLastCalledWith(1);
  } finally { window.electron = old; }
});

it('leaves the clone form when opening the completed project without changing chats', async () => {
  const old = window.electron;
  const open = vi.fn();
  window.electron = {
    ...old, githubProjects: vi.fn().mockResolvedValue({ login: 'alice', repos: ['alice/test'] }),
    githubClone: vi.fn().mockResolvedValue('D:/fixture/test-3'),
  };
  try {
    render(<IntlProvider locale="zh-CN"><GitHubProjectButton onOpen={open} /></IntlProvider>);
    fireEvent.click(screen.getByRole('button', { name: '从 GitHub 克隆' }));
    fireEvent.click(await screen.findByRole('button', { name: 'alice/test' }));
    fireEvent.click(screen.getByRole('button', { name: '克隆' }));
    fireEvent.click(await screen.findByRole('button', { name: '打开项目' }));
    expect(open).toHaveBeenCalledWith('D:/fixture/test-3');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: '克隆' })).toBeNull();
    expect(window.electron.githubClone).toHaveBeenCalledTimes(1);
  } finally { window.electron = old; }
});

it('explains disk exhaustion during a clone and leaves the URL ready to retry', async () => {
  const old = window.electron;
  window.electron = {
    ...old,
    githubProjects: vi.fn().mockResolvedValue({ login: 'alice', repos: ['alice/test'] }),
    githubClone: vi.fn().mockRejectedValueOnce(new Error("Error invoking remote method 'github-clone': Error: ENOSPC: disk full"))
      .mockResolvedValueOnce('D:/fixture/test'),
  };
  try {
    render(<IntlProvider locale="zh-CN"><GitHubProjectButton /></IntlProvider>);
    fireEvent.click(screen.getByRole('button', { name: '从 GitHub 克隆' }));
    fireEvent.click(await screen.findByRole('button', { name: 'alice/test' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '克隆' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('磁盘空间不足');
    expect(screen.getByRole('textbox')).toHaveValue('alice/test');
    fireEvent.click(screen.getByRole('button', { name: '克隆' }));
    expect(await screen.findByRole('button', { name: '打开项目' })).toBeEnabled();
    expect(window.electron.githubClone).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: '关闭提示' }));
  } finally {
    window.electron = old;
  }
});

it('keeps history mounted when opening the branch picker or refreshing the same checkout', async () => {
  let head = 'aaaa111';
  let delay = false;
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  let requests = 0;
  invoke.mockImplementation(async (r: PanelRequest) => {
    if (r.action !== 'review-git') return {};
    if (r.range) return r.file ? { patch: '' } : {
      gitFiles: ['one.md', 'two.md'].map(path => ({ path, added: 2, removed: 0 })),
    };
    if (!r.overview) {
      requests++;
      if (delay) return new Promise(() => {});
      return { branches: ['main', 'topic'], commits: [{ id: head, subject: 'Original revision' }] };
    }
    await waiting;
    return {
      checkout: {
        slug: '', branch: 'main', remote: '', head, tracking: '',
        status: {
          repository_root: 'D:/fixture', branch: 'main', detached: false, upstream: null,
          ahead: 0, behind: 0, entries: [], truncated: false,
        },
        conflicts: {
          has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [],
        },
      },
    };
  });
  panel();
  fireEvent.click(screen.getByRole('button', { name: 'GitHub' }));
  await waitFor(() => expect(requests).toBe(1));
  expect(screen.queryByText('Original revision')).toBeNull();
  release();
  expect(await screen.findByRole('region', { name: 'Timeline' })).toBeVisible();
  const original = await screen.findByText('Original revision');
  expect(requests).toBe(1);
  const list = original.closest('.wg-pane')!;
  fireEvent.scroll(list, { target: { scrollTop: 245 } });
  fireEvent.click(original);
  const file = await screen.findByText('two.md');
  fireEvent.click(file);
  for (const tab of ['PR & checks', 'Issues', 'Workspace']) {
    if (tab === 'Workspace') fireEvent.click(screen.getByRole('button', { name: 'Repository details and clone' }));
    fireEvent.click(screen.getByRole('button', { name: tab }));
    expect(file).not.toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Timeline' }));
    expect(file).toBeVisible();
    expect(file.closest('button')).toHaveAttribute('aria-pressed', 'true');
  }
  fireEvent.click(screen.getByRole('button', { name: 'Back to timeline' }));
  let row = await screen.findByText('Original revision');
  expect(row.closest('.wg-pane')?.scrollTop).toBe(245);
  const oldElectron = window.electron;
  try {
    window.electron = { ...oldElectron, githubProjects: vi.fn().mockResolvedValue({ login: 'alice', repos: [] }) };
    fireEvent.click(screen.getByRole('button', { name: 'Repository details and clone' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clone from GitHub' }));
    fireEvent.keyDown(await screen.findByRole('textbox', { name: 'Search or paste a GitHub URL' }), { key: 'Escape' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Clone from GitHub' })).toHaveFocus());
    row = screen.getByText('Original revision');
    expect(row.closest('.wg-pane')?.scrollTop).toBe(245);
  } finally {
    window.electron = oldElectron;
  }
  delay = true;
  fireEvent.click(screen.getByRole('button', { name: 'main' }));
  expect(await screen.findByRole('dialog', { name: 'Branches' })).toHaveTextContent('topic');
  expect(row).toBeVisible();
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByTitle('Refresh'));
  await waitFor(() => expect(screen.getByTitle('Refresh')).toBeEnabled());
  expect(row).toBeVisible();
  head = 'bbbb222';
  fireEvent.click(screen.getByTitle('Refresh'));
  await waitFor(() => expect(screen.queryByText('Original revision')).toBeNull());
});

it('keeps the new GitHub panel separate from files and conversation changes', () => {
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

it('bounds large Git lists and restores the workspace after leaving the tab', async () => {
  const entries = Array.from({ length: 500 }, (_, i) => ({
    path: 'item-' + i, index_status: ' ', worktree_status: 'M', original_path: null,
  }));
  invoke.mockImplementation(async () => ({ checkout: {
    slug: '', branch: 'main', remote: '', head: 'aaaa111', tracking: '',
    status: { repository_root: 'D:/fixture', branch: 'main', detached: false, upstream: null,
      ahead: 0, behind: 0, truncated: false, entries },
    conflicts: { has_conflicts: false, operation: 'none', total_conflicts: 0, truncated: false, conflicts: [] },
  }}));
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  try {
    const view = (active: boolean) => <WorkspaceGit scope={{sessionId:'long', root:'D:/fixture'}}
      initialPage="work" active={active} running={false} wide={false} messages={[]} />;
    const {container, rerender} = render(view(true), { wrapper: IntlTestWrapper });
    await screen.findByText('item-0');
    const list = () => container.querySelector('.wg-selection-list')!;
    fireEvent.scroll(list(), { target: {scrollTop: 1280} });
    rerender(view(false));
    rerender(view(true));
    expect(list().scrollTop).toBe(1280);
    expect(container.querySelectorAll('.wg-file').length).toBeLessThan(100);
  } finally {
    vi.unstubAllGlobals();
  }
});
