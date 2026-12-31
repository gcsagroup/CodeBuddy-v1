import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { IntlTestWrapper } from '../i18n/test-utils';
import * as codePreview from './WorkspaceCodePreview';
import { WorkspaceChanges } from './WorkspaceChanges';
import type { Message } from '../types/message';

it('keeps the staged review reachable alongside unrelated working changes', async () => {
  const previous = window.electron.workspacePanel;
  const opened = vi.fn();
  window.addEventListener('codebuddy:open-conversation-change', opened);
  window.electron.workspacePanel = vi.fn().mockResolvedValue({
    gitFiles: [{ path: 'other.txt', added: 1, removed: 1 }], stagedCount: 1,
  });
  try {
    render(<WorkspaceChanges sessionId="parent" workspaceRoot="/fixture" messages={[]}
      selection={{range:{kind:'uncommitted'}}}/>, {wrapper:IntlTestWrapper});
    expect(await screen.findByRole('button', { name: /other.txt/ })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Review staged files (1)' }));
    expect(opened.mock.calls[0][0].detail).toEqual({sessionId:'parent', range:{kind:'staged'}});
  } finally {
    window.removeEventListener('codebuddy:open-conversation-change', opened);
    window.electron.workspacePanel = previous;
  }
});

const metadata = { agentVisible: true, userVisible: true };
const user = (id: string): Message => ({
  id,
  created: 10,
  role: 'user',
  metadata,
  content: [{ type: 'text', text: `Request ${id}` }],
});
const edit = (id: string, before: string | null, after: string): Message[] => [
  {
    id: `request:${id}`,
    created: 11,
    role: 'assistant',
    metadata,
    content: [
      {
        type: 'toolRequest',
        id,
        metadata: { extensionName: 'harness' },
        toolCall: {
          status: 'success',
          value: { name: 'write', arguments: { file_path: '/fixture/app.py' } },
        },
      },
    ],
  },
  {
    id: `result:${id}`,
    created: 12,
    role: 'user',
    metadata,
    content: [
      {
        type: 'toolResponse',
        id,
        toolResult: {
          status: 'success',
          value: {
            structuredContent: {
              path: '/fixture/app.py',
              operation: 'update',
              before,
              after,
            },
          },
        },
      },
    ],
  },
];

// Syntax highlighting can split a single displayed line into several tokens.
const diffText = (text: string) => (_: string, element: globalThis.Element | null) =>
  element?.matches('[data-diff-kind] > span:last-child') === true && element.textContent?.trimEnd() === text;

it('defaults to the latest change and allows folding without mixing earlier records', () => {
  const a = edit('a', 'old\n', 'first\n');
  const b = edit('b', 'first\n', 'second\n');
  const messages = [user('first'), a[0], user('second'), ...b, a[1]];
  render(<WorkspaceChanges sessionId="parent" workspaceRoot="/fixture" messages={messages} />, {
    wrapper: IntlTestWrapper,
  });
  expect(screen.getByText('Last turn')).toBeVisible();
  expect(screen.getByText(diffText('+second'))).toBeVisible();
  expect(screen.queryByText(diffText('+first'))).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:/app.py/}));
  expect(screen.queryByText(diffText('+second'))).toBeNull();
});

