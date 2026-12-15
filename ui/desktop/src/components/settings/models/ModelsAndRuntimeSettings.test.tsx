import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { acpListProviderDetails } from '../../../acp/providers';
import { acpReadConfig, acpUpsertConfig } from '../../../acp/config';
import ModelsAndRuntimeSettings from './ModelsAndRuntimeSettings';

vi.mock('../../../i18n', () => ({
  currentLocale: 'en',
  defineMessages: <T,>(messages: T) => messages,
  useIntl: () => ({
    locale: 'en',
    formatMessage: (message: { defaultMessage: string }) => message.defaultMessage,
  }),
}));

vi.mock('../../../acp/providers', () => ({
  acpListProviderDetails: vi.fn(),
  acpListProviderModels: vi.fn().mockResolvedValue([]),
}));

vi.mock('./ModelsSection', () => ({
  default: ({ showProviderConfiguration }: { showProviderConfiguration?: boolean }) => (
    <div>
      current-model-settings
      <span data-testid="provider-configuration-visibility">
        {showProviderConfiguration === false ? 'hidden' : 'visible'}
      </span>
    </div>
  ),
}));
vi.mock('../../../acp/config', () => ({
  acpReadConfig: vi.fn().mockResolvedValue(null),
  acpUpsertConfig: vi.fn(),
}));
vi.mock('../providers/ProviderGrid', () => ({
  default: function ProviderGridFixture({
    providers,
    refreshProviders,
  }: {
    providers: Array<{ name: string }>;
    refreshProviders: () => Promise<void>;
  }) {
    const [selectionOpen, setSelectionOpen] = useState(false);
    return (
      <div data-testid="custom-provider-grid">
        {providers.map((provider) => provider.name).join(',')}
        <button
          onClick={async () => {
            await refreshProviders();
            setSelectionOpen(true);
          }}
        >
          Save connection
        </button>
        {selectionOpen && <div role="dialog">Choose saved model</div>}
      </div>
    );
  },
}));

const customProvider = {
  category: 'model' as const,
  is_configured: true,
  metadata: {
    config_keys: [],
    default_model: 'local-model',
    description: 'Self-hosted endpoint',
    display_name: 'Studio endpoint',
    known_models: [],
    model_doc_link: '',
    name: 'studio',
  },
  name: 'studio',
  provider_type: 'Custom' as const,
};

const vendorProvider = {
  ...customProvider,
  name: 'vendor',
  provider_type: 'Builtin' as const,
};

const unfinishedCustomProvider = {
  ...customProvider,
  name: 'unfinished-custom',
  is_configured: false,
};

