import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { IntlTestWrapper } from '../../../i18n/test-utils';
import {
  readCodeProModelRouting,
  saveCodeProModelRouting,
  DISABLED_CODEPRO_MODEL_ROUTING,
} from '../../../acp/codeproModelRouting';
import type { ProviderDetails } from '../../../types/providers';
import VisionSettings from './VisionSettings';
import { checkImageInput } from '../../../acp/modelCapabilities';
vi.mock('../../../acp/modelCapabilities', () => ({
  checkImageInput: vi.fn(),
}));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(checkImageInput).mockImplementation(async (_provider, _model, verify) => verify ? 'verified' : 'unchecked');
});

async function verifySelection() {
  await screen.findByText(/generated test image/);
  expect(screen.queryByRole('button', { name: 'Verify image input' })).toBeNull();
  expect(vi.mocked(checkImageInput).mock.calls.every(([, , verify]) => !verify)).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Verify and save' }));
  await screen.findByText('Verified and saved');
  expect(saveCodeProModelRouting).toHaveBeenCalledTimes(1);
}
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
it('offers an advertised vision model from an existing connection and saves only the intended route', async () => {
  const existing = { ...DISABLED_CODEPRO_MODEL_ROUTING, maxParallelCoders: 3 };
  vi.mocked(readCodeProModelRouting).mockResolvedValue(existing);
  const providers = [
    { name: 'custom_codebuddy_lan', metadata: { display_name: 'CodeBuddy LAN', known_models: [{ name: 'CUA-S1-Qwen3.5-4B' }] } },
  ] as unknown as ProviderDetails[];
  render(<VisionSettings providers={providers} />, {
    wrapper: IntlTestWrapper,
  });
  fireEvent.click(await screen.findByRole('radio', { name: 'Dedicated model' }));
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Vision model' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: /CUA-S1-Qwen3.5-4B/ }));
  await verifySelection();
  await waitFor(() =>
    expect(saveCodeProModelRouting).toHaveBeenCalledWith({
      ...existing,
      visionRoute: {
        providerId: 'custom_codebuddy_lan',
        modelId: 'CUA-S1-Qwen3.5-4B',
        mode: 'always',
        enabled: true,
      },
    }, true)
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
  await verifySelection();
  expect(checkImageInput).toHaveBeenLastCalledWith('Office', 'hy4', true);
  await waitFor(() => expect(saveCodeProModelRouting).toHaveBeenCalledWith(
    expect.objectContaining({
      visionRoute: { providerId: 'Office', modelId: 'hy4', mode: 'always', enabled: true },
    }), true
  ));
});

const localProviders = [{ name: 'local', metadata: { display_name: 'Local', known_models: [{ name: 'cua-s1' }] } }] as unknown as ProviderDetails[];

it('blocks repeat requests for text-only deployments and lets a different model verify and save', async () => {
  vi.mocked(readCodeProModelRouting).mockResolvedValue(DISABLED_CODEPRO_MODEL_ROUTING);
  vi.mocked(checkImageInput).mockResolvedValueOnce('unchecked').mockResolvedValueOnce('unsupported');
  const providers = [{ name: 'cloud', metadata: { display_name: 'Cloud', known_models: [{ name: 'plain' }, { name: 'vision' }] } }];
  render(<VisionSettings providers={providers as unknown as ProviderDetails[]} />, { wrapper: IntlTestWrapper });
  fireEvent.click(await screen.findByRole('radio', { name: 'Dedicated model' }));
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: /plain/ }));
  await screen.findByText(/generated test image/);
  fireEvent.click(screen.getByRole('button', { name: 'Verify and save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('does not accept images');
  const blocked = screen.getByRole('button', { name: 'Verify and save' });
  expect(blocked).toBeDisabled();
  fireEvent.click(blocked);
  expect(checkImageInput).toHaveBeenCalledTimes(2);
  expect(saveCodeProModelRouting).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: /vision/ }));
  await screen.findByText(/generated test image/);
  fireEvent.click(screen.getByRole('button', { name: 'Verify and save' }));
  await screen.findByText('Verified and saved');
  expect(checkImageInput).toHaveBeenLastCalledWith('cloud', 'vision', true);
});

it('requires a correct answer for an alias and retries without writing a manual override', async () => {
  vi.mocked(readCodeProModelRouting).mockResolvedValue(DISABLED_CODEPRO_MODEL_ROUTING);
  vi.mocked(checkImageInput).mockResolvedValueOnce('unchecked').mockResolvedValueOnce('unconfirmed');
  render(<VisionSettings providers={localProviders} />, { wrapper: IntlTestWrapper });
  fireEvent.click(await screen.findByRole('radio', { name: 'Dedicated model' }));
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: /cua-s1/ }));
  await screen.findByText(/generated test image/);
  fireEvent.click(screen.getByRole('button', { name: 'Verify and save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/answer did not match/);
  expect(saveCodeProModelRouting).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Verify and save' }));
  await screen.findByText('Verified and saved');
  expect(checkImageInput).toHaveBeenLastCalledWith('local', 'cua-s1', true);
  expect(saveCodeProModelRouting).toHaveBeenCalledTimes(1);
});

it('shows a cached successful check without sending a second image and allows retesting', async () => {
  vi.mocked(readCodeProModelRouting).mockResolvedValue({ ...DISABLED_CODEPRO_MODEL_ROUTING,
    visionRoute: { enabled: true, mode: 'auto', providerId: 'local', modelId: 'cua-s1' } });
  vi.mocked(checkImageInput).mockResolvedValueOnce('verified').mockResolvedValueOnce('quota');
  render(<VisionSettings providers={localProviders} />, { wrapper: IntlTestWrapper });
  await screen.findByText('Image input verified');
  expect(checkImageInput).toHaveBeenCalledExactlyOnceWith('local', 'cua-s1', false);
  fireEvent.click(screen.getByRole('button', { name: 'Verify again' }));
  expect(await screen.findByText(/Check your quota/)).toBeVisible();
  expect(saveCodeProModelRouting).not.toHaveBeenCalled();
});

it('keeps the draft on save failure and retries the write without charging for another image', async () => {
  vi.mocked(readCodeProModelRouting).mockResolvedValue(DISABLED_CODEPRO_MODEL_ROUTING);
  vi.mocked(saveCodeProModelRouting).mockRejectedValueOnce(new Error('internal details'));
  render(<VisionSettings providers={localProviders} />, { wrapper: IntlTestWrapper });
  fireEvent.click(await screen.findByRole('radio', { name: 'Dedicated model' }));
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: /cua-s1/ }));
  await screen.findByText(/generated test image/);
  fireEvent.click(screen.getByRole('button', { name: 'Verify and save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
  expect(screen.queryByText('Verified and saved')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
  await screen.findByText('Verified and saved');
  expect(vi.mocked(checkImageInput).mock.calls.filter(([, , verify]) => verify)).toHaveLength(1);
  expect(saveCodeProModelRouting).toHaveBeenCalledTimes(2);
});
