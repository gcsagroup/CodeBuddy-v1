import type { AgentSelection } from './agentApi';
import { discardScopedThinkingDrafts } from '../../acp/providers';
import { AppEvents } from '../../constants/events';

export const agentSelectionSourceKey = (selection: AgentSelection) => selection.configuration?.sourceKey ??
  (selection.profile ? `${selection.profile.id}:${selection.profile.revision}` : 'default');
export const sessionThinkingDraftScope = (sessionId: string, sourceKey: string) => JSON.stringify([sessionId, sourceKey]);

// Consume confirmed selection receipts; never clear a draft on a failed write.
export function notifyAgentSelectionReceipt(sessionId: string, before: AgentSelection, after: AgentSelection, reset = false) {
  const previous = agentSelectionSourceKey(before), next = agentSelectionSourceKey(after);
  if (reset || previous !== next) {
    discardScopedThinkingDrafts(sessionThinkingDraftScope(sessionId, previous));
    discardScopedThinkingDrafts(sessionThinkingDraftScope(sessionId, next));
  }
  window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED));
}
