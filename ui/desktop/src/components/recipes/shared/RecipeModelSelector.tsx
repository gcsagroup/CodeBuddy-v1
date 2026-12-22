import { SearchableSelect } from '../../ui/SearchableSelect';
import { connectionLabels } from '../../ui/ModelName';
import { useEffect, useState, useCallback, useId, useRef } from 'react';
import { Select } from '../../ui/Select';
import { Input } from '../../ui/input';
import { acpListProviderDetails } from '../../../acp/providers';
import { fetchModelsForProviders } from '../../settings/models/modelInterface';
import { defineMessages, useIntl } from '../../../i18n';
import { providerActivationDisabledReason } from '../../../types/providers';

const i18n = defineMessages({
  fetchError: {
    id: 'recipeModelSelector.fetchError',
    defaultMessage: 'Failed to fetch models. Please try again later.',
  },
  providerListError: {
    id: 'recipeModelSelector.providerListError',
    defaultMessage:
      'Could not read the model list for {provider}. Saved selections are kept; you can enter a model manually.',
  },
  configuredFallback: {
    id: 'recipeModelSelector.configuredFallback',
    defaultMessage:
      '{provider}: could not read the remote list; showing configured models instead.',
  },
  providerNotListed: {
    id: 'recipeModelSelector.providerNotListed',
    defaultMessage: '{provider} (not in this list)',
  },
  providerLabel: {
    id: 'recipeModelSelector.providerLabel',
    defaultMessage: 'Provider (Optional)',
  },
  providerHint: {
    id: 'recipeModelSelector.providerHint',
    defaultMessage: 'Leave empty to use the default provider configured in settings',
  },
  selectProvider: {
    id: 'recipeModelSelector.selectProvider',
    defaultMessage: 'Select provider',
  },
  useDefaultProvider: {
    id: 'recipeModelSelector.useDefaultProvider',
    defaultMessage: 'Use default provider',
  },
  enterModelNotListed: {
    id: 'recipeModelSelector.enterModelNotListed',
    defaultMessage: 'Enter a model not listed...',
  },
  modelLabel: {
    id: 'recipeModelSelector.modelLabel',
    defaultMessage: 'Model (Optional)',
  },
  backToModelList: {
    id: 'recipeModelSelector.backToModelList',
    defaultMessage: 'Back to model list',
  },
  modelHint: {
    id: 'recipeModelSelector.modelHint',
    defaultMessage: 'Leave empty to use the default model for the selected provider',
  },
  enterCustomModel: {
    id: 'recipeModelSelector.enterCustomModel',
    defaultMessage: 'Enter custom model name',
  },
  loadingModels: {
    id: 'recipeModelSelector.loadingModels',
    defaultMessage: 'Loading models…',
  },
  selectModel: {
    id: 'recipeModelSelector.selectModel',
    defaultMessage: 'Select a model',
  },
});

interface RecipeModelSelectorProps {
  selectedProvider?: string;
  selectedModel?: string;
  onProviderChange: (provider: string | undefined) => void;
  onModelChange: (model: string | undefined) => void;
  onSelectionChange?: (provider: string | undefined, model: string | undefined) => void;
  appearance?: 'default' | 'agent';
  inheritLabel?: string;
}