describe('ModelsAndRuntimeSettings', () => {
  it('opens speech settings from the grouped model services menu', async () => {
    render(<ModelsAndRuntimeSettings setView={vi.fn()} active />);
    fireEvent.click(screen.getByRole('button', { name: 'Speech recognition and synthesis' }));
    expect(await screen.findByText('Endpoint URL')).toBeVisible();
    expect(screen.getByText('Streaming PCM or QwenTTS NDJSON')).toBeVisible();
  });
  it('reloads connections when settings reopen and ignores an older response', async () => {
    let resolveOld!: (value: typeof customProvider[]) => void;
    vi.mocked(acpListProviderDetails).mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }));
    const view = render(<ModelsAndRuntimeSettings setView={vi.fn()} active />);
    view.rerender(<ModelsAndRuntimeSettings setView={vi.fn()} active={false} />);
    vi.mocked(acpListProviderDetails).mockResolvedValue([{ ...customProvider, name: 'latest-disabled', enabled: false }]);
    view.rerender(<ModelsAndRuntimeSettings setView={vi.fn()} active />);
    fireEvent.click(screen.getByRole('button', { name: 'Models and connections' }));
    await waitFor(() => expect(screen.getByTestId('custom-provider-grid')).toHaveTextContent('latest-disabled'));
    await act(async () => resolveOld([customProvider]));
    expect(screen.getByTestId('custom-provider-grid')).toHaveTextContent('latest-disabled');
  });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(acpReadConfig).mockImplementation(async (key) =>
      key === 'subagentLimits' ? { maxDepth: 1, maxActiveSubagents: 3 } : null
    );
    vi.mocked(acpListProviderDetails).mockResolvedValue([
      vendorProvider,
      unfinishedCustomProvider,
      customProvider,
    ]);
  });

  it('opens compaction from the existing menu and retains its draft before saving the optional model', async () => {
    vi.mocked(acpListProviderDetails).mockResolvedValue([
      {
        ...customProvider,
        metadata: {
          ...customProvider.metadata,
          known_models: [{ name: 'backup-one', context_limit: 196608 }],
        },
      },
    ]);
    render(<ModelsAndRuntimeSettings setView={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Context compaction' }));
    const select = screen.getByRole('combobox', { name: 'Backup model' });
    await waitFor(() => expect(select).toBeEnabled());
    fireEvent.keyDown(select, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: /backup-one/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Context compaction' }));
    expect(screen.getByText(/backup-one/, { selector: '.settings-select__single-value' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Saved. Applies to the next compaction.');
    expect(acpUpsertConfig).toHaveBeenLastCalledWith('compactionFallbackModel', {
      model: { providerId: 'studio', modelId: 'backup-one' },
    });
  });

  it('shows the external server switch below model connections without placeholder models', async () => {
    render(<ModelsAndRuntimeSettings setView={vi.fn()} />);
    expect(screen.queryByTestId('custom-provider-grid')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Models and connections' }));
    expect(screen.queryByText(/CodeBuddy model.*In development/)).not.toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'External server' })).toBeVisible();
    expect(screen.getByText('Custom model connections')).toBeInTheDocument();
    expect(screen.queryByText('current-model-settings')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('custom-provider-grid')).toHaveTextContent('studio')
    );
    expect(screen.getByTestId('custom-provider-grid')).not.toHaveTextContent('vendor');
    expect(screen.getByTestId('custom-provider-grid')).toHaveTextContent('unfinished-custom');
    fireEvent.click(screen.getByRole('button', { name: 'Back to menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Subagents' }));
    await waitFor(() => expect(screen.getByLabelText('Maximum parallel subagents')).toHaveValue(3));
    expect(screen.queryByRole('combobox', { name: 'Model' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Project exploration' })).not.toBeInTheDocument();
  });

  it('keeps only runtime limits in the subagent settings page', async () => {
    render(<ModelsAndRuntimeSettings setView={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Subagents' }));
    await waitFor(() => expect(screen.getByLabelText('Maximum parallel subagents')).toHaveValue(3));
    expect(screen.queryByText('Model console')).not.toBeInTheDocument();
    expect(screen.queryByText('Built-in local model management')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Runtime limits' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add subagent' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Project exploration' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Web research' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Configure agent models' })
    ).not.toBeInTheDocument();
  });

  it('does not restore the GGUF console through the old deep-link state', () => {
    render(<ModelsAndRuntimeSettings setView={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Subagents' }));

    expect(screen.queryByText('local-runtime-console')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Runtime limits' })).toBeInTheDocument();
  });

  it.each([false, true])(
    'preserves model selection through catalog refresh (failure: %s)',
    async (fails) => {
      render(<ModelsAndRuntimeSettings setView={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Models and connections' }));
      await screen.findByTestId('custom-provider-grid');
      let finishRefresh!: () => void;
      vi.mocked(acpListProviderDetails).mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            finishRefresh = () =>
              fails ? reject(new Error('temporary catalog failure')) : resolve([customProvider]);
          })
      );
      fireEvent.click(screen.getByRole('button', { name: 'Save connection' }));
      expect(screen.getByTestId('custom-provider-grid')).toBeInTheDocument();
      await act(async () => finishRefresh());
      expect(await screen.findByRole('dialog')).toHaveTextContent('Choose saved model');
      if (fails) {
        expect(
          screen.getByText(
            'Custom connections could not be loaded. Your saved configuration was not changed.'
          )
        ).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
        await waitFor(() =>
          expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
        );
        expect(screen.getByRole('dialog')).toHaveTextContent('Choose saved model');
      }
    }
  );

  it('returns directly to the menu and preserves unsaved limits when revisiting', async () => {
    render(<ModelsAndRuntimeSettings setView={vi.fn()} />);
    expect(acpReadConfig).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Subagents' }));
    await waitFor(() => expect(screen.getByLabelText('Maximum recursion depth')).toHaveValue(1));
    fireEvent.change(screen.getByLabelText('Maximum recursion depth'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Back to menu' }));
    expect(screen.getByLabelText('Maximum recursion depth')).not.toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Models and connections' }));
    await screen.findByTestId('custom-provider-grid');
    fireEvent.click(screen.getByRole('button', { name: 'Back to menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Subagents' }));
    expect(screen.getByLabelText('Maximum recursion depth')).toHaveValue(2);
    expect(screen.queryByRole('button', { name: 'Add subagent' })).not.toBeInTheDocument();
    expect(acpReadConfig).toHaveBeenCalledExactlyOnceWith('subagentLimits', false);
    expect(acpUpsertConfig).not.toHaveBeenCalled();
  });

  it.each(['menu', 'category'])(
    'cannot open a late connection dialog after leaving for %s',
    async (destination) => {
      const view = render(<ModelsAndRuntimeSettings setView={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Models and connections' }));
      await screen.findByTestId('custom-provider-grid');
      let finish!: () => void;
      vi.mocked(acpListProviderDetails).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = () => resolve([customProvider]);
          })
      );
      fireEvent.click(screen.getByRole('button', { name: 'Save connection' }));
      if (destination === 'menu')
        fireEvent.click(screen.getByRole('button', { name: 'Back to menu' }));
      else view.rerender(<ModelsAndRuntimeSettings setView={vi.fn()} active={false} />);
      await act(async () => finish());
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      if (destination === 'menu')
        fireEvent.click(screen.getByRole('button', { name: 'Models and connections' }));
      else view.rerender(<ModelsAndRuntimeSettings setView={vi.fn()} active />);
      await screen.findByTestId('custom-provider-grid');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    }
  );
});
