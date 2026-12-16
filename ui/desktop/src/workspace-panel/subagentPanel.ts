import { createContext, useContext } from 'react';

export const OPEN_SUBAGENT_CONVERSATION = 'codebuddy:open-subagent-conversation';
export const OPEN_SUBAGENT_CATALOG = 'codebuddy:open-subagent-catalog';

export function openSubagentCatalog(parentSessionId: string): void {
  window.dispatchEvent(new CustomEvent(OPEN_SUBAGENT_CATALOG, { detail: { parentSessionId } }));
}

export interface SubagentConversationTarget {
  parentSessionId: string;
  childSessionId: string;
  title: string;
  ancestorSessionIds?: string[];
  revealLatest?: boolean;
}

export function openSubagentConversation(target: SubagentConversationTarget): void {
  window.dispatchEvent(new CustomEvent(OPEN_SUBAGENT_CONVERSATION, { detail: target }));
}

// Only navigation inherits the workspace. Messages and execution stay on the child.
export const SubagentNavigation = createContext<SubagentConversationTarget | null>(null);

export function useSubagentNavigation(sessionId?: string) {
  const source = useContext(SubagentNavigation);
  return source && source.childSessionId === sessionId ? source : null;
}

export function subagentParent(sessionId: string, source: SubagentConversationTarget | null) {
  if (!source || source.childSessionId !== sessionId) return { parentSessionId: sessionId };
  return {
    parentSessionId: source.parentSessionId,
    ancestorSessionIds: [...(source.ancestorSessionIds ?? []), source.childSessionId],
  };
}