it('shows the earlier saved diff without reading or substituting the current file', () => {
  const read = vi.fn();
  window.electron.readWorkspaceFile = read;
  const messages = [
    user('first'),
    ...edit('a', 'old\n', 'first\n'),
    user('second'),
    ...edit('b', 'first\n', 'second\n'),
  ];
  render(
    <WorkspaceChanges
      sessionId="parent"
      messages={messages}
      selection={{ turnId: 'first', filePath: '/fixture/app.py' }}
    />,
    { wrapper: IntlTestWrapper }
  );
  expect(screen.getByText(diffText('+first'))).toBeVisible();
  expect(screen.queryByText(diffText('+second'))).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it('reports a missing historical basis instead of showing a false zero-line diff', () => {
  const messages = [user('first'), ...edit('a', null, 'new\n')];
  render(
    <WorkspaceChanges
      sessionId="parent"
      messages={messages}
      selection={{ turnId: 'first', filePath: '/fixture/app.py' }}
    />,
    { wrapper: IntlTestWrapper }
  );
  expect(
    screen.getByText('A file modification was recorded, but its historical diff is unavailable.')
  ).toBeVisible();
  expect(screen.queryByText('+0')).toBeNull();
});

it('selects one exact operation among repeated edits to the same file in the same turn', () => {
  const messages = [
    user('first'),
    ...edit('a', 'old\n', 'first\n'),
    ...edit('b', 'first\n', 'second\n'),
  ];
  const view = render(
    <WorkspaceChanges
      sessionId="operation"
      messages={messages}
      selection={{ toolCallId: 'a', filePath: '/fixture/app.py' }}
    />,
    { wrapper: IntlTestWrapper }
  );
  expect(screen.getByText(diffText('+first'))).toBeVisible();
  expect(screen.queryByText(diffText('+second'))).toBeNull();
  view.rerender(
    <IntlTestWrapper>
      <WorkspaceChanges
        sessionId="operation"
        messages={messages}
        selection={{ toolCallId: 'b', filePath: '/fixture/app.py' }}
      />
    </IntlTestWrapper>
  );
  expect(screen.getByText(diffText('+second'))).toBeVisible();
  expect(screen.queryByText('-old')).toBeNull();
});

it('never replaces a missing operation diff with a neighbouring receipt or the current file', () => {
  const read = vi.fn();
  window.electron.readWorkspaceFile = read;
  const messages = [
    user('first'),
    ...edit('a', null, 'first\n'),
    ...edit('b', 'first\n', 'second\n'),
  ];
  const view = render(
    <WorkspaceChanges
      sessionId="operation-gap"
      messages={messages}
      selection={{ toolCallId: 'a', filePath: '/fixture/app.py' }}
    />,
    { wrapper: IntlTestWrapper }
  );
  expect(screen.getByText('No historical diff was returned for this operation.')).toBeVisible();
  expect(screen.queryByText(diffText('+second'))).toBeNull();
  view.rerender(
    <IntlTestWrapper>
      <WorkspaceChanges
        sessionId="operation-gap"
        messages={[]}
        selection={{ toolCallId: 'a', filePath: '/fixture/app.py' }}
      />
    </IntlTestWrapper>
  );
  expect(
    screen.getByText('This change is no longer present in the conversation records.')
  ).toBeVisible();
  expect(read).not.toHaveBeenCalled();
});

it('does not attribute an earlier edit to a later chat-only turn', () => {
  const messages = [user('first'), ...edit('a','old','updated'), user('chat')];
  render(<WorkspaceChanges sessionId="parent" messages={messages} />, { wrapper: IntlTestWrapper });
  expect(screen.getByText('No recorded file changes yet.')).toBeVisible();
  expect(screen.queryByText(diffText('+updated'))).toBeNull();
});

it('keeps a staged deletion and an untracked replacement at the same path independent', async () => {
  const previous = window.electron.workspacePanel;
  window.electron.workspacePanel = vi.fn().mockResolvedValueOnce({
    gitFiles: [{path:'draft.txt', added:0, removed:1}, {path:'draft.txt', added:0, removed:0, untracked:true}],
  }).mockResolvedValueOnce({data:'@@ -1 +0,0 @@\n-old'});
  try {
    render(<WorkspaceChanges sessionId="parent" workspaceRoot="/fixture" messages={[]}
      selection={{range:{kind:'uncommitted'}}}/>, {wrapper:IntlTestWrapper});
    const rows = await screen.findAllByRole('button', {name:/draft.txt/});
    const wrap = screen.getByRole('button', { name: 'Wrap lines' });
    expect(wrap).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(wrap);
    expect(wrap).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(rows[0]);
    expect(rows[0]).toHaveAttribute('aria-expanded', 'true');
    expect(rows[1]).toHaveAttribute('aria-expanded', 'false');
    expect(await screen.findByText(diffText('-old'))).toBeVisible();
  } finally { window.electron.workspacePanel = previous; }
});

it('shows Git files separately and loads the selected patch only after expansion', async () => {
  const previous = window.electron.workspacePanel;
  const read = vi.fn().mockResolvedValueOnce({
    gitFiles: [{path:'src/item.ts',added:1,removed:1}],
  }).mockResolvedValueOnce({data:'@@ -1 +1 @@\n-old\n+staged'});
  window.electron.workspacePanel = read;
  try {
    render(<WorkspaceChanges sessionId="parent" workspaceRoot="/fixture" messages={[]}
      selection={{range:{kind:'staged'}}}/>, {wrapper:IntlTestWrapper});
    const row = await screen.findByRole('button',{name:/item.ts/});
    expect(screen.getByRole('button', { name: 'Wrap lines' })).toHaveAttribute('aria-pressed', 'false');
    expect(read).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(diffText('+staged'))).toBeNull();
    fireEvent.click(row);
    expect(await screen.findByText(diffText('+staged'))).toBeVisible();
    expect(read).toHaveBeenLastCalledWith(expect.objectContaining({file:'src/item.ts',range:{kind:'staged'}}));
  } finally { window.electron.workspacePanel = previous; }
});

it('restores the review offset only after the reopened Git patch is laid out', async () => {
  const previous = window.electron.workspacePanel;
  const list = { gitFiles: [{ path: 'note.txt', added: 1, removed: 0 }] };
  const patch = { data: '@@ -0,0 +1 @@\n+restored' };
  let release!: (value: typeof patch) => void;
  const pending = new Promise<typeof patch>(resolve => { release = resolve; });
  window.electron.workspacePanel = vi.fn().mockResolvedValueOnce(list).mockResolvedValueOnce(patch)
    .mockResolvedValueOnce(list).mockReturnValueOnce(pending);
  const review = { selection: { range: { kind: 'staged' as const } }, expanded: new Map<string, boolean>(), top: 0 };
  const show = () => render(<WorkspaceChanges sessionId="parent" workspaceRoot="/fixture"
    messages={[]} review={review} />, { wrapper: IntlTestWrapper });
  try {
    const first = show();
    fireEvent.click(await screen.findByRole('button', { name: /note.txt/ }));
    await screen.findByText(diffText('+restored'));
    first.unmount();
    review.top = 320;
    const second = show();
    await screen.findByRole('button', { name: /note.txt/ });
    const viewport = second.container.querySelector('[data-review-viewport]')!;
    expect(viewport.scrollTop).toBe(0);
    release(patch);
    await screen.findByText(diffText('+restored'));
    await waitFor(() => expect(viewport.scrollTop).toBe(320));
  } finally { window.electron.workspacePanel = previous; }
});

it('does not highlight an unchanged Git patch again when opening another file', async () => {
  const previous = window.electron.workspacePanel;
  const languages = vi.spyOn(codePreview, 'workspaceCodeLanguage');
  const files = ['first.txt', 'second.txt'].map(path => ({ path, added: 1, removed: 0 }));
  window.electron.workspacePanel = vi.fn().mockResolvedValueOnce({ gitFiles: files })
    .mockResolvedValueOnce({ data: '@@ -0,0 +1 @@\n+first' })
    .mockResolvedValueOnce({ data: '@@ -0,0 +1 @@\n+second' });
  try {
    render(<WorkspaceChanges sessionId="parent" workspaceRoot="/fixture" messages={[]}
      selection={{range:{kind:'staged'}}}/>, {wrapper:IntlTestWrapper});
    fireEvent.click(await screen.findByRole('button', { name: /first.txt/ }));
    expect(await screen.findByText(diffText('+first'))).toBeVisible();
    languages.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /second.txt/ }));
    expect(await screen.findByText(diffText('+second'))).toBeVisible();
    expect(languages).not.toHaveBeenCalledWith('first.txt');
  } finally {
    languages.mockRestore();
    window.electron.workspacePanel = previous;
  }
});

