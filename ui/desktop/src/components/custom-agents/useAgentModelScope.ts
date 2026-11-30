import { useEffect, useRef, useState } from 'react';
import { readAgentModelScope, type AgentModelScope } from './agentModelScope';
import { AppEvents } from '../../constants/events';
import { NEXT_CHAT_AGENT_CHANGED } from '../../utils/nextChatAgent';
import { discardScopedThinkingDrafts } from '../../acp/providers';
import { sessionThinkingDraftScope } from './agentSelectionReceipt';

export function useAgentModelScope(sessionId: string | null, useNewChatDraft = true) {
  const [scope, setScope] = useState<AgentModelScope>();
  const [error, setError] = useState<string>();
  const current = useRef<AgentModelScope | undefined>(undefined);
  const lastSource = useRef<{ sessionId: string; sourceKey: string } | undefined>(undefined);
  useEffect(() => {
    let alive = true, version = 0;
    const refresh = async () => {
      const request = ++version;
      current.current = undefined; setScope(undefined); setError(undefined);
      try {
        const value = !sessionId && !useNewChatDraft ? { key: 'global', scoped: false } : await readAgentModelScope(sessionId);
        if (alive && request === version) {
          const previous = lastSource.current;
          if (sessionId && value.expected) {
            if (previous?.sessionId === sessionId && previous.sourceKey !== value.expected.sourceKey) {
              discardScopedThinkingDrafts(sessionThinkingDraftScope(sessionId, previous.sourceKey));
              discardScopedThinkingDrafts(sessionThinkingDraftScope(sessionId, value.expected.sourceKey));
            }
            lastSource.current = { sessionId, sourceKey: value.expected.sourceKey };
          }
          current.current = value; setScope(value);
        }
      } catch (cause) { if (alive && request === version) setError(cause instanceof Error ? cause.message : '无法读取智能体模型设置'); }
    };
    const changed = () => { void refresh(); };
    void refresh();
    window.addEventListener(AppEvents.AGENT_PROFILES_CHANGED, changed);
    window.addEventListener('focus', changed);
    if (useNewChatDraft) window.addEventListener(NEXT_CHAT_AGENT_CHANGED, changed);
    return () => { alive = false; current.current = undefined; window.removeEventListener(AppEvents.AGENT_PROFILES_CHANGED, changed); window.removeEventListener('focus', changed); window.removeEventListener(NEXT_CHAT_AGENT_CHANGED, changed); };
  }, [sessionId, useNewChatDraft]);
  return { scope, error, isCurrent: (value: AgentModelScope) => current.current?.key === value.key };
}
