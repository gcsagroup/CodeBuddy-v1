import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { IntlTestWrapper } from '../i18n/test-utils';
import * as codePreview from './WorkspaceCodePreview';
import { WorkspaceChanges } from './WorkspaceChanges';
import type { Message } from '../types/message';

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
