import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { UpdatePanel } from './UpdatePanel';
import type { UpdateState } from '../../../update/types';
const intl = { formatMessage: (m: { defaultMessage: string }, values: Record<string, unknown> = {}) => m.defaultMessage.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? '')) };
vi.mock('../../../i18n', () => ({ defineMessages: (v: unknown) => v, useIntl: () => intl }));
let state: UpdateState;
let callback: (event: { event: string; data: UpdateState }) => void;
beforeEach(() => {
  state = { phase: 'downloading', currentVersion: '1.0.0', version: '2.0.0', channel: 'preview', percent: 45 };
  Object.assign(window.electron, {
    getVersion: () => '1.0.0', getSetting: vi.fn().mockResolvedValue(false),
    getUpdateState: vi.fn(async () => state), cancelUpdate: vi.fn(),
    onUpdaterEvent: vi.fn(fn => { callback = fn; return vi.fn(); }),
  });
});
it('closes without cancellation and reopens with the host download state, even if automatic checks are off', async () => {
  const change = vi.fn();
  const view = render(<UpdatePanel open onOpenChange={change} />);
  await waitFor(() => expect(screen.getByRole('progressbar')).toHaveAttribute('value', '45'));
  expect(screen.getByRole('heading', { name: 'CodeBuddy update' })).toHaveFocus();
  expect(screen.getByText('Update preferences and diagnostics').closest('details')).not.toHaveAttribute('open');
  expect(screen.getByRole('status')).toHaveTextContent('45%');
  expect(screen.getByRole('dialog')).toHaveAccessibleName('CodeBuddy update');
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(change).toHaveBeenCalledWith(false); expect(window.electron.cancelUpdate).not.toHaveBeenCalled();
  view.rerender(<UpdatePanel open={false} onOpenChange={change} />);
  state = { ...state, phase: 'ready', percent: 100 };
  view.rerender(<UpdatePanel open onOpenChange={change} />);
  expect(await screen.findByRole('button', { name: 'Restart and update' })).toBeEnabled();
  act(() => callback({ event: 'state', data: { ...state, error: 'Read-only installation' } }));
  expect(screen.getByRole('alert')).toHaveTextContent('Read-only installation');
});
it('returns keyboard focus to the opener after Escape closes the panel', async () => {
  const change = vi.fn();
  const content = (open: boolean) => <><button>Updates</button><UpdatePanel open={open} onOpenChange={change} /></>;
  const view = render(content(false));
  const opener = screen.getByRole('button', { name: 'Updates' });
  opener.focus();
  view.rerender(content(true));
  await screen.findByRole('progressbar');
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(change).toHaveBeenCalledWith(false);
  view.rerender(content(false));
  await waitFor(() => expect(opener).toHaveFocus());
});
