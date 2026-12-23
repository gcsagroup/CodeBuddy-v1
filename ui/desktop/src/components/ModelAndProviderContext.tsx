import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import Model, { getProviderMetadata } from './settings/models/modelInterface';
import type { ProviderMetadata, ThinkingEffort } from '../types/providers';
import { acpChatSessionStore } from '../acp/chatSessionStore';
import { patchAcpSessionProviderModel } from '../acp/sessionModelMetadata';
import { readAgentModelScope, updateAgentModelDraft, type AgentModelScope } from './custom-agents/agentModelScope';
import {
  acpReadDefaults,
  acpSaveDefaults,
  acpSetSessionProviderModel,
  acpReadModelThinkingSettings,
  readThinkingDraft,
  consumeThinkingDraft,
} from '../acp/providers';
import {
  getModelDisplayName,
  getProviderDisplayName,
} from './settings/models/predefinedModelsUtils';
import { defineMessages, useIntl } from '../i18n';
import { acpErrorCode, acpErrorDiagnostic } from '../acp/errors';
import { AppEvents } from '../constants/events';

const i18n = defineMessages({
  stopBeforeSwitching: {
    id: 'modelAndProviderContext.stopBeforeSwitching',
    defaultMessage: 'Stop the current turn before changing its model.',
  },
  unknownProviderTitle: {
    id: 'modelAndProviderContext.unknownProviderTitle',
    defaultMessage: 'Provider name lookup',
  },
  unknownProviderMsg: {
    id: 'modelAndProviderContext.unknownProviderMsg',
    defaultMessage: 'Unknown provider in config -- please inspect your config.yaml',
  },
  modelChangeFailedMessage: {
    id: 'modelAndProviderContext.modelChangeFailedMessage',
    defaultMessage: 'Unable to switch models. Try again.',
  },
  modelUnavailable: {
    id: 'modelAndProviderContext.modelUnavailable',
    defaultMessage:
      'This model is no longer served by the provider. Refresh the model list and choose an available model.',
  },
  endpointUnreachable: {
    id: 'modelAndProviderContext.endpointUnreachable',
    defaultMessage:
      'The model service could not be reached. Check its address and connection, then retry.',
  },
  credentialsRejected: {
    id: 'modelAndProviderContext.credentialsRejected',
    defaultMessage:
      'The model service rejected or requires credentials. Check this provider in Settings.',
  },
  invalidResponse: {
    id: 'modelAndProviderContext.invalidResponse',
    defaultMessage:
      'The model service returned an invalid response. Check the provider address and API compatibility.',
  },
  selectModel: {
    id: 'modelAndProviderContext.selectModel',
    defaultMessage: 'Select Model',
  },
});

interface ModelAndProviderContextType {
  currentModel: string | null;
  currentProvider: string | null;
  changeModel: (
    sessionId: string | null,
    model: Model,
    options?: { updateDefaults?: boolean; onError?: (message: string) => void; agentScope?: AgentModelScope }
  ) => Promise<boolean>;
  getCurrentModelAndProvider: () => Promise<{ model: string; provider: string }>;
  getFallbackModelAndProvider: () => Promise<{ model: string; provider: string }>;
  getCurrentModelAndProviderForDisplay: () => Promise<{ model: string; provider: string }>;
  getCurrentModelDisplayName: () => Promise<string>;
  getCurrentProviderDisplayName: () => Promise<string>; // Gets provider display name from subtext
  refreshCurrentModelAndProvider: () => Promise<void>;
}

interface ModelAndProviderProviderProps {
  children: React.ReactNode;
}

const ModelAndProviderContext = createContext<ModelAndProviderContextType | undefined>(undefined);

export { i18n as modelAndProviderMessages };

