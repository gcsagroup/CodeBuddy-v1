import { act, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { IntlTestWrapper } from '../i18n/test-utils';
import { loadSessionDraft } from '../utils/newTaskDraft';
import { SessionDraftBoundary } from './SessionDraftBoundary';

afterEach(() => { delete (window.electron as Partial<typeof window.electron>).newTaskDraft; });

it('shares the same restore when the composer mounts twice during React setup', async () => {
  window.electron.newTaskDraft = vi.fn().mockResolvedValue({});
  render(<StrictMode><SessionDraftBoundary draftKey="session:single-restore"><textarea aria-label="composer" /></SessionDraftBoundary></StrictMode>, { wrapper: IntlTestWrapper });
  await screen.findByRole('textbox', { name: 'composer' });
  expect(window.electron.newTaskDraft).toHaveBeenCalledExactlyOnceWith({ action: 'read', key: 'session:single-restore' });
});

it('blocks editing on restore failure and allows retry without writing an empty draft', async () => {
  window.electron.newTaskDraft = vi.fn().mockRejectedValueOnce(new Error('unreadable')).mockResolvedValue({});
  render(<SessionDraftBoundary draftKey="session:restore-failure"><textarea aria-label="composer" /></SessionDraftBoundary>, { wrapper: IntlTestWrapper });
  await screen.findByRole('button', { name: 'Retry' });
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await screen.findByRole('textbox');
  expect(vi.mocked(window.electron.newTaskDraft).mock.calls.every(([request]) => request.action === 'read')).toBe(true);
});

it('ignores a stale restore response after switching conversations', async () => {
  let finish: (value: object) => void = () => {};
  window.electron.newTaskDraft = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValue({});
  const view = render(<SessionDraftBoundary key="a" draftKey="session:slow-a"><textarea aria-label="A" /></SessionDraftBoundary>, { wrapper: IntlTestWrapper });
  view.rerender(<SessionDraftBoundary key="b" draftKey="session:fast-b"><textarea aria-label="B" /></SessionDraftBoundary>);
  await screen.findByRole('textbox', { name: 'B' });
  await act(async () => finish({}));
  expect(screen.queryByRole('textbox', { name: 'A' })).toBeNull();
});

it('opens an already restored sidebar draft without a loading frame', async () => {
  window.electron.newTaskDraft = vi.fn().mockResolvedValue({});
  await loadSessionDraft('session:sidebar-ready');
  render(<SessionDraftBoundary draftKey="session:sidebar-ready"><textarea /></SessionDraftBoundary>, { wrapper: IntlTestWrapper });
  expect(screen.getByRole('textbox')).toBeVisible();
  expect(window.electron.newTaskDraft).toHaveBeenCalledTimes(1);
});
