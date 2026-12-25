import { defineMessages, useIntl } from '../../i18n';
import { useState } from 'react';
import { acpReadDefaults } from '../../acp/providers';
import { MessageCircle, Trash2 } from 'lucide-react';
import { clearMainConversation, getMainConversation } from '../../pets/mainConversation';
import { acpChatSessionController } from '../../acp/chatSessionController';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { SessionIndicators } from '../SessionIndicators';
import type { PetTaskState } from '../../pets/petTypes';

const messages = defineMessages({
  label: { id: 'mainChat.label', defaultMessage: 'Main chat' },
  clearHistory: { id: 'mainChat.clearHistory', defaultMessage: 'Clear main chat history' },
  confirm: { id: 'mainChat.confirm', defaultMessage: 'Clear main chat history?' },
  description: { id: 'mainChat.description', defaultMessage: 'Only messages and context in the main chat will be cleared. Saved memories, other chats and project files will be kept. Wait for any running task to finish or stop it first.' },
  clearing: { id: 'mainChat.clearing', defaultMessage: 'Clearing…' },
  clear: { id: 'mainChat.clear', defaultMessage: 'Clear history' },
  failed: { id: 'mainChat.failed', defaultMessage: 'Could not clear history. Try again.' },
  cancel: { id: 'common.cancel', defaultMessage: 'Cancel' },
});

export function MainConversationRow({ onOpen, onConfigure, taskState, active, awaitingReply, pendingPermission }: {
  onConfigure?: () => void;
  onOpen: (sessionId: string) => void;
  taskState?: PetTaskState;
  active?: boolean;
  awaitingReply?: boolean;
  pendingPermission?: boolean;
}) {
  const intl = useIntl();
  const clearLabel = intl.formatMessage(messages.clearHistory);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // A saved main chat is still readable without a default model.
  const resolveMain = async () => {
    try { return await getMainConversation(); }
    catch (reason) {
      const defaults = await acpReadDefaults().catch(() => null);
      if (!onConfigure || !defaults || (defaults.providerId && defaults.modelId)) throw reason;
      setConfirm(false);
      onConfigure();
      return null;
    }
  };
  const open = async () => {
    setError('');
    try {
      const id = await resolveMain();
      if (id) onOpen(id);
    }
    catch (reason) { setError(String(reason)); }
  };
  const clear = async () => {
    setBusy(true); setError('');
    try {
      const id = await resolveMain();
      if (!id) return;
      await clearMainConversation(id);
      await acpChatSessionController.restoreSession(id);
      setConfirm(false);
      onOpen(id);
    } catch (reason) {
      const detail = reason instanceof Error ? reason.message : '';
      setError(detail || intl.formatMessage(messages.failed));
    }
    finally { setBusy(false); }
  };
  return <>
    <div className="app-nav-link group/main mx-2 min-h-8 shrink-0 gap-0 p-0">
      <button type="button" className="flex min-h-8 min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-1.5 text-left focus-visible:ring-2 focus-visible:ring-ring" aria-current={active ? 'page' : undefined} onClick={() => void open()}>
        <MessageCircle size={16} aria-hidden="true" /><span className="truncate">{intl.formatMessage(messages.label)}</span>
      </button>
      <SessionIndicators pendingPermission={pendingPermission} awaitingReply={awaitingReply} isStreaming={taskState === 'working'} hasUnread={taskState === 'completed'} hasError={taskState === 'blocked'} />
      <button type="button" className="mr-1 rounded-md p-2 text-text-secondary opacity-0 pointer-events-none group-hover/main:opacity-100 group-hover/main:pointer-events-auto group-focus-within/main:opacity-100 group-focus-within/main:pointer-events-auto hover:text-text-primary" aria-label={clearLabel} title={clearLabel} onClick={() => { setError(''); setConfirm(true); }}>
        <Trash2 size={15} aria-hidden="true" />
      </button>
    </div>
    {error && !confirm && <p role="alert" className="px-4 text-xs text-text-danger">{error}</p>}
    <Dialog open={confirm} onOpenChange={value => { if (!busy) { setConfirm(value); if (!value) setError(''); } }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{intl.formatMessage(messages.confirm)}</DialogTitle>
          <DialogDescription>{intl.formatMessage(messages.description)}</DialogDescription>
        </DialogHeader>
        {error && (
          <div role="alert" className="text-sm text-text-danger">
            {error === intl.formatMessage(messages.failed) || intl.locale.startsWith('zh') ? error : (
              <details>
                <summary className="cursor-pointer">{intl.formatMessage(messages.failed)}</summary>
                <p className="mt-1 break-words">{error}</p>
              </details>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => { setConfirm(false); setError(''); }}>{intl.formatMessage(messages.cancel)}</Button>
          <Button variant="destructive" disabled={busy} onClick={() => void clear()}>{intl.formatMessage(busy ? messages.clearing : messages.clear)}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
