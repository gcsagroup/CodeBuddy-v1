import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { acpListProviderDetails } from '../../../acp/providers';
import type { ProviderDetails } from '../../../types/providers';
import { IntlTestWrapper } from '../../../i18n/test-utils';
import { fetchModelsForProviders } from '../../settings/models/modelInterface';
import { RecipeModelSelector } from './RecipeModelSelector';
import userEvent from '@testing-library/user-event';

vi.mock('../../../acp/providers', () => ({
  acpListProviderDetails: vi.fn(),
}));

vi.mock('../../settings/models/modelInterface', () => ({
  fetchModelsForProviders: vi.fn(),
}));

describe('RecipeModelSelector', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchModelsForProviders).mockResolvedValue([]);
  });

  it('does not discover models for activation-disabled configured providers', async () => {
    const disabledProvider = providerDetails('nvidia', false);
    const enabledProvider = providerDetails('ollama_cloud', true);
    vi.mocked(acpListProviderDetails).mockResolvedValue([disabledProvider, enabledProvider]);

    render(<RecipeModelSelector onProviderChange={vi.fn()} onModelChange={vi.fn()} />, {
      wrapper: IntlTestWrapper,
    });

    await waitFor(() => expect(fetchModelsForProviders).toHaveBeenCalledWith([enabledProvider]));
  });

  it('keeps successful provider lists and saved values when another provider fails, without exposing raw error details', async () => {
    const failed = providerDetails('failed-provider', true),
      working = providerDetails('working-provider', true);
    vi.mocked(acpListProviderDetails).mockResolvedValue([failed, working]);
    vi.mocked(fetchModelsForProviders).mockResolvedValue([
      {
        provider: failed,
        models: null,
        error: 'https://secret.invalid/?token=must-not-render',
        warning: null,
      },
      {
        provider: working,
        models: [{ name: 'available-model', provider: working.name }],
        error: null,
        warning: null,
      },
    ]);
    const onModelChange = vi.fn();
    const view = render(
      <RecipeModelSelector
        appearance="agent"
        selectedProvider={failed.name}
        selectedModel="saved-model"
        onProviderChange={vi.fn()}
        onModelChange={onModelChange}
      />,
      { wrapper: IntlTestWrapper }
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Could not read the model list for failed-provider'
    );
    expect(screen.queryByText(/must-not-render/)).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Model' })).toHaveValue('saved-model')
    );
    expect(onModelChange).not.toHaveBeenCalled();
    view.rerender(
      <RecipeModelSelector
        appearance="agent"
        selectedProvider={working.name}
        selectedModel="available-model"
        onProviderChange={vi.fn()}
        onModelChange={onModelChange}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back to model list' }));
    await waitFor(() => expect(screen.getByLabelText('Model')).toBeEnabled());
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Model' }), {
      key: 'ArrowDown',
    });
    expect(await screen.findByRole('option', { name: 'available-model' })).toBeVisible();
    expect(onModelChange).not.toHaveBeenCalled();
  });

  it('shows a configured-list fallback and preserves an unknown saved connection and custom model', async () => {
    const provider = providerDetails('fallback-provider', true);
    vi.mocked(acpListProviderDetails).mockResolvedValue([provider]);
    vi.mocked(fetchModelsForProviders).mockResolvedValue([
      {
        provider,
        models: [{ name: 'configured-model', provider: provider.name }],
        error: null,
        warning: 'Raw upstream trace',
      },
    ]);
    const onModelChange = vi.fn();
    render(
      <RecipeModelSelector
        selectedProvider="missing-connection"
        selectedModel="custom-model"
        onProviderChange={vi.fn()}
        onModelChange={onModelChange}
      />,
      { wrapper: IntlTestWrapper }
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'showing configured models instead'
    );
    expect(screen.getByText('missing-connection (not in this list)')).toBeVisible();
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Model (Optional)' })).toHaveValue('custom-model')
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back to model list' }));
    expect(onModelChange).not.toHaveBeenCalled();
  });

  it('selects same-name agent models by connection and keeps manual entry available', async () => {
    const providers = ['east', 'west'].map((id) => providerDetails(id, true));
    vi.mocked(acpListProviderDetails).mockResolvedValue(providers);
    vi.mocked(fetchModelsForProviders).mockResolvedValue(
      providers.map((provider) => ({
        provider,
        models: [{ name: 'shared', provider: provider.name }],
        error: null,
        warning: null,
      }))
    );
    const change = vi.fn();
    const user = userEvent.setup();
    render(
      <RecipeModelSelector
        appearance="agent"
        selectedProvider="east"
        selectedModel="shared"
        onProviderChange={vi.fn()}
        onModelChange={vi.fn()}
        onSelectionChange={change}
      />,
      { wrapper: IntlTestWrapper }
    );
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Model' })).toBeEnabled()
    );
    const search = screen.getByRole('combobox', { name: 'Model' });
    await user.type(search, 'west');
    expect(screen.queryByRole('option', { name: /shared.*east/ })).toBeNull();
    await user.click(await screen.findByRole('option', { name: /shared.*west/ }));
    expect(change).toHaveBeenLastCalledWith('west', 'shared');
    await user.click(search);
    await user.click(await screen.findByRole('option', { name: /Enter a model not listed.*east/ }));
    expect(screen.getByRole('textbox', { name: 'Model' })).toHaveValue('shared');
    await user.click(screen.getByRole('button', { name: 'Back to model list' }));
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
  });

  it('lets Enter choose the exact local model during refresh without resetting on a miss', async () => {
    const provider = providerDetails('configured', true);
    provider.metadata.known_models = ['example-flash', 'example', 'a', 'b', 'c', 'd']
      .map(name => ({ name, context_limit: 1024 }));
    vi.mocked(acpListProviderDetails).mockResolvedValue([provider]);
    vi.mocked(fetchModelsForProviders).mockReturnValueOnce(new Promise(() => {}));
    const change = vi.fn();
    const user = userEvent.setup();
    render(
      <RecipeModelSelector appearance="agent" inheritLabel="Use current chat"
        selectedProvider="configured" selectedModel="example-flash"
        onProviderChange={vi.fn()} onModelChange={vi.fn()} onSelectionChange={change} />,
      { wrapper: IntlTestWrapper }
    );
    await waitFor(() => expect(fetchModelsForProviders).toHaveBeenCalled());
    const input = await screen.findByRole('combobox', { name: 'Model' });
    await user.type(input, 'example');
    expect(screen.getByRole('option', {name: 'Use current chat'})).toBeVisible();
    await user.keyboard('{Enter}');
    expect(change).toHaveBeenCalledWith('configured', 'example');
    await user.type(input, 'no-such-model{Enter}');
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('keeps agent values on Backspace and resets through the explicit inherited option', async () => {
    const provider = providerDetails('configured', true);
    vi.mocked(acpListProviderDetails).mockResolvedValue([provider]);
    vi.mocked(fetchModelsForProviders).mockResolvedValue([
      {
        provider,
        models: [{ name: 'model', provider: provider.name }],
        error: null,
        warning: null,
      },
    ]);
    const onSelectionChange = vi.fn(),
      user = userEvent.setup();
    render(
      <RecipeModelSelector
        appearance="agent"
        inheritLabel="Use caller settings"
        selectedProvider={provider.name}
        selectedModel="model"
        onProviderChange={vi.fn()}
        onModelChange={vi.fn()}
        onSelectionChange={onSelectionChange}
      />,
      { wrapper: IntlTestWrapper }
    );
    const input = await screen.findByRole('combobox', { name: 'Model' });
    await waitFor(() => expect(input).toBeEnabled());
    await user.click(input);
    await screen.findByRole('listbox');
    await user.keyboard('{Escape}{Backspace}');
    expect(onSelectionChange).not.toHaveBeenCalled();
    await user.click(input);
    await user.click(await screen.findByRole('option', { name: 'Use caller settings' }));
    expect(onSelectionChange).toHaveBeenLastCalledWith(undefined, undefined);
  });
});

function providerDetails(name: string, activationEnabled: boolean): ProviderDetails {
  return {
    name,
    is_configured: true,
    provider_type: 'Declarative',
    metadata: {
      name,
      display_name: name,
      description: '',
      default_model: '',
      model_doc_link: '',
      known_models: [],
      setup_steps: [],
      config_keys: activationEnabled
        ? []
        : [
            {
              name: 'API_KEY',
              oauth_flow: false,
              primary: true,
              required: true,
              secret: true,
              credential_validation_supported: false,
              credential_validation_unavailable_reason: 'Provider activation is disabled',
            },
          ],
    },
  };
}
