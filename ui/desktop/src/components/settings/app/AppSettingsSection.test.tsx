import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { expect, it, vi } from 'vitest';
import AppSettingsSection from './AppSettingsSection';

vi.mock('../../GooseSidebar/ThemeSelector', () => ({ default: () => null }));
vi.mock('./TypographySettings', () => ({ TypographySettings: () => null }));
vi.mock('./CommonQuerySettings', () => ({ default: () => null }));
vi.mock('./UpdateSection', () => ({ default: () => null }));
vi.mock('./TelemetrySettings', () => ({ default: () => null }));

it('saves the reply language independently and switches back to automatic without reloading', async () => {
  const original = window.electron;
  let saved = 'system';
  let displayLanguage: string | undefined = 'en';
  const reloadApp = vi.fn();
  const setSetting = vi.fn(async (key: string, value: string) => {
    if (key === 'replyLanguage') saved = value;
  });
  window.electron = {
    ...original,
    platform: 'win32',
    getMenuBarIconState: async () => true,
    getWakelockState: async () => false,
    getSetting: async (key: string) => key === 'replyLanguage' ? saved : key === 'language' ? displayLanguage : false,
    setSetting,
    reloadApp,
  } as unknown as typeof original;
  const view = () => render(<IntlProvider locale="en"><AppSettingsSection /></IntlProvider>);
  const picker = () => screen.getByRole('button', { name: 'Reply language' });
  try {
    const first = view();
    const display = screen.getByRole('button', { name: 'Language' });
    expect(display).not.toHaveTextContent('Chinese');
    expect(display).toBeDisabled();
    await waitFor(() => expect(display).toHaveTextContent('English'));
    expect(display).toBeEnabled();
    await waitFor(() => expect(picker().textContent).toContain('Automatic'));
    fireEvent.keyDown(picker(), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Japanese' }));
    expect(setSetting).toHaveBeenCalledWith('replyLanguage', 'ja');
    first.unmount();
    displayLanguage = undefined;
    const second = view();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Language' }))
      .toHaveTextContent('Chinese (Simplified)'));
    await waitFor(() => expect(picker().textContent).toContain('Japanese'));
    fireEvent.keyDown(picker(), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Automatic' }));
    expect(setSetting).toHaveBeenLastCalledWith('replyLanguage', 'system');
    expect(reloadApp).not.toHaveBeenCalled();
    second.unmount();
  } finally {
    window.electron = original;
  }
});
