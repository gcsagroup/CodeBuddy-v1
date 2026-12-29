export const OPEN_CONVERSATION_CHANGE = 'codebuddy:open-conversation-change';

export interface ConversationChangeTarget {
  sessionId: string;
  range?: import('./workspacePanelTypes').GitRange;
  groupUntracked?: boolean;
  turnId?: string;
  filePath?: string;
  toolCallId?: string;
}

export function openConversationChange(target: ConversationChangeTarget): void {
  window.dispatchEvent(new CustomEvent(OPEN_CONVERSATION_CHANGE, { detail: target }));
}