export const RecipeModelSelector = ({
  selectedProvider,
  selectedModel,
  onProviderChange,
  onModelChange,
  onSelectionChange,
  appearance,
  inheritLabel,
}: RecipeModelSelectorProps) => {
  const intl = useIntl();
  const container = useRef<HTMLDivElement>(null);
  const [menuPortalTarget, setMenuPortalTarget] = useState<HTMLElement>();
  useEffect(() => {
    if (appearance === 'agent') {
      // Stay inside the active modal's focus boundary, outside clipped disclosures.
      setMenuPortalTarget(
        container.current?.closest<HTMLElement>('[role="dialog"]') ?? document.body
      );
    } else setMenuPortalTarget(undefined);
  }, [appearance]);
  const [providerOptions, setProviderOptions] = useState<{ value: string; label: string }[]>([]);
  const [inventory, setModelOptions] = useState<
    { options: { value: string; label: string; provider: string }[] }[]
  >([]);
  // Keep pointer and keyboard targets stable while fresh inventory arrives.
  const [openInventory, setOpenInventory] = useState<typeof inventory>();
  const modelOptions = openInventory ?? inventory;
  const providerInput = useId(),
    modelInput = useId();
  const [loadingModels, setLoadingModels] = useState(true);
  const [isCustomModel, setIsCustomModel] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [listIssues, setListIssues] = useState<{ provider: string; fallback: boolean }[]>([]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setFetchError(null);
        setListIssues([]);
        setLoadingModels(true);
        const providersResponse = await acpListProviderDetails();
        if (!active) return;
        const activeProviders = providersResponse.filter(
          (provider) =>
            provider.is_configured && providerActivationDisabledReason(provider) === null
        );

        setProviderOptions([
          { value: '', label: inheritLabel ?? intl.formatMessage(i18n.useDefaultProvider) },
          ...activeProviders.map(({ metadata, name }) => ({
            value: name,
            label: metadata.display_name,
          })),
        ]);

        const groupFor = (provider: string, models?: { name: string }[] | null) => ({
          options: [
            ...(models ?? []).map(({ name }) => ({ value: name, label: name, provider })),
            {
              value: `__custom__:${provider}`,
              label: intl.formatMessage(i18n.enterModelNotListed),
              provider,
            },
          ],
        });
        // Agent choices are controlled by the draft. Populate from the local
        // inventory immediately, then refresh options without writing a selection.
        if (appearance === 'agent') {
          setModelOptions(activeProviders.map(p => groupFor(p.name, p.metadata.known_models)));
        }
        const results = await fetchModelsForProviders(activeProviders);
        if (!active) return;
        // Keep raw upstream error text out of the UI; it can contain request URLs.
        setListIssues(
          results
            .filter((r) => r.error || r.warning)
            .map((r) => ({
              provider: r.provider.metadata.display_name,
              fallback: !r.error && Boolean(r.warning),
            }))
        );

        setModelOptions(results.map(({ provider, models }) => groupFor(provider.name, models)));
      } catch {
        if (active) setFetchError(intl.formatMessage(i18n.fetchError));
      } finally {
        if (active) setLoadingModels(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [intl, inheritLabel, appearance]);

  useEffect(() => {
    if ((appearance !== 'agent' || !onSelectionChange) && !loadingModels && selectedModel && selectedProvider) {
      const allModels = modelOptions.flatMap((group) => group.options);
      const modelExists = allModels.some(
        (opt) => opt.value === selectedModel && opt.provider === selectedProvider
      );
      if (!modelExists) {
        setIsCustomModel(true);
      }
    }
  }, [appearance, onSelectionChange, loadingModels, modelOptions, selectedModel, selectedProvider]);

  const filteredModelOptions = selectedProvider
    ? modelOptions.filter((group) => group.options[0]?.provider === selectedProvider)
    : [];

  const handleProviderChange = useCallback(
    (newValue: unknown) => {
      const option = newValue as { value: string; label: string } | null;
      const providerValue = option?.value || undefined;
      if (onSelectionChange) onSelectionChange(providerValue, undefined);
      else {
        onProviderChange(providerValue);
        onModelChange(undefined);
      }
      setIsCustomModel(false);
    },
    [onProviderChange, onModelChange, onSelectionChange]
  );

  const handleModelChange = useCallback(
    (newValue: unknown) => {
      const option = newValue as { value: string; label: string; provider: string } | null;
      if (option?.value.startsWith('__custom__:')) {
        setIsCustomModel(true);
      } else {
        setIsCustomModel(false);
        if (onSelectionChange) onSelectionChange(selectedProvider, option?.value || undefined);
        else onModelChange(option?.value || undefined);
      }
    },
    [onModelChange, onSelectionChange, selectedProvider]
  );

  const grouped = appearance === 'agent' && onSelectionChange && !isCustomModel;
  const connections = connectionLabels(
    providerOptions.filter((p) => p.value).map((p) => ({ id: p.value, label: p.label || p.value }))
  );
  const pairs = modelOptions.flatMap((group) =>
    group.options.map((option) => ({
      ...option,
      key: JSON.stringify([option.provider, option.value]),
    }))
  );
  const selectedKey = selectedProvider ? JSON.stringify([selectedProvider, selectedModel]) : '';
  const unlisted = selectedProvider && !pairs.some((pair) => pair.key === selectedKey);

  return (
    <div ref={container} className="space-y-4">
      {fetchError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          {fetchError}
        </div>
      )}
      {listIssues.map((issue, index) => (
        <p key={index} role="status" className="text-sm text-text-secondary">
          {intl.formatMessage(issue.fallback ? i18n.configuredFallback : i18n.providerListError, {
            provider: issue.provider,
          })}
        </p>
      ))}
      {grouped ? (
        <div>
          <label htmlFor={modelInput} className="mb-2 block text-sm font-medium">
            {intl.formatMessage({ id: 'composerCommands.model', defaultMessage: 'Model' })}
          </label>
          <SearchableSelect
            settingsMenu
            modelGroups
            pinDefault
            id={modelInput}
            menuPortalTarget={menuPortalTarget}
            className="w-full cbd-field"
            value={selectedKey}
            onMenuOpenChange={open => setOpenInventory(
              open && loadingModels && inventory.some(group => group.options.length > 1)
                ? inventory : undefined
            )}
            onValueChange={(key) => {
              if (!key) {
                onSelectionChange(undefined, undefined);
                return;
              }
              const next = pairs.find((pair) => pair.key === key);
              if (!next) return;
              if (next.value.startsWith('__custom__:')) {
                if (selectedProvider !== next.provider) onSelectionChange(next.provider, undefined);
                setIsCustomModel(true);
              } else onSelectionChange(next.provider, next.value);
            }}
          >
            <option value="">{inheritLabel ?? intl.formatMessage(i18n.useDefaultProvider)}</option>
            {loadingModels && !modelOptions.some(group => group.options.length > 1) && (
              <option disabled value="__loading__">{intl.formatMessage(i18n.loadingModels)}</option>
            )}
            {unlisted && (
              <option disabled value={selectedKey}>
                {selectedModel || intl.formatMessage(i18n.selectModel)}
                {!loadingModels && ` · ${connections.get(selectedProvider) ?? selectedProvider}`}
              </option>
            )}
            {modelOptions.map((group) => {
              const id = group.options[0].provider;
              return (
                <optgroup key={id} label={connections.get(id) ?? id}>
                  {group.options.map((option) => {
                    const key = JSON.stringify([id, option.value]);
                    return (
                      <option key={key} value={key}>
                        {option.label}
                      </option>
                    );
                  })}
                </optgroup>
              );
            })}
          </SearchableSelect>
        </div>
      ) : (
        <>
          <div>
            <label
              htmlFor={providerInput}
              className="block text-sm font-medium text-textStandard mb-2"
            >
              {intl.formatMessage(i18n.providerLabel)}
            </label>
            {appearance !== 'agent' && (
              <p className="text-xs text-textSubtle mb-2">
                {intl.formatMessage(i18n.providerHint)}
              </p>
            )}
            <Select
              inputId={providerInput}
              appearance={appearance}
              menuPortalTarget={menuPortalTarget}
              menuPosition={menuPortalTarget ? 'fixed' : 'absolute'}
              menuPlacement="auto"
              options={providerOptions}
              value={
                selectedProvider
                  ? providerOptions.find((opt) => opt.value === selectedProvider) || {
                      value: selectedProvider,
                      label: intl.formatMessage(i18n.providerNotListed, {
                        provider: selectedProvider,
                      }),
                    }
                  : providerOptions.find((opt) => opt.value === '') || null
              }
              onChange={handleProviderChange}
              placeholder={intl.formatMessage(i18n.selectProvider)}
              isClearable={appearance !== 'agent'}
            />
          </div>

          <div>
            <div className="flex justify-between items-center mb-2">
              <label htmlFor={modelInput} className="block text-sm font-medium text-textStandard">
                {appearance === 'agent' ? intl.formatMessage({ id: 'composerCommands.model', defaultMessage: 'Model' }) : intl.formatMessage(i18n.modelLabel)}
              </label>
              {isCustomModel && (
                <button
                  onClick={() => {
                    setIsCustomModel(false);
                  }}
                  className="text-xs text-textSubtle hover:underline"
                  type="button"
                >
                  {intl.formatMessage(i18n.backToModelList)}
                </button>
              )}
            </div>
            {appearance !== 'agent' && (
              <p className="text-xs text-textSubtle mb-2">{intl.formatMessage(i18n.modelHint)}</p>
            )}
            {isCustomModel ? (
              <Input
                id={modelInput}
                type="text"
                placeholder={intl.formatMessage(i18n.enterCustomModel)}
                value={selectedModel || ''}
                onChange={(e) => onModelChange(e.target.value || undefined)}
              />
            ) : (
              <Select
                inputId={modelInput}
                appearance={appearance}
                menuPortalTarget={menuPortalTarget}
                menuPosition={menuPortalTarget ? 'fixed' : 'absolute'}
                menuPlacement="auto"
                options={loadingModels ? [] : filteredModelOptions}
                value={selectedModel ? { value: selectedModel, label: selectedModel } : null}
                onChange={handleModelChange}
                placeholder={intl.formatMessage(i18n.selectModel)}
                isClearable={appearance !== 'agent'}
                isDisabled={loadingModels || !selectedProvider}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
};
