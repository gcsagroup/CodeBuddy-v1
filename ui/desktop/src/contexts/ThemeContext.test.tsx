import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { IpcRendererEvent } from 'electron';
import { afterEach, expect, it, vi } from 'vitest';
import ThemeSelector from '../components/GooseSidebar/ThemeSelector';
import { IntlTestWrapper } from '../i18n/test-utils';
import { ThemeProvider } from './ThemeContext';

function mount() {
  return render(
    <IntlTestWrapper>
      <ThemeProvider>
        <ThemeSelector />
      </ThemeProvider>
    </IntlTestWrapper>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  delete document.documentElement.dataset.accent;
});

it('keeps a newer accent broadcast when the startup read resolves late', async () => {
  let finish!: (color: string) => void;
  const slow = new Promise<string>((resolve) => {
    finish = resolve;
  });
  vi.spyOn(window.electron, 'getSetting')
    .mockReturnValueOnce(slow)
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce('light');
  const on = vi.spyOn(window.electron, 'on');
  const save = vi.spyOn(window.electron, 'setSetting').mockResolvedValue(undefined);
  mount();
  const black = screen.getByRole('radio', { name: 'Black' });
  fireEvent.click(black);
  expect(save).toHaveBeenCalledWith('accentColor', 'black');
  const notify = on.mock.calls.find(([key]) => key === 'accent-color-changed')![1];
  await act(async () => {
    notify({} as IpcRendererEvent, 'black');
    finish('blue');
  });
  expect(black).toBeChecked();
  expect(document.documentElement.dataset.accent).toBe('black');
  expect(document.documentElement.classList.contains('light')).toBe(true);
});

it('keeps the saved selection and reports a failed write', async () => {
  vi.spyOn(window.electron, 'getSetting')
    .mockResolvedValueOnce('black')
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce('light');
  vi.spyOn(window.electron, 'setSetting').mockRejectedValue(new Error('disk full'));
  mount();
  await waitFor(() => expect(screen.getByRole('radio', { name: 'Black' })).toBeChecked());
  fireEvent.click(screen.getByRole('radio', { name: 'Blue' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
  expect(screen.getByRole('radio', { name: 'Black' })).toBeChecked();
});
