// An unsent, window-local choice. The Host resolves the ID when it creates the
// conversation; this draft is never an active role or a permission snapshot.
export const NEXT_CHAT_AGENT_CHANGED = 'codebuddy:next-chat-agent-changed';
import type { AgentConfiguration, AgentInference } from '../components/custom-agents/agentApi';
export type NextChatAgent = string | { kind: 'agent' | 'team'; id: string; revision: number; slotId?: string; mainOverride?: AgentInference; collaboration?: 'workgroup' };
// Display-only hint for a new directory. Never included in the agent selection sent to ACP.
let workspaceName: string | undefined;
export function getNextWorkspaceName() { return workspaceName; }
let nextAgentId: NextChatAgent | null = null;

export function getNextChatAgent(): NextChatAgent | null { return nextAgentId; }
export function matchingAgentDraft(kind: 'agent' | 'team', identity: { id?: string; revision?: number }, slotId?: string) {
  const draft = nextAgentId;
  return draft && typeof draft === 'object' && draft.kind === kind &&
    draft.id === identity.id && draft.revision === identity.revision && draft.slotId === slotId
    ? draft : undefined;
}
// An existing team without a collaboration field explicitly uses lead delegation.
export function teamSelectionMode(teamId: string, current: AgentConfiguration | NextChatAgent | null | undefined) {
  if (current && typeof current === 'object' && current.kind === 'team') {
    const sameTeam = 'team' in current ? current.team.id === teamId : !current.slotId && current.id === teamId;
    if (sameTeam) return current.collaboration;
  }
  return 'workgroup' as const;
}

export function setNextChatAgent(id: NextChatAgent | null, name?: string): void {
  const previous = nextAgentId;
  const same = id && previous && (id === previous || (typeof id === 'object' &&
    (typeof previous === 'string' ? id.kind === 'agent' && id.id === previous :
      id.kind === previous.kind && id.id === previous.id && id.slotId === previous.slotId)));
  workspaceName = id ? name ?? (same ? workspaceName : undefined) : undefined;
  nextAgentId = typeof id === 'object' && id !== null ? Object.freeze({ ...id,
    ...(id.mainOverride ? { mainOverride: Object.freeze({ ...id.mainOverride, ...(id.mainOverride.model ? { model: Object.freeze({ ...id.mainOverride.model }) } : {}) }) } : {}) }) : id;
  window.dispatchEvent(new Event(NEXT_CHAT_AGENT_CHANGED));
}
export function consumeNextChatAgent(id: NextChatAgent | null): void {
  if (nextAgentId === id) setNextChatAgent(null);
}