it('expands new text files in place and keeps a fallback for binary files', async () => {
  const previous = window.electron.workspacePanel;
  const gitFiles = ['new.txt', 'empty.txt', 'file.bin'].map(path => ({ path, untracked: true, added: 0, removed: 0 }));
  const read = vi.fn().mockImplementation(async r => r.action === 'review-git' ? { gitFiles } :
    { document: { path: r.path, content: r.path === 'new.txt' ? 'hello\r\nworld\r\n' : '', binary: r.path === 'file.bin' } });
  window.electron.workspacePanel = read;
  try {
    render(<WorkspaceChanges sessionId="parent" workspaceRoot="/fixture" messages={[]}
      selection={{ range: { kind: 'unstaged' } }} />, { wrapper: IntlTestWrapper });
    fireEvent.click(await screen.findByTitle('Expand all'));
    expect(await screen.findByText(diffText('+world'))).toBeVisible();
    expect(screen.getByText('Empty file')).toBeVisible();
    expect(screen.getByText('Binary file · Open')).toBeVisible();
    fireEvent.click(screen.getByTitle('Collapse all'));
    expect(screen.queryByText(diffText('+world'))).toBeNull();
  } finally { window.electron.workspacePanel = previous; }
});

it('keeps one patch open and explains the limit for large Git comparisons', async () => {
  const previous = window.electron.workspacePanel;
  const gitFiles = Array.from({ length: 50 }, (_, i) => ({ path: 'file-' + i + '.txt', added: 1, removed: 0 }));
  window.electron.workspacePanel = vi.fn().mockResolvedValueOnce({ gitFiles })
    .mockResolvedValue({ data: '@@ -0,0 +1 @@\n+change' });
  try {
    render(<WorkspaceChanges sessionId="parent" workspaceRoot="/fixture" messages={[]}
      selection={{range:{kind:'staged'}}}/>, {wrapper:IntlTestWrapper});
    const first = await screen.findByTitle('file-0.txt');
    expect(screen.getByText(/one file at a time/i)).toBeVisible();
    fireEvent.click(first);
    expect(await screen.findByText(diffText('+change'))).toBeVisible();
    fireEvent.click(screen.getByTitle('file-1.txt'));
    expect(first).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTitle('file-1.txt')).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByText(diffText('+change'))).toBeVisible();
  } finally {
    window.electron.workspacePanel = previous;
  }
});

