import { expect, it } from 'vitest';
import type { SessionNotification } from '@agentclientprotocol/sdk';
import type { Session } from '../../types/session';
import { acpChatSessionActions, acpChatSessionStore } from '../chatSessionStore';
import { handleAcpSessionNotification } from '../chatNotifications';

it('accepts a standard model update after sealing the turn without reopening its output', async () => {
  const id = 'sealed-model-notification';
  acpChatSessionActions.setSessionMetadata(id, { id, provider_name: 'old', model_config: { model_name: 'old-model' } } as Session);
  acpChatSessionActions.startPromptAttempt(id, 'attempt', 'user');
  acpChatSessionActions.finishPromptAttemptIfCurrent(id, 'attempt');
  const before = acpChatSessionStore.getSnapshot(id)!;
  await handleAcpSessionNotification({ sessionId: id, update: { sessionUpdate: 'config_option_update', configOptions: [
    { id: 'provider', name: 'Provider', type: 'select', currentValue: 'new', options: [{ value: 'new', name: 'New' }] },
    { id: 'model', name: 'Model', type: 'select', currentValue: 'new-model', options: [{ value: 'new-model', name: 'New model' }] },
  ] } } as SessionNotification);
  const after = acpChatSessionStore.getSnapshot(id)!;
  expect(after.session?.provider_name).toBe('new');
  expect(after.session?.model_config?.model_name).toBe('new-model');
  expect(after.activePromptAttemptId).toBeNull();
  expect(after.messages).toEqual(before.messages);
  acpChatSessionActions.deleteSnapshot(id);
});
