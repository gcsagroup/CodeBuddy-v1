import { acpChatSessionActions, acpChatSessionStore } from './chatSessionStore';

// ACP config receipts and notifications update the same existing session view.
export function patchAcpSessionProviderModel(sessionId: string, { providerId, modelId }: { providerId?: string; modelId?: string }) {
  if (!providerId && !modelId) return;
  const current = acpChatSessionStore.getSnapshot(sessionId)?.session;
  if (!current) return;
  acpChatSessionActions.setSessionMetadata(sessionId, { ...current,
    provider_name: providerId ?? current.provider_name,
    model_config: modelId ? { ...(current.model_config ?? { toolshim: false }), model_name: modelId } : current.model_config,
  });
}