export const ModelAndProviderProvider: React.FC<ModelAndProviderProviderProps> = ({ children }) => {
  const [currentModel, setCurrentModel] = useState<string | null>(null);
  const [currentProvider, setCurrentProvider] = useState<string | null>(null);
  const intl = useIntl();

  const changeModel = useCallback(
    async (
      sessionId: string | null,
      model: Model,
      options?: { updateDefaults?: boolean; onError?: (message: string) => void; agentScope?: AgentModelScope }
    ) => {
      const modelName = model.name;
      const providerName = model.provider;
      let phase = 'agent';
      const previousSession = sessionId
        ? acpChatSessionStore.getSnapshot(sessionId)?.session
        : undefined;
      let appliedScope: AgentModelScope | undefined;

      try {
        const agentScope: AgentModelScope = options?.agentScope ?? (sessionId ? await readAgentModelScope(sessionId) : { key: 'global', scoped: false });
        appliedScope = agentScope;
        const draftProvider = agentScope.inference?.model?.providerId ?? previousSession?.provider_name ?? currentProvider;
        const draftModel = agentScope.inference?.model?.modelId ?? previousSession?.model_config?.model_name ?? currentModel;
        const draftEffort = agentScope.scoped && sessionId && draftProvider && draftModel ? readThinkingDraft(draftProvider, draftModel, agentScope.draftKey) : undefined;
        let selectedEffort: ThinkingEffort | null | undefined = model.request_params?.thinking_effort ?? draftEffort;
        const preference = selectedEffort ?? agentScope.inference?.thinkingEffort;
        if (agentScope.scoped && preference && preference !== 'default') {
          const capabilities = await acpReadModelThinkingSettings(providerName, modelName);
          if (!capabilities.options.includes(preference === 'none' ? 'off' : preference)) {
            // Omission keeps the previous override. Null lets the target model resolve its usual preference.
            selectedEffort = null;
          }
        }
        if (!sessionId && agentScope.scoped) {
          updateAgentModelDraft(agentScope, { model: { providerId: providerName, modelId: modelName },
            ...(selectedEffort === undefined ? {} : { thinkingEffort: selectedEffort === 'off' ? 'none' : selectedEffort }) });
          return true;
        }
        if (sessionId) {
          const applied = await acpSetSessionProviderModel(
            sessionId,
            providerName,
            modelName,
            selectedEffort,
            agentScope.expected
          );
          patchAcpSessionProviderModel(sessionId, applied);
          if (draftEffort && draftProvider && draftModel) consumeThinkingDraft(draftProvider, draftModel, draftEffort, agentScope.draftKey);
          if (agentScope.scoped || agentScope.current?.thinkingEffort || selectedEffort !== undefined)
            window.dispatchEvent(new CustomEvent(AppEvents.AGENT_PROFILES_CHANGED, { detail: { sessionId } }));
        }

        const shouldUpdateDefaults = !agentScope.scoped && (!sessionId || options?.updateDefaults === true);
        if (shouldUpdateDefaults) {
          phase = 'config';
          await acpSaveDefaults(providerName, modelName);
          setCurrentProvider(providerName);
          setCurrentModel(modelName);
        }

        return true;
      } catch (error) {
        if (
          phase === 'config' &&
          sessionId &&
          previousSession?.provider_name &&
          previousSession.model_config?.model_name
        ) {
          try {
            const restored = await acpSetSessionProviderModel(
              sessionId,
              previousSession.provider_name,
              previousSession.model_config.model_name,
              appliedScope?.current?.thinkingEffort === 'none' ? 'off' : appliedScope?.current?.thinkingEffort,
              appliedScope?.expected
            );
            patchAcpSessionProviderModel(sessionId, restored);
            window.dispatchEvent(new CustomEvent(AppEvents.AGENT_PROFILES_CHANGED, { detail: { sessionId } }));
          } catch {
            console.error('Unable to roll back the session model after the config step failed.');
          }
        }
        console.error(`Unable to change model during the ${phase} step.`);
        const messages: Record<string, typeof i18n.modelChangeFailedMessage> = {
          SESSION_BUSY: i18n.stopBeforeSwitching,
          custom_provider_model_unavailable: i18n.modelUnavailable,
          custom_provider_endpoint_unreachable: i18n.endpointUnreachable,
          custom_provider_invalid_credentials: i18n.credentialsRejected,
          custom_provider_api_key_required: i18n.credentialsRejected,
          custom_provider_credentials_not_verified: i18n.credentialsRejected,
          custom_provider_model_list_unavailable: i18n.invalidResponse,
          custom_provider_invalid_response: i18n.invalidResponse,
          custom_provider_no_models: i18n.modelUnavailable,
        };
        // Translate known server codes only; never expose raw errors, paths or credentials.
        const message = intl.formatMessage(
          messages[acpErrorCode(error) ?? ''] ?? i18n.modelChangeFailedMessage
        );
        const diagnostic = acpErrorDiagnostic(error);
        options?.onError?.(message + (diagnostic ? ` [${diagnostic}]` : ''));
        return false;
      }
    },
    [intl, currentProvider, currentModel]
  );

  const getFallbackModelAndProvider = useCallback(async () => {
    return { model: '', provider: '' };
  }, []);

  const getCurrentModelAndProvider = useCallback(async () => {
    let model: string | null;
    let provider: string | null;

    try {
      const defaults = await acpReadDefaults();
      model = defaults.modelId;
      provider = defaults.providerId;
    } catch {
      console.error(`Failed to read default model or provider`);
      throw new Error('Failed to read default model or provider');
    }
    if (!model || !provider) {
      return getFallbackModelAndProvider();
    }
    return { model: model, provider: provider };
  }, [getFallbackModelAndProvider]);

  const getCurrentModelAndProviderForDisplay = useCallback(async () => {
    const modelProvider = await getCurrentModelAndProvider();
    const gooseModel = modelProvider.model;
    const gooseProvider = modelProvider.provider;

    // lookup display name
    let metadata: ProviderMetadata;

    try {
      metadata = await getProviderMetadata(String(gooseProvider));
    } catch {
      return { model: gooseModel, provider: gooseProvider };
    }
    const providerDisplayName = metadata.display_name;

    return { model: gooseModel, provider: providerDisplayName };
  }, [getCurrentModelAndProvider]);

  const getCurrentModelDisplayName = useCallback(async () => {
    try {
      const { modelId } = await acpReadDefaults();
      return getModelDisplayName(modelId ?? '');
    } catch {
      return intl.formatMessage(i18n.selectModel);
    }
  }, [intl]);

  const getCurrentProviderDisplayName = useCallback(async () => {
    try {
      const { modelId } = await acpReadDefaults();
      const providerDisplayName = getProviderDisplayName(modelId ?? '');
      if (providerDisplayName) {
        return providerDisplayName;
      }
      // Fall back to regular provider display name lookup
      const { provider } = await getCurrentModelAndProviderForDisplay();
      return provider;
    } catch {
      return '';
    }
  }, [getCurrentModelAndProviderForDisplay]);

  const refreshCurrentModelAndProvider = useCallback(async () => {
    try {
      const { model, provider } = await getCurrentModelAndProvider();
      setCurrentModel(model);
      setCurrentProvider(provider);
    } catch (_error) {
      console.error('Failed to refresh current model and provider:', _error);
    }
  }, [getCurrentModelAndProvider]);

  // Load initial model and provider on mount
  useEffect(() => {
    refreshCurrentModelAndProvider();
  }, [refreshCurrentModelAndProvider]);

  const contextValue = useMemo(
    () => ({
      currentModel,
      currentProvider,
      changeModel,
      getCurrentModelAndProvider,
      getFallbackModelAndProvider,
      getCurrentModelAndProviderForDisplay,
      getCurrentModelDisplayName,
      getCurrentProviderDisplayName,
      refreshCurrentModelAndProvider,
    }),
    [
      currentModel,
      currentProvider,
      changeModel,
      getCurrentModelAndProvider,
      getFallbackModelAndProvider,
      getCurrentModelAndProviderForDisplay,
      getCurrentModelDisplayName,
      getCurrentProviderDisplayName,
      refreshCurrentModelAndProvider,
    ]
  );

  return (
    <ModelAndProviderContext.Provider value={contextValue}>
      {children}
    </ModelAndProviderContext.Provider>
  );
};

export const useModelAndProvider = () => {
  const context = useContext(ModelAndProviderContext);
  if (context === undefined) {
    throw new Error('useModelAndProvider must be used within a ModelAndProviderProvider');
  }
  return context;
};
