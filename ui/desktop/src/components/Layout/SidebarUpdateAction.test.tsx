import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SidebarUpdateAction } from './SidebarUpdateAction';
import type { UpdateState } from '../../update/types';
const intl = { formatMessage: (m: { defaultMessage: string }, v: Record<string, unknown> = {}) => m.defaultMessage.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? '')) };
vi.mock('../../i18n', () => ({ defineMessages: (v: unknown) => v, useIntl: () => intl }));
let publish: (state: UpdateState) => void;
vi.mock('../../update/subscribe', () => ({ subscribeProductUpdates: (fn: typeof publish) => { publish = fn; return () => {}; } }));
const available: UpdateState = { phase: 'available', channel: 'preview', currentVersion: '1.0.0', version: '1.0.1' };
beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());
it('shows one transient notification per version while retaining the sidebar action after remount', () => {
  const view = render(<SidebarUpdateAction openUpdate={vi.fn()} />);
  act(() => publish(available));
  expect(screen.getByRole('status')).toHaveTextContent('1.0.1');
  act(() => vi.advanceTimersByTime(6000));
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByRole('button', { name: /Download update/ })).toBeVisible();
  view.unmount();
  render(<SidebarUpdateAction openUpdate={vi.fn()} />);
  act(() => publish(available));
  expect(screen.queryByRole('status')).toBeNull();
  act(() => publish({ ...available, version: '1.0.2' }));
  expect(screen.getByRole('status')).toHaveTextContent('1.0.2');
});
it('places the notification in the existing stack and opens update details', () => {
  const host = document.createElement('div');
  host.className = 'model-connection-panels';
  document.body.append(host);
  const open = vi.fn();
  const view = render(<SidebarUpdateAction openUpdate={open} />);
  try {
    act(() => publish(available));
    expect(host.contains(screen.getByRole('status'))).toBe(true);
    act(() => screen.getByRole('button', { name: /View update/ }).click());
    expect(open).toHaveBeenCalledOnce();
    expect(screen.queryByRole('status')).toBeNull();
  } finally { view.unmount(); host.remove(); }
});
it('opens the update panel without starting a download or changing the conversation', () => {
  const open = vi.fn();
  const download = vi.fn();
  window.electron.downloadUpdate = download;
  render(<SidebarUpdateAction openUpdate={open} />);
  act(() => publish(available));
  act(() => screen.getByRole('button', { name: /Download update/ }).click());
  expect(open).toHaveBeenCalledOnce();
  expect(download).not.toHaveBeenCalled();
});

it('shows a single update action after download and opens details without restarting', () => {
  const open = vi.fn();
  const install = vi.fn();
  window.electron.installUpdate = install;
  render(<SidebarUpdateAction openUpdate={open} />);
  act(() => publish(available));
  act(() => publish({ ...available, phase: 'ready' }));
  expect(screen.queryByRole('status')).toBeNull();
  act(() => screen.getByRole('button').click());
  expect(screen.getByRole('button')).toHaveAccessibleName(/Update ready.*1\.0\.1/);
  expect(open).toHaveBeenCalledOnce();
  expect(install).not.toHaveBeenCalled();
  act(() => publish({ ...available, phase: 'idle' }));
  expect(screen.queryByRole('button')).toBeNull();
});

it('hides stale notifications and actions without a newer actionable update', () => {
  render(<SidebarUpdateAction openUpdate={vi.fn()} />);
  act(() => publish(available));
  expect(screen.getByRole('status')).toBeVisible();
  for (const state of [
    { ...available, phase: 'error' },
    { ...available, phase: 'ready', version: undefined },
    { ...available, phase: 'ready', version: '1.0.0' },
    { ...available, phase: 'ready', version: '0.9.9' },
    { ...available, version: 'unknown' },
  ] satisfies UpdateState[]) {
    act(() => publish(state));
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  }
});
