import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { vi, it, expect } from 'vitest';
import ModelContextSettings from './ModelContextSettings';
import type { ProviderDetails } from '../../../types/providers';
import { acpReadProviderConfig, acpSaveProviderConfig } from '../../../acp/providers';
vi.mock('../../../i18n', () => ({ currentLocale: 'en', useIntl: () => ({ locale: 'en' }) }));
vi.mock('../../../acp/providers', () => ({
  acpReadProviderConfig: vi.fn(),
  acpSaveProviderConfig: vi.fn(),
}));
it('shows unknown capacity honestly and saves or clears only the selected model', async () => {
  const initial = [
    {
      key: 'contextWindow:one',
      value: JSON.stringify({ configured: null, contextWindow: 32768, contextSource: 'fallback' }),
      isSet: false,
      isSecret: false,
      required: false,
    },
  ];
  vi.mocked(acpSaveProviderConfig).mockResolvedValue();
  vi.mocked(acpReadProviderConfig)
    .mockResolvedValueOnce(initial)
    .mockResolvedValueOnce(
      initial.map((field) =>
        field.key === 'contextWindow:one'
          ? {
              ...field,
              isSet: true,
              value: JSON.stringify({
                configured: 131072,
                contextWindow: 131072,
                contextSource: 'configured',
              }),
            }
          : field
      )
    )
    .mockResolvedValue(initial);
  const providers = [
    { name: 'p', metadata: { display_name: 'LAN', known_models: [{ name: 'one' }] } },
  ] as ProviderDetails[];
  render(<ModelContextSettings providers={providers} />);
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
  await waitFor(() => expect(screen.getByRole('option', { name: /Auto-detect/ })).toBeVisible());
  fireEvent.click(screen.getByRole('option', { name: /one/ }));
  const toggle = await screen.findByRole('button', { name: /Context limit/ });
  await waitFor(() => expect(toggle).toBeEnabled());
  expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
  fireEvent.click(toggle);
  expect(screen.getByText(/capacity unconfirmed/)).toBeVisible();
  expect(screen.getByText(/manual.*takes priority/i)).toBeVisible();
  const input = screen.getByLabelText('Context capacity tokens');
  fireEvent.change(input, { target: { value: '131072' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(acpSaveProviderConfig).toHaveBeenCalledWith(
      'p',
      [{ key: 'contextWindow:one', value: '131072' }],
      []
    )
  );
  await screen.findByText(/Saved for the next prompt/);
  await waitFor(() => expect(toggle).toBeEnabled());
  expect(toggle).toHaveTextContent('131,072');
  expect(toggle).toHaveTextContent('Custom');
  fireEvent.click(toggle);
  fireEvent.change(screen.getByLabelText('Context capacity tokens'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(acpSaveProviderConfig).toHaveBeenLastCalledWith('p', [], ['contextWindow:one'])
  );
  await waitFor(() => expect(toggle).toHaveTextContent('32,768'));
  expect(toggle).toHaveTextContent('Default');
});

it('saves a request budget without changing model capacity and can return to automatic defaults', async () => {
  const initial = [
    {
      key: 'contextWindow:one',
      value: JSON.stringify({ configured: null, contextWindow: 262144, contextSource: 'fallback' }),
      isSet: false,
      isSecret: false,
      required: false,
    },
    {
      key: 'maxTokens:one',
      value: JSON.stringify({
        configured: null,
        capacityTokens: 65536,
        capacitySource: 'service',
        defaultTokens: 65536,
      }),
      isSet: false,
      isSecret: false,
      required: false,
    },
  ];
  vi.mocked(acpSaveProviderConfig).mockClear().mockResolvedValue();
  vi.mocked(acpReadProviderConfig)
    .mockResolvedValueOnce(initial)
    .mockResolvedValue(
      initial.map((field) =>
        field.key === 'maxTokens:one'
          ? {
              ...field,
              value: JSON.stringify({ ...JSON.parse(field.value), configured: 32768 }),
            }
          : field
      )
    );
  const providers = [
    { name: 'p', metadata: { display_name: 'LAN', known_models: [{ name: 'one' }] } },
  ] as ProviderDetails[];
  render(<ModelContextSettings providers={providers} />);
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
  await waitFor(() => expect(screen.getByRole('option', { name: /Auto-detect/ })).toBeVisible());
  fireEvent.click(screen.getByRole('option', { name: /one/ }));
  const toggle = await screen.findByRole('button', { name: /Output per response/ });
  await waitFor(() => expect(toggle).toBeEnabled());
  expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
  fireEvent.click(toggle);
  expect(screen.getByText(/Output capacity/)).toBeVisible();
  const input = screen.getByLabelText('Output budget tokens');
  fireEvent.change(input, { target: { value: '131072' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(acpSaveProviderConfig).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: '32768' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(acpSaveProviderConfig).toHaveBeenCalledWith(
      'p',
      [{ key: 'maxTokens:one', value: '32768' }],
      []
    )
  );
  await screen.findByText(/Saved for the next prompt/);
  await waitFor(() => expect(toggle).toBeEnabled());
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole('button', { name: 'Reset to automatic' }));
  await waitFor(() =>
    expect(acpSaveProviderConfig).toHaveBeenLastCalledWith('p', [], ['maxTokens:one'])
  );
});

it('auto-detect asks before clearing only the selected context override', async () => {
  vi.mocked(acpSaveProviderConfig).mockClear().mockResolvedValue();
  vi.mocked(acpReadProviderConfig).mockReset().mockResolvedValue([{
    key: 'contextWindow:one', isSet: true, isSecret: false, required: false,
    value: JSON.stringify({ configured: 131072, contextWindow: 131072, contextSource: 'configured' }),
  }]);
  render(<ModelContextSettings providers={[
    { name: 'p', metadata: { display_name: 'Local', known_models: [{ name: 'one' }, { name: 'two' }] } },
  ] as ProviderDetails[]} />);
  const picker = screen.getByRole('combobox');
  fireEvent.keyDown(picker, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: /one/ }));
  await screen.findByText('131,072');
  fireEvent.keyDown(picker, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: /Auto-detect/ }));
  expect(acpSaveProviderConfig).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Auto-detect' }));
  await waitFor(() => expect(acpSaveProviderConfig).toHaveBeenCalledWith('p', [], ['contextWindow:one']));
  await screen.findByText(/Each model uses/);
});
