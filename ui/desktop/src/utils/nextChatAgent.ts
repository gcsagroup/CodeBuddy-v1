// An unsent, window-local choice. The Host resolves the ID when it creates the
// conversation; this draft is never an active role or a permission snapshot.
export const NEXT_CHAT_AGENT_CHANGED = 'codebuddy:next-chat-agent-changed';
import type { AgentInference } from '../components/custom-agents/agentApi';
export type NextChatAgent = string | { kind: 'agent' | 'team'; id: string; revision: number; slotId?: string; mainOverride?: AgentInference; collaboration?: 'workgroup' };
let nextAgentId: NextChatAgent | null = null;

export function getNextChatAgent(): NextChatAgent | null { return nextAgentId; }
export function matchingAgentDraft(kind: 'agent' | 'team', identity: { id?: string; revision?: number }, slotId?: string) {
  const draft = nextAgentId;
  return draft && typeof draft === 'object' && draft.kind === kind &&
    draft.id === identity.id && draft.revision === identity.revision && draft.slotId === slotId
    ? draft : undefined;
}
export function setNextChatAgent(id: NextChatAgent | null): void {
  nextAgentId = typeof id === 'object' && id !== null ? Object.freeze({ ...id,
    ...(id.mainOverride ? { mainOverride: Object.freeze({ ...id.mainOverride, ...(id.mainOverride.model ? { model: Object.freeze({ ...id.mainOverride.model }) } : {}) }) } : {}) }) : id;
  window.dispatchEvent(new Event(NEXT_CHAT_AGENT_CHANGED));
}
export function consumeNextChatAgent(id: NextChatAgent | null): void {
  if (nextAgentId === id) setNextChatAgent(null);
}
