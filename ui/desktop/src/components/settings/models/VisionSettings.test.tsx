import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { IntlTestWrapper } from '../../../i18n/test-utils';
import {
  readCodeProModelRouting,
  saveCodeProModelRouting,
  DISABLED_CODEPRO_MODEL_ROUTING,
} from '../../../acp/codeproModelRouting';
import type { ProviderDetails } from '../../../types/providers';
import VisionSettings from './VisionSettings';
vi.mock('../../../../../../runtime/default-model.json', () => ({
  default: {
    providerId: 'custom_codebuddy_lan',
    modelId: 'fixture-chat-model',
    visionModelId: 'CUA-S1-Qwen3.5-4B',
  },
}));
vi.mock('../../../acp/codeproModelRouting', async (original) => ({
  ...(await original<typeof import('../../../acp/codeproModelRouting')>()),
  readCodeProModelRouting: vi.fn(),
  saveCodeProModelRouting: vi.fn(),
}));
it('shows main-model-first as the first choice and describes the configured model as a backup', async () => {
  const route = { enabled: true, mode: 'auto' as const, providerId: 'custom_codebuddy_lan', modelId: 'CUA-S1-Qwen3.5-4B' };
  vi.mocked(readCodeProModelRouting).mockResolvedValue({ ...DISABLED_CODEPRO_MODEL_ROUTING, visionRoute: route });
  render(<VisionSettings providers={[
    { name: 'custom_codebuddy_lan', metadata: { display_name: 'CodeBuddy LAN', known_models: [] } },
  ] as unknown as ProviderDetails[]} />, { wrapper: IntlTestWrapper });
  expect(await screen.findByRole('radio', { name: 'Main model first' })).toBeChecked();
  expect(screen.getAllByRole('radio')[0]).toHaveAccessibleName('Main model first');
  expect(screen.getByRole('combobox', { name: 'Backup image model' })).toBeEnabled();
  fireEvent.click(screen.getByRole('radio', { name: 'Main model only' }));
  expect(screen.queryByRole('combobox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('radio', { name: 'Main model first' })).toBeChecked();
  expect(screen.getByRole('combobox', { name: 'Backup image model' })).toBeEnabled();
  expect(saveCodeProModelRouting).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Save settings' })).toBeNull();
});
it('offers the built-in vision model to an existing connection and saves only the intended route', async () => {
  const existing = { ...DISABLED_CODEPRO_MODEL_ROUTING, maxParallelCoders: 3 };
  vi.mocked(readCodeProModelRouting).mockResolvedValue(existing);
  const providers = [
    { name: 'custom_codebuddy_lan', metadata: { display_name: 'CodeBuddy LAN', known_models: [] } },
  ] as unknown as ProviderDetails[];
  render(<VisionSettings providers={providers} />, {
    wrapper: IntlTestWrapper,
  });
  fireEvent.click(await screen.findByRole('radio', { name: 'Dedicated model' }));
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Vision model' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: /CUA-S1-Qwen3.5-4B/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
  await waitFor(() =>
    expect(saveCodeProModelRouting).toHaveBeenCalledWith({
      ...existing,
      visionRoute: {
        providerId: 'custom_codebuddy_lan',
        modelId: 'CUA-S1-Qwen3.5-4B',
        mode: 'always',
        enabled: true,
      },
    })
  );
  expect(screen.queryByText('Advanced image capabilities')).toBeNull();
  expect(screen.queryByRole('button', { name: /more models/i })).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: 'Main model only' }));
  expect(screen.queryByRole('combobox')).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: 'Dedicated model' }));
  const selected = screen.getByText('CUA-S1-Qwen3.5-4B', {
    selector: '.settings-select__single-value span',
  }).closest('[title]');
  expect(selected).toHaveTextContent(/^CUA-S1-Qwen3.5-4B$/);
  expect(selected).toHaveAttribute('title', 'CUA-S1-Qwen3.5-4B · CodeBuddy LAN');
  expect(screen.queryByRole('button', { name: 'Save settings' })).toBeNull();
});

it('keeps duplicate model names distinguishable and searchable by connection', async () => {
  vi.mocked(readCodeProModelRouting).mockResolvedValue(DISABLED_CODEPRO_MODEL_ROUTING);
  const providers = ['Studio', 'Office'].map((name) => ({
    name,
    metadata: {
      display_name: name + ' cloud',
      known_models: ['hy4', 'small', 'large', 'medium'].map((model) => ({ name: model })),
    },
  })) as unknown as ProviderDetails[];
  render(<VisionSettings providers={providers} />, { wrapper: IntlTestWrapper });
  fireEvent.click(await screen.findByRole('radio', { name: 'Dedicated model' }));
  const input = screen.getByRole('combobox', { name: 'Vision model' });
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  await waitFor(() => expect(screen.getByRole('option', { name: /hy4.*Studio cloud/ })).toBeVisible());
  fireEvent.change(input, { target: { value: 'Office cloud' } });
  expect(screen.queryByRole('option', { name: /Studio cloud/ })).toBeNull();
  fireEvent.click(screen.getByRole('option', { name: /hy4.*Office cloud/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
  await waitFor(() => expect(saveCodeProModelRouting).toHaveBeenCalledWith(
    expect.objectContaining({
      visionRoute: { providerId: 'Office', modelId: 'hy4', mode: 'always', enabled: true },
    })
  ));
});