it('opens the clicked GitHub file without rescanning grouped folders or reopening it after collapse', async () => {
  const previous = window.electron.workspacePanel;
  const gitFiles = Array.from({ length: 50 }, (_, i) => ({ path: 'file-' + i + '.txt', added: 1, removed: 0 }));
  let release!: (value: { gitFiles: typeof gitFiles }) => void;
  const pending = new Promise<{ gitFiles: typeof gitFiles }>(resolve => { release = resolve; });
  const read = vi.fn().mockReturnValueOnce(pending).mockResolvedValue({ data: '@@ -0,0 +1 @@\n+selected' });
  window.electron.workspacePanel = read;
  const review = {
    selection: { range: { kind: 'unstaged' as const }, filePath: 'file-31.txt', groupUntracked: true },
    expanded: new Map<string, boolean>(),
  };
  try {
    render(<WorkspaceChanges sessionId="parent" workspaceRoot="/fixture" messages={[]} review={review} />,
      { wrapper: IntlTestWrapper });
    expect(screen.getByTitle('Refresh')).toBeDisabled();
    expect(screen.getByRole('status', { name: 'Loading changes' })).toBeVisible();
    release({ gitFiles });
    expect(await screen.findByText(diffText('+selected'))).toBeVisible();
    expect(read).toHaveBeenNthCalledWith(1, expect.objectContaining({ groupUntracked: true }));
    expect(read).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ file: 'file-31.txt' }));
    fireEvent.click(screen.getByTitle('file-31.txt'));
    expect(screen.queryByText(diffText('+selected'))).toBeNull();
    expect(screen.getByTitle('Refresh')).toBeEnabled();
  } finally { window.electron.workspacePanel = previous; }
});

it('mounts a distant Git target without constructing every file header', async () => {
  const previous = window.electron.workspacePanel;
  const gitFiles = Array.from({length: 500}, (_, i) => ({path: 'test-' + i + '.txt', added: 1, removed: 0}));
  window.electron.workspacePanel = vi.fn().mockResolvedValueOnce({gitFiles})
    .mockResolvedValue({data: '@@ -0,0 +1 @@\n+change'});
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  try {
    render(<WorkspaceChanges sessionId="parent" workspaceRoot="/fixture" messages={[]}
      selection={{range:{kind:'staged'}, filePath: 'test-498.txt'}}/>, {wrapper:IntlTestWrapper});
    expect(await screen.findByTitle('test-498.txt')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByTitle('test-302.txt')).toBeNull();
    expect(await screen.findByText(diffText('+change'))).toBeVisible();
  } finally {
    vi.unstubAllGlobals();
    window.electron.workspacePanel = previous;
  }
});
