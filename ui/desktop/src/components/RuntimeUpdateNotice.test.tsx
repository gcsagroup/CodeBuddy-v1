import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { IntlTestWrapper } from '../i18n/test-utils';
import { RuntimeNotificationSlot, RuntimeUpdateNotice } from './RuntimeUpdateNotice';
const rpc = vi.hoisted(() => vi.fn());
vi.mock('../acp/acpConnection', () => ({ getAcpControlClient: async () => ({ extMethod: rpc }) }));

it('only shows confirmed stale source, refreshes on focus and never restarts a task', async () => {
  rpc.mockResolvedValueOnce({ restartRequired: false }).mockResolvedValueOnce({ restartRequired: true, activeTurns: 1 }).mockResolvedValue({ restartRequired: false });
  render(<RuntimeUpdateNotice />, { wrapper: IntlTestWrapper });
  await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('status')).toBeNull();
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  expect(screen.getByRole('status')).toBeTruthy();
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  expect(screen.queryByRole('status')).toBeNull();
  expect(rpc.mock.calls.every(([method]) => method === '_goose/unstable/runtime/status')).toBe(true);
});

it('does not label a connection failure as outdated source', async () => {
  rpc.mockReset().mockRejectedValue(new Error('Disconnected'));
  render(<RuntimeUpdateNotice />, { wrapper: IntlTestWrapper });
  await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('status')).toBeNull();
});

it('identifies an older backend by its structured unsupported-method response', async () => {
  rpc.mockReset().mockRejectedValue(Object.assign(new Error('Method not found'), { code: -32601 }));
  render(<RuntimeUpdateNotice />, { wrapper: IntlTestWrapper });
  await screen.findByRole('status');
});

it('defers tool warnings until the main navigation mounts without losing the warning', async () => {
  rpc.mockReset().mockResolvedValue({});
  const props = { extensionWarnings: ['Computer Use unavailable'] };
  const view = render(<RuntimeUpdateNotice {...props}><main /></RuntimeUpdateNotice>, { wrapper: IntlTestWrapper });
  await waitFor(() => expect(rpc).toHaveBeenCalledOnce());
  expect(screen.queryByRole('button', { name: 'Notifications' })).toBeNull();
  view.rerender(<RuntimeUpdateNotice {...props}><RuntimeNotificationSlot /></RuntimeUpdateNotice>);
  const bell = await screen.findByRole('button', { name: 'Notifications' });
  expect(bell).toHaveTextContent('1');
  fireEvent.click(bell);
  expect(screen.getByText('Computer Use unavailable')).toBeVisible();
  expect(rpc).toHaveBeenCalledOnce();
});

it('renders inventory once outside the composer with one status poll', async () => {
  rpc.mockReset().mockResolvedValue({ modelInventory: [{ providerId: 'p', providerName: 'P', failed: true, changes: [] }] });
  render(<RuntimeUpdateNotice><div data-testid="composer" /></RuntimeUpdateNotice>, { wrapper: IntlTestWrapper });
  fireEvent.click(await screen.findByRole('button', { name: 'Model connection notifications' }));
  const notice = await screen.findByRole('status');
  expect(screen.getByTestId('composer')).not.toContainElement(notice);
  expect(screen.getAllByRole('status')).toHaveLength(1);
  expect(rpc).toHaveBeenCalledTimes(1);
});

it('keeps the notification in its navigation slot and preserves open details when navigation moves', async () => {
  rpc.mockReset().mockResolvedValue({ modelInventory: [{ providerId: 'p', providerName: 'P', failed: true, changes: [] }] });
  const view = render(<RuntimeUpdateNotice><RuntimeNotificationSlot className="expanded-navigation" /><button>Import session</button></RuntimeUpdateNotice>, { wrapper: IntlTestWrapper });
  const trigger = await screen.findByRole('button', { name: 'Model connection notifications' });
  expect(trigger.closest('.expanded-navigation')).not.toBeNull();
  fireEvent.click(trigger);
  view.rerender(<RuntimeUpdateNotice><RuntimeNotificationSlot className="collapsed-navigation" /><button>Import session</button></RuntimeUpdateNotice>);
  expect(screen.getByRole('button', { name: 'Model connection notifications' })).toHaveAttribute('aria-expanded', 'true');
  expect(trigger.closest('.collapsed-navigation')).not.toBeNull();
  expect(screen.getAllByRole('button', { name: 'Model connection notifications' })).toHaveLength(1);
  expect(rpc).toHaveBeenCalledTimes(1);
});
