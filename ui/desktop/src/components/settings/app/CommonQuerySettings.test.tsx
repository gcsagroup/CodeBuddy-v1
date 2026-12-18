import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CommonQuerySettings, { COMMON_QUERY_CONFIG_KEY } from './CommonQuerySettings';

const mocks = vi.hoisted(() => ({ read: vi.fn(), upsert: vi.fn() }));
vi.mock('../../ConfigContext', () => ({ useConfig: () => mocks }));
function show() {
  return render(
    <IntlProvider locale="en">
      <CommonQuerySettings />
    </IntlProvider>
  );
}
describe('common query settings', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  beforeEach(() => {
    mocks.read.mockReset().mockResolvedValue(null);
    mocks.upsert.mockReset().mockResolvedValue(undefined);
  });
  it('saves network, city, units and timezone together using the existing config boundary', async () => {
    show();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save query settings' })).toBeEnabled()
    );
    const lookup = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [{ name: 'Guangzhou', country_code: 'CN', country: 'China' }],
      }),
    });
    vi.stubGlobal('fetch', lookup);
    fireEvent.change(screen.getByLabelText('Default city'), { target: { value: 'Guangzhou' } });
    fireEvent.click(await screen.findByText('Guangzhou · China'));
    const zone = screen.getByLabelText('Display time zone');
    fireEvent.change(zone, { target: { value: 'Asia/Shanghai' } });
    fireEvent.keyDown(zone, { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Temperature unit' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitemradio', { name: '°F' }));
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(screen.getByRole('button', { name: 'Save query settings' }));
    await screen.findByRole('status');
    expect(mocks.upsert).toHaveBeenCalledWith(
      COMMON_QUERY_CONFIG_KEY,
      {
        network_enabled: false,
        default_city: 'Guangzhou',
        country_code: 'CN',
        timezone: 'Asia/Shanghai',
        units: 'imperial',
      },
      false
    );
  });
  it('shows progress until the write completes and clears confirmation on the next edit', async () => {
    let finish!: () => void;
    mocks.upsert.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve;
      })
    );
    show();
    const save = screen.getByRole('button', { name: 'Save query settings' });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    expect(save).toHaveAttribute('aria-busy', 'true');
    expect(save).toBeDisabled();
    expect(screen.queryByRole('status')).toBeNull();
    finish();
    expect(await screen.findByRole('status')).toHaveTextContent('Saved');
    expect(save).toBeEnabled();
    fireEvent.click(screen.getByRole('switch'));
    expect(screen.queryByRole('status')).toBeNull();
  });
  it('shows save failures without reporting success', async () => {
    mocks.upsert.mockRejectedValueOnce(new Error('offline'));
    show();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save query settings' })).toBeEnabled()
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save query settings' }));
    await screen.findByRole('alert');
    expect(screen.queryByRole('status')).toBeNull();
  });
  it('opens the weather notice without changing the query preference', async () => {
    show();
    const info = screen.getByRole('button', { name: /Open-Meteo/ });
    await waitFor(() => expect(info).toBeEnabled());
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(info);
    const notice = await screen.findByRole('dialog');
    expect(notice).toHaveAccessibleName(info.getAttribute('aria-label')!);
    expect(notice).toHaveTextContent('Open-Meteo');
    expect(screen.getByRole('switch')).toBeChecked();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it('preserves an offline legacy city and timezone without looking them up', async () => {
    const lookup = vi.fn();
    vi.stubGlobal('fetch', lookup);
    const saved = {
      network_enabled: false,
      default_city: 'Paris',
      country_code: 'FR',
      timezone: 'Europe/Paris',
      units: 'metric',
    };
    mocks.read.mockResolvedValue(saved);
    show();
    expect(await screen.findByText(/Paris ·/)).toBeVisible();
    expect(screen.getByLabelText('Default city')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Save query settings' }));
    await screen.findByRole('status');
    expect(mocks.upsert).toHaveBeenCalledWith(COMMON_QUERY_CONFIG_KEY, saved, false);
    expect(lookup).not.toHaveBeenCalled();
  });
  it('keeps the selected state for cities with the same name', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          results: ['Illinois', 'Missouri'].map((admin1) => ({
            name: 'Springfield',
            admin1,
            country_code: 'US',
          })),
        }),
      })
    );
    show();
    const input = screen.getByLabelText('Default city');
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, { target: { value: 'Springfield' } });
    fireEvent.click(await screen.findByText(/Springfield · Missouri/));
    fireEvent.click(screen.getByRole('button', { name: 'Save query settings' }));
    expect(mocks.upsert).toHaveBeenCalledWith(
      COMMON_QUERY_CONFIG_KEY,
      expect.objectContaining({
        default_city: 'Springfield, Missouri',
        country_code: 'US',
        timezone: '',
      }),
      false
    );
  });
  it('offers only cities and updates both saved fields without searching', async () => {
    mocks.read.mockResolvedValue({ default_city: 'Paris', country_code: 'FR' });
    const lookup = vi.fn();
    vi.stubGlobal('fetch', lookup);
    show();
    await screen.findByText('Paris · France');
    fireEvent.keyDown(screen.getByLabelText('Default city'), { key: 'ArrowDown' });
    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Paris · France' })).toBeVisible()
    );
    expect(screen.queryByRole('option', { name: 'No default city' })).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: 'Beijing · China' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save query settings' }));
    expect(mocks.upsert).toHaveBeenCalledWith(
      COMMON_QUERY_CONFIG_KEY,
      expect.objectContaining({ default_city: 'Beijing', country_code: 'CN' }),
      false
    );
    expect(lookup).not.toHaveBeenCalled();
  });
  it('finds the municipality ahead of smaller exact-name settlements', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        json: async () => ({
          results: [
            new URL(url).searchParams.get('name') === '吉林市'
              ? { name: '吉林市', admin1: '吉林', country_code: 'CN', feature_code: 'PPLA2' }
              : { name: '吉林', admin1: '广西', country_code: 'CN', feature_code: 'PPL' },
          ],
        }),
      }))
    );
    show();
    const input = screen.getByLabelText('Default city');
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, { target: { value: '吉林' } });
    expect((await screen.findAllByRole('option'))[0]).toHaveTextContent('吉林市 · 吉林');
  });
  it('matches one Chinese character locally, including non-prefix matches', async () => {
    const lookup = vi.fn();
    vi.stubGlobal('fetch', lookup);
    show();
    const input = screen.getByLabelText('Default city');
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, { target: { value: '吉' } });
    expect((await screen.findAllByRole('option'))[0]).toHaveTextContent('吉林市');
    expect(screen.getByRole('option', { name: /延吉/ })).toBeInTheDocument();
    expect(lookup).not.toHaveBeenCalled();
  });
});
