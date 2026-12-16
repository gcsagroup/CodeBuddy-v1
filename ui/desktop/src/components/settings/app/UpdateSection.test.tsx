import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { defaultSettings } from '../../../utils/settings';
import UpdateSection from './UpdateSection';
import type { UpdateState } from '../../../update/types';
vi.mock('../../../i18n', () => ({
  defineMessages: (value: unknown) => value,
  useIntl: () => intl,
}));
const intl = {
  formatMessage: (message: { defaultMessage: string }, values: Record<string, unknown> = {}) =>
    message.defaultMessage.replace(/\{(\w+)\}/g, (_match, key) => String(values[key] ?? '')),
};
const idle: UpdateState = { phase: 'idle', channel: 'preview', currentVersion: '1.43.10' };
let callback: (value: { event: string; data: UpdateState }) => void;
const unsubscribe = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  const settings = { ...defaultSettings };
  Object.assign(window.electron, {
    getSetting: vi.fn(async (key: keyof typeof settings) => settings[key]),
    setSetting: vi.fn(async (key: 'automaticUpdateChecks', value: boolean) => {
      settings[key] = value;
    }),
    getVersion: () => '1.43.10',
    getUpdateState: vi.fn().mockResolvedValue(idle),
    onUpdaterEvent: vi.fn((fn) => {
      callback = fn;
      return unsubscribe;
    }),
    checkForUpdates: vi
      .fn()
      .mockResolvedValue({ ...idle, phase: 'available', version: '1.43.11', notes: 'Fixes' }),
    downloadUpdate: vi.fn().mockResolvedValue({ ...idle, phase: 'ready', version: '1.43.11' }),
    installUpdate: vi
      .fn()
      .mockResolvedValue({ ...idle, phase: 'ready', version: '1.43.11' }),
    cancelUpdate: vi.fn().mockResolvedValue(undefined),
  });
});
it('enables automatic checks by default and respects a saved opt-out when reopened', async () => {
  expect(defaultSettings.automaticUpdateChecks).toBe(true);
  const first = render(<UpdateSection />);
  const toggle = () => screen.getByRole('switch', { name: 'Automatically check for updates' });
  await waitFor(() => expect(toggle()).toBeChecked());
  expect(window.electron.getSetting).toHaveBeenCalledWith('automaticUpdateChecks');
  expect(window.electron.setSetting).not.toHaveBeenCalled();
  fireEvent.click(toggle());
  await waitFor(() => expect(toggle()).toBeEnabled());
  expect(window.electron.setSetting).toHaveBeenCalledWith('automaticUpdateChecks', false);
  first.unmount();

  render(<UpdateSection />);
  await waitFor(() => expect(toggle()).toBeEnabled());
  expect(toggle()).not.toBeChecked();
  expect(window.electron.setSetting).toHaveBeenCalledTimes(1);
});
it('shows the requested switch state while saving, blocks duplicate writes and rolls back failure', async () => {
  let rejectSave!: (reason: Error) => void;
  const save = new Promise<void>((_, reject) => { rejectSave = reject; });
  vi.mocked(window.electron.getSetting).mockResolvedValueOnce(false);
  vi.mocked(window.electron.setSetting).mockImplementationOnce(() => save);
  render(<UpdateSection />);
  const toggle = screen.getByRole('switch', { name: 'Automatically check for updates' });
  await waitFor(() => expect(toggle).toBeEnabled());
  fireEvent.click(toggle);
  expect(toggle).toBeChecked();
  expect(toggle).toHaveAttribute('aria-busy', 'true');
  fireEvent.click(toggle);
  expect(window.electron.setSetting).toHaveBeenCalledTimes(1);
  rejectSave(new Error('save failed'));
  await waitFor(() => expect(toggle).toBeEnabled());
  expect(toggle).not.toBeChecked();
  expect(toggle).not.toHaveAttribute('aria-busy');
});

it('checks, downloads only on click and keeps a deferred update ready without an error', async () => {
  const view = render(<UpdateSection />);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Update channel' })).toHaveTextContent('Preview releases')
  );
  fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
  await waitFor(() => expect(window.electron.checkForUpdates).toHaveBeenCalledWith('preview'));
  fireEvent.click(await screen.findByRole('button', { name: 'Download update' }));
  expect(window.electron.downloadUpdate).toHaveBeenCalledOnce();
  fireEvent.click(await screen.findByRole('button', { name: 'Restart and update' }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Restarting will stop running tasks'));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Restart and update' })).toBeEnabled();
  view.unmount();
  expect(unsubscribe).toHaveBeenCalledOnce();
});
it('allows selecting stable explicitly and renders a recovered download state', async () => {
  render(<UpdateSection />);
  fireEvent.keyDown(screen.getByRole('button', { name: 'Update channel' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Stable releases' }));
  await waitFor(() => expect(window.electron.checkForUpdates).toHaveBeenCalledWith('stable'));
  await waitFor(() => expect(screen.getByText('Fixes')).toBeInTheDocument());
  const { act } = await import('@testing-library/react');
  act(() => callback({ event: 'state', data: { ...idle, phase: 'downloading', percent: 45 } }));
  expect(screen.getByRole('progressbar')).toHaveAttribute('value', '45');
  expect(screen.getByRole('button', { name: 'Check for updates' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel download' }));
  expect(window.electron.cancelUpdate).toHaveBeenCalledOnce();
});
it('shows background failure details and timestamps, then clears the error after a successful retry', async () => {
  render(<UpdateSection />);
  const { act } = await import('@testing-library/react');
  await waitFor(() => expect(window.electron.getUpdateState).toHaveBeenCalled());
  act(() => callback({ event: 'state', data: { ...idle, checkStatus: 'failed', checkError: 'GitHub account expired', lastCheckedAt: 1700000000000, nextCheckAt: 1700000060000 } }));
  expect(screen.getByRole('alert')).toHaveTextContent('GitHub account expired');
  expect(screen.getByText(/Last check:/)).toBeVisible();
  act(() => callback({ event: 'state', data: { ...idle, checkStatus: 'success', lastCheckedAt: 1700000060000 } }));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('No newer compatible release');
});
