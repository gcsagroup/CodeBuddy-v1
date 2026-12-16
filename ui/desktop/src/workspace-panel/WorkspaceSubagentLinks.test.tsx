import { BROWSER_TAB_EVENT } from './browserControlClient';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { IntlTestWrapper } from '../i18n/test-utils';
import { WorkspacePanelContent } from './WorkspacePanel';
import { SystemNotificationInline } from '../components/context_management/SystemNotificationInline';
import { OPEN_SUBAGENT_CONVERSATION, SubagentNavigation } from './subagentPanel';
import type { PanelRequest } from './workspacePanelTypes';

vi.mock('./WorkspaceTerminal', () => ({ WorkspaceTerminal: () => null }));
vi.mock('./WorkspaceBrowser', () => ({ WorkspaceBrowser: () => null }));
vi.mock('../components/codepro/GitRepositoryPanel', () => ({ GitRepositoryPanel: () => null }));
vi.mock('./WorkspaceGeneration', async (original) => ({
  ...(await original<typeof import('./WorkspaceGeneration')>()),
  useMediaJobs: () => ({ jobs: [], disconnected: false }),
}));
vi.mock('../acp/subagentConversation', async (original) => ({
  ...(await original<typeof import('../acp/subagentConversation')>()),
  watchSubagentConversation: () => () => {},
  readSubagentConversation: async (
    sessionId: string,
    childSessionId: string,
    afterSeq: number
  ) => ({
    sessionId,
    childSessionId,
    throughSeq: 3,
    hasMore: false,
    events:
      afterSeq >= 0
        ? []
        : [
            { seq: 0, type: 'turn/start', data: { turn: 1 } },
            {
              seq: 1,
              type: 'user/message',
              data: { id: 'task', role: 'user', content: [{ type: 'text', text: 'Review' }] },
            },
            {
              seq: 2,
              type: 'assistant/message',
              data: {
                message: {
                  id: 'answer',
                  role: 'assistant',
                  content: [
                    { type: 'text', text: '[web](https://example.org/) and [note](note.txt#L2)' },
                  ],
                },
              },
            },
            { seq: 3, type: 'turn/end', data: { status: 'completed' } },
          ],
  }),
}));

it('opens child transcript links in the owning workspace and returns to the child', async () => {
  const invoke = vi.fn(async (r: PanelRequest) => {
    if (r.action === 'browser-create') return { id: 'web1' };
    if (r.action === 'list') return { entries: [] };
    if (r.action === 'read-reference')
      return { document: { path: 'note.txt', content: 'one\ntwo', version: 'v1' } };
    return {};
  });
  window.Element.prototype.scrollTo = vi.fn();
  window.Element.prototype.scrollIntoView = vi.fn();
  Object.assign(window.electron, { workspacePanel: invoke, platform: 'win32' });
  const scope = { sessionId: 'root-test', root: 'D:/fixture' };
  render(<WorkspacePanelContent scope={scope} expanded width={560} onExpandedChange={vi.fn()} />, {
    wrapper: IntlTestWrapper,
  });
  fireEvent(
    window,
    new CustomEvent(OPEN_SUBAGENT_CONVERSATION, {
      detail: { parentSessionId: scope.sessionId, childSessionId: 'child', title: 'Reviewer' },
    })
  );
  fireEvent.click(await screen.findByText('note'));
  expect(invoke).toHaveBeenCalledWith({ scope, action: 'read-reference', path: 'note.txt' });
  expect(await screen.findByRole('tab', { name: 'note.txt' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Close note.txt' }));
  expect(screen.getByRole('tab', { name: 'Reviewer' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(await screen.findByText('web'));
  expect(invoke).toHaveBeenCalledWith({
    scope,
    action: 'browser-create',
    url: 'https://example.org/',
  });
  expect(await screen.findByRole('tab', { name: 'example.org' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Close example.org' }));
  await waitFor(() =>
    expect(screen.getByRole('tab', { name: 'Reviewer' })).toHaveAttribute('aria-selected', 'true')
  );
  fireEvent.click(await screen.findByText('web'));
  await screen.findByRole('tab', { name: 'example.org' });
  fireEvent(
    window,
    new CustomEvent(BROWSER_TAB_EVENT, { detail: { scope, id: 'web1', closed: true } })
  );
  expect(screen.getByRole('tab', { name: 'Reviewer' })).toHaveAttribute('aria-selected', 'true');
});

it('opens nested notifications through the root with the full ancestor path', () => {
  const opened = vi.fn();
  window.addEventListener(OPEN_SUBAGENT_CONVERSATION, opened, { once: true });
  render(
    <SubagentNavigation.Provider
      value={{
        parentSessionId: 'root',
        ancestorSessionIds: ['lead'],
        childSessionId: 'child',
        title: 'Reviewer',
      }}
    >
      <SystemNotificationInline
        sessionId="child"
        notification={{
          notificationType: 'inlineMessage',
          msg: '',
          data: {
            type: 'subagent_lifecycle',
            schema_version: 1,
            event_id: 'event',
            session_id: 'child',
            child_session_id: 'nested',
            activation_id: 'activation',
            phase: 'start',
            label: 'Nested test',
            created_at: 1,
          },
        }}
      />
    </SubagentNavigation.Provider>,
    { wrapper: IntlTestWrapper }
  );
  fireEvent.click(screen.getByRole('button', { name: /Nested test/ }));
  expect(opened.mock.calls[0][0].detail).toMatchObject({
    parentSessionId: 'root',
    ancestorSessionIds: ['lead', 'child'],
    childSessionId: 'nested',
  });
});
