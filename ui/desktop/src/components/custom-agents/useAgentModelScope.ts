import { useEffect, useRef, useState } from 'react';
import { readAgentModelScope, type AgentModelScope } from './agentModelScope';
import { AppEvents } from '../../constants/events';
import { NEXT_CHAT_AGENT_CHANGED } from '../../utils/nextChatAgent';
import { discardScopedThinkingDrafts } from '../../acp/providers';
import { sessionThinkingDraftScope } from './agentSelectionReceipt';

export function useAgentModelScope(sessionId: string | null, useNewChatDraft = true, displayActive = false) {
  const [scope, setScope] = useState<AgentModelScope>();
  const [error, setError] = useState<string>();
  const current = useRef<AgentModelScope | undefined>(undefined);
  const lastSource = useRef<{ sessionId: string; sourceKey: string } | undefined>(undefined);
  const reload = useRef<(() => Promise<void>) | undefined>(undefined);
  useEffect(() => {
    let alive = true, version = 0;
    const refresh = async (retainDisplay = false) => {
      const request = ++version;
      // Refocusing the same window should not unmount an open effort slider.
      if (!retainDisplay) { current.current = undefined; setScope(undefined); }
      setError(undefined);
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
    const changed = (event: Event) => {
      const target = (event as CustomEvent<{ sessionId?: string }>).detail?.sessionId;
      if (!target || target === sessionId) void refresh(event.type === 'focus');
    };
    reload.current = refresh;
    void refresh();
    window.addEventListener(AppEvents.AGENT_PROFILES_CHANGED, changed);
    window.addEventListener('focus', changed);
    if (useNewChatDraft) window.addEventListener(NEXT_CHAT_AGENT_CHANGED, changed);
    return () => { alive = false; current.current = undefined; reload.current = undefined; window.removeEventListener(AppEvents.AGENT_PROFILES_CHANGED, changed); window.removeEventListener('focus', changed); window.removeEventListener(NEXT_CHAT_AGENT_CHANGED, changed); };
  }, [sessionId, useNewChatDraft]);
  const displayKey = scope?.key;
  useEffect(() => {
    if (!displayActive || !sessionId || displayKey === undefined) return;
    let alive = true, version = 0;
    const key = displayKey;
    const refreshDisplay = async () => {
      const request = ++version;
      try {
        const value = await readAgentModelScope(sessionId);
        if (!alive || request !== version || current.current?.key !== key) return;
        // Adoption updates are display facts. A new selection must still take
        // the existing invalidation path, never mix its facts into an old scope.
        if (value.key !== key) { void reload.current?.(); return; }
        const next = { ...current.current, current: value.current };
        current.current = next; setScope(next); setError(undefined);
      } catch {
        if (alive && request === version && current.current?.key === key)
          setError('无法刷新已采用配置，显示上次确认的信息。');
      }
    };
    const admitted = (event: Event) => {
      if ((event as CustomEvent<{ sessionId: string }>).detail?.sessionId === sessionId) void refreshDisplay();
    };
    void refreshDisplay();
    window.addEventListener(AppEvents.AGENT_INPUT_ADMITTED, admitted);
    return () => { alive = false; window.removeEventListener(AppEvents.AGENT_INPUT_ADMITTED, admitted); };
  }, [displayActive, sessionId, displayKey]);
  return { scope, error, isCurrent: (value: AgentModelScope) => current.current?.key === value.key };
}
