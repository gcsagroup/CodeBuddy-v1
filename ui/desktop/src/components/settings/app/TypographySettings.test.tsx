import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { expect, it, vi } from 'vitest';
import { TypographyProvider } from '../../../contexts/TypographyContext';
import { defaultTypography, readTypography, type Typography } from '../../../utils/typography';
import { TypographySettings } from './TypographySettings';

it('loads saved sizes, applies changes from the host, resets and respects the limit', async () => {
  let saved: Typography = { ...defaultTypography, windowZoom: 290, codeFontSize: 47, textSize: 23 };
  let changed: (event: unknown, value: Typography) => void;
  const setSetting = vi.fn(async (key: keyof Typography, value: Typography[keyof Typography]) => {
    saved = { ...saved, [key]: value };
    changed(null, saved);
  });
  const original = window.electron;
  Object.assign(window, {
    electron: {
      getSetting: async (key: keyof Typography) => saved[key],
      setSetting,
      on: (_channel: string, listener: typeof changed) => {
        changed = listener;
      },
    },
  });
  try {
    render(
      <IntlProvider locale="en">
        <TypographyProvider>
          <TypographySettings />
        </TypographyProvider>
      </IntlProvider>
    );
    await screen.findByDisplayValue('290');
    const increase = screen.getByRole('button', { name: 'Increase Window zoom' });
    fireEvent.click(increase);
    await screen.findByDisplayValue('300');
    expect(increase).toBeDisabled();
    const increaseText = screen.getByRole('button', { name: 'Increase Interface text size' });
    fireEvent.click(increaseText);
    await screen.findByDisplayValue('24');
    expect(increaseText).toBeDisabled();
    expect(document.documentElement.style.fontSize).toMatch(/^27\.42/);
    expect(document.body.style.getPropertyValue('--code-font-size')).toBe('47px');
    const increaseSize = screen.getByRole('button', { name: 'Increase Code font size' });
    fireEvent.click(increaseSize);
    await screen.findByDisplayValue('48');
    expect(increaseSize).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Reset Window zoom' }));
    await screen.findByDisplayValue('100');
    const font = screen.getByRole('button', { name: 'Interface font' });
    fireEvent.keyDown(font, { key: 'ArrowDown' });
    expect(await screen.findByRole('menuitemradio', { name: 'CodeBuddy default' })).toBeChecked();
    expect(font).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    await waitFor(() => expect(font).toHaveAttribute('aria-expanded', 'false'));
    expect(setSetting).toHaveBeenCalledTimes(4);
    fireEvent.keyDown(font, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Serif' }));
    await waitFor(() => expect(font).toHaveAttribute('aria-expanded', 'false'));
    await waitFor(() => expect(document.body.dataset.uiFont).toBe('serif'));
    act(() => changed(null, { ...saved, codeFontSize: 20 }));
    expect(document.body.style.getPropertyValue('--code-font-size')).toBe('20px');
    expect(setSetting).toHaveBeenCalledTimes(5);

    const zoom = screen.getByRole<HTMLInputElement>('textbox', { name: 'Window zoom' });
    act(() => zoom.focus());
    zoom.setSelectionRange(1, 1);
    fireEvent.click(zoom);
    expect(zoom.selectionStart).toBe(1);
    expect(zoom.selectionEnd).toBe(1);
    expect(screen.getByText('%')).toBeVisible();
    expect(screen.getAllByText('px')).toHaveLength(2);
    fireEvent.change(zoom, { target: { value: '120%' } });
    expect(zoom).toHaveValue('100');
    fireEvent.change(zoom, { target: { value: '120' } });
    expect(setSetting).toHaveBeenCalledTimes(5);
    fireEvent.keyDown(zoom, { key: 'Enter' });
    await screen.findByDisplayValue('120');
    expect(setSetting).toHaveBeenLastCalledWith('windowZoom', 120);
    fireEvent.change(zoom, { target: { value: '125' } });
    fireEvent.blur(zoom);
    expect(zoom).toHaveValue('120');
    const text = screen.getByRole('textbox', { name: 'Interface text size' });
    fireEvent.change(text, { target: { value: '18' } });
    fireEvent.keyDown(text, { key: 'Escape' });
    fireEvent.blur(text);
    expect(text).toHaveValue('24');
    const code = screen.getByRole('textbox', { name: 'Code font size' });
    fireEvent.change(code, { target: { value: '16' } });
    fireEvent.blur(code);
    await screen.findByDisplayValue('16');
    expect(setSetting).toHaveBeenCalledTimes(7);
    fireEvent.click(screen.getByRole('button', { name: 'Reset Interface text size' }));
    await waitFor(() => expect(text).toHaveValue('15'));
    expect(code).toHaveValue('16');
    expect(zoom).toHaveValue('120');
  } finally {
    window.electron = original;
  }
});

it('restores safe defaults for invalid saved values and preserves valid fields', () => {
  expect(readTypography({})).toMatchObject({ textSize: 15, codeFontSize: 12, windowZoom: 100 });
  expect(readTypography({ textSize: 14 }).textSize).toBe(14);
  expect(readTypography({ windowZoom: 0, uiFont: 'bad', codeFontSize: 20 })).toEqual({
    ...defaultTypography,
    codeFontSize: 20,
  });
});
