import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { IntlTestWrapper } from '../../i18n/test-utils';
import { Navigation } from './NavigationPanel';

const mocks = vi.hoisted(() => ({ fetchSessions: vi.fn(), click: vi.fn() }));
vi.mock('./NavigationContext', () => ({ useNavigationContext: () => ({ isNavExpanded: true }) }));
vi.mock('../../acp/nativeSchedules', () => ({ useNativeSchedules: () => ({ records: [] }) }));
vi.mock('../../hooks/useNavigationSessions', () => ({ useNavigationSessions: () => ({
  recentSessions: [], recentTaskSessions: [], recentSessionsByProject: [], activeSessionId: null,
  fetchSessions: mocks.fetchSessions, handleNavClick: mocks.click, handleSessionClick: mocks.click,
}) }));
vi.mock('../../acp/acpConnection', () => ({ getAcpControlClient: async () => ({ extMethod: async () => ({ profiles: [] }) }) }));
vi.mock('./MainConversationRow', () => ({ MainConversationRow: ({ taskState }: { taskState?: string }) => <span data-testid="main-task">{taskState ?? 'unknown'}</span> }));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('recovers from an early registry query through the owner snapshot without polling or an unhandled rejection', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const original = window.electron;
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const query = vi.fn().mockRejectedValue(new Error('Registry is not registered yet'));
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  window.electron = { ...original, desktopPet: query,
    on: vi.fn((name, receive) => { listeners.set(name, receive); return () => { listeners.delete(name); }; }),
    off: vi.fn((name) => { listeners.delete(name); }),
  } as typeof window.electron;
  try {
    const view = render(<IntlTestWrapper><MemoryRouter><Navigation workspaceMode="codepro" /></MemoryRouter></IntlTestWrapper>);
    await waitFor(() => expect(warning).toHaveBeenCalled());
    expect(screen.getByTestId('main-task')).toHaveTextContent('unknown');
    act(() => listeners.get('pet-changed')!(null, { tasks: [{ sessionId: 'main', globalConversation: true, state: 'working' }] }));
    expect(screen.getByTestId('main-task')).toHaveTextContent('working');
    expect(query).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(listeners.has('pet-changed')).toBe(false);
  } finally { window.electron = original; }
});
